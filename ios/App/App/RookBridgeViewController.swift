import Capacitor
import UserNotifications

class RookBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RookNativeAuthPlugin())
        bridge?.registerPluginInstance(RookRestPlugin())
    }
}

// One device-local reminder. No exercise, body or account information in its content.
@objc(RookRestPlugin)
public class RookRestPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RookRestPlugin"
    public let jsName = "RookRest"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "permission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "replace", returnType: CAPPluginReturnPromise)
    ]
    private let reminder = "rook-rest-complete"
    private let center = UNUserNotificationCenter.current()

    @objc func permission(_ call: CAPPluginCall) {
        center.getNotificationSettings { settings in
            let value: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: value = "granted"
            case .denied: value = "denied"
            default: value = "default"
            }
            call.resolve(["permission": value])
        }
    }

    @objc func request(_ call: CAPPluginCall) {
        center.requestAuthorization(options: [.alert, .sound]) { approved, error in
            if error != nil { call.reject("Could not request notification permission."); return }
            call.resolve(["permission": approved ? "granted" : "denied"])
        }
    }

    @objc func replace(_ call: CAPPluginCall) {
        center.removePendingNotificationRequests(withIdentifiers: [reminder])
        center.removeDeliveredNotifications(withIdentifiers: [reminder])
        guard let deadline = call.getDouble("endsAt") else { call.resolve(); return }
        let seconds = deadline / 1000 - Date().timeIntervalSince1970
        guard seconds.isFinite, seconds > 0, seconds <= 86400 else { call.resolve(); return }
        let content = UNMutableNotificationContent()
        content.title = "Rest complete"
        content.body = "Ready for your next set."
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(seconds, 1), repeats: false)
        center.add(UNNotificationRequest(identifier: reminder, content: content, trigger: trigger)) { error in
            if error != nil { call.reject("Could not schedule reminder.") } else { call.resolve() }
        }
    }
}
