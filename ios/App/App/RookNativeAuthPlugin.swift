import Capacitor
import GoogleSignIn
import UIKit
import AuthenticationServices
import CryptoKit
import Security

// Google supplies the provider credential; Firebase JS owns the ROOK session.
// There is no second native Firebase user or anonymous-account namespace.
@objc(RookNativeAuthPlugin)
public class RookNativeAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "RookNativeAuthPlugin"
    public let jsName = "RookNativeAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configuration", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signOut", returnType: CAPPluginReturnPromise)
    ]

    private var pendingSignIn: CAPPluginCall?
    private var pendingAppleSignIn: CAPPluginCall?
    private var appleController: ASAuthorizationController?
    private weak var appleWindow: UIWindow?
    private var appleRawNonce: String?
    private var appleState: String?

    private static var appleEnabled: Bool {
        guard Bundle.main.object(forInfoDictionaryKey: "RookAppleSignInEnabled") as? Bool == true,
              let team = Bundle.main.object(forInfoDictionaryKey: "RookAppleTeamID") as? String else { return false }
        return team.range(of: #"^[A-Z0-9]{10}$"#, options: .regularExpression) != nil
    }

    private static func clientIDs() -> (String, String)? {
        guard let client = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String,
              let server = Bundle.main.object(forInfoDictionaryKey: "GIDServerClientID") as? String,
              client.range(of: #"^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$"#, options: .regularExpression) != nil,
              server.range(of: #"^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$"#, options: .regularExpression) != nil,
              client.components(separatedBy: "-").first == server.components(separatedBy: "-").first else { return nil }
        let scheme = client.components(separatedBy: ".").reversed().joined(separator: ".")
        let types = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? []
        guard types.contains(where: { ($0["CFBundleURLSchemes"] as? [String])?.contains(scheme) == true }) else { return nil }
        return (client, server)
    }

    static func handle(_ url: URL) -> Bool {
        guard let (client, _) = clientIDs(),
              url.scheme == client.components(separatedBy: ".").reversed().joined(separator: ".") else { return false }
        return GIDSignIn.sharedInstance.handle(url)
    }

    @objc func configuration(_ call: CAPPluginCall) {
        let ids = Self.clientIDs()
        guard ids != nil || Self.appleEnabled else {
            call.reject("Sign-in is not configured for this iOS build.", "auth/operation-not-allowed")
            return
        }
        call.resolve(["clientId": ids?.0 ?? "", "serverClientId": ids?.1 ?? "",
                      "appleEnabled": Self.appleEnabled,
                      "appleTeamId": Bundle.main.object(forInfoDictionaryKey: "RookAppleTeamID") as? String ?? ""])
    }

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { call.reject("Sign-in is unavailable.", "auth-failed"); return }
            guard self.pendingSignIn == nil && self.pendingAppleSignIn == nil else { call.reject("Sign-in is already open.", "native-auth-busy"); return }
            guard let (client, server) = Self.clientIDs(), var presenter = self.bridge?.viewController else {
                call.reject("Google sign-in is not configured for this iOS build.", "auth/operation-not-allowed")
                return
            }
            while let presented = presenter.presentedViewController { presenter = presented }
            guard presenter.viewIfLoaded?.window != nil else {
                call.reject("Reopen ROOK before signing in.", "auth-failed")
                return
            }
            self.pendingSignIn = call
            let google = GIDSignIn.sharedInstance
            // Explicit recovery/another-account actions must offer a chooser.
            // Never restore a Google session silently into a ROOK profile.
            google.signOut()
            google.configuration = GIDConfiguration(clientID: client, serverClientID: server)
            google.signIn(withPresenting: presenter) { [weak self] result, error in
                guard let self = self, self.pendingSignIn === call else { return }
                self.pendingSignIn = nil
                if let error = error as NSError? {
                    let cancelled = error.domain == kGIDSignInErrorDomain && error.code == GIDSignInErrorCode.canceled.rawValue
                    call.reject(cancelled ? "Sign-in cancelled." : "Google sign-in could not finish.",
                                cancelled ? "native-auth-cancelled" : "auth-failed")
                    return
                }
                guard let token = result?.user.idToken?.tokenString, !token.isEmpty else {
                    call.reject("Google did not return a usable credential.", "auth/invalid-credential")
                    return
                }
                // Google manages its own Keychain. ROOK adds no raw-token
                // logging, URL handoff or separate credential store.
                call.resolve(["idToken": token])
            }
        }
    }

    private static func randomToken() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        guard status == errSecSuccess else { throw NSError(domain: "RookNativeAuth", code: Int(status)) }
        return Data(bytes).base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    @objc func signInWithApple(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { call.reject("Sign-in is unavailable.", "auth-failed"); return }
            guard Self.appleEnabled else { call.reject("Apple sign-in is not configured for this build.", "auth/operation-not-allowed"); return }
            guard self.pendingSignIn == nil && self.pendingAppleSignIn == nil else { call.reject("Sign-in is already open.", "native-auth-busy"); return }
            guard let window = self.bridge?.viewController?.viewIfLoaded?.window else {
                call.reject("Reopen ROOK before signing in.", "auth-failed"); return
            }
            do {
                let rawNonce = try Self.randomToken()
                let state = try Self.randomToken()
                let request = ASAuthorizationAppleIDProvider().createRequest()
                request.requestedScopes = [.email]
                request.nonce = SHA256.hash(data: Data(rawNonce.utf8)).map { String(format: "%02x", $0) }.joined()
                request.state = state
                self.pendingAppleSignIn = call
                self.appleRawNonce = rawNonce
                self.appleState = state
                self.appleWindow = window
                let controller = ASAuthorizationController(authorizationRequests: [request])
                self.appleController = controller
                controller.delegate = self
                controller.presentationContextProvider = self
                controller.performRequests()
            } catch {
                call.reject("Apple sign-in could not be securely started.", "auth-failed")
            }
        }
    }

    private func clearAppleRequest() {
        pendingAppleSignIn = nil
        appleRawNonce = nil
        appleState = nil
        appleWindow = nil
        appleController = nil
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return appleWindow ?? bridge?.viewController?.viewIfLoaded?.window ?? UIWindow()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard controller === appleController, let call = pendingAppleSignIn else { return }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let expectedState = appleState, credential.state == expectedState,
              let nonce = appleRawNonce, let bytes = credential.identityToken,
              let token = String(data: bytes, encoding: .utf8), !token.isEmpty else {
            clearAppleRequest()
            call.reject("Apple sign-in could not be verified.", "auth/invalid-credential")
            return
        }
        clearAppleRequest()
        // Firebase verifies the signed token and SHA-256 nonce. No token,
        // nonce, Apple authorization code or private key is persisted/logged.
        var result: [String: Any] = ["idToken": token, "rawNonce": nonce]
        if let bytes = credential.authorizationCode, let code = String(data: bytes, encoding: .utf8) {
            result["authorizationCode"] = code
        }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard controller === appleController, let call = pendingAppleSignIn else { return }
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        clearAppleRequest()
        call.reject(cancelled ? "Sign-in cancelled." : "Apple sign-in could not finish.",
                    cancelled ? "native-auth-cancelled" : "auth-failed")
    }

    @objc func signOut(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            GIDSignIn.sharedInstance.signOut()
            call.resolve()
        }
    }
}
