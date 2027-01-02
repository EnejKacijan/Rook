ROOK iOS project — local preparation and Mac handoff
==================================================

This project reuses the existing feature/ios-capacitor foundation. It packages
the CURRENT ROOK working tree, including the local quality fixes. No commit,
push, Apple registration or deployment is part of this preparation.

Identity and scope
------------------
Display name: ROOK
Bundle ID: com.rookstrength.rook (confirmed; registered with Firebase)
Version: 1.0.0; build: 1
Minimum iOS version: 15.0
Xcode project: ios/App/App.xcodeproj
Shared scheme: ROOK (Debug run, Release archive)
Dependency manager: Swift Package Manager
Capacitor core / CLI / iOS: 8.5.2

The existing bundle ID was confirmed by the user and registered in the existing
rook-1d2c8 Firebase project on 2026-10-16. Firebase iOS app ID:
1:467300827470:ios:a74eb4238ab10c88dd9e1f
This is NOT an Apple Developer registration. Apple registration/team/signing
remain for the owner and Mac handoff. If the bundle ID changes, register matching
Firebase/OAuth metadata and update both target build configurations,
capacitor.config.json and the preflight identity check.
Before uploading a later build, increment CURRENT_PROJECT_VERSION in both
target configurations; keep MARKETING_VERSION aligned with package.json.

Detailed progression has a Pro access screen; Basic and the other existing
features remain free. Purchases are not configured, so Detailed is locked by
default and the screen explicitly offers Continue with Basic. No billing SDKs
are included. A verified, profile-scoped purchase source is still required to
unlock Detailed; profile preferences and theme choices never grant access.
The generated Capacitor plugin
allowlist is App, Browser, Filesystem, Haptics, Share, StatusBar. The local
RookNativeAuth bridge is registered by RookBridgeViewController and links the
official GoogleSignIn-iOS 9.2.0 Swift package directly to the App target.
No StoreKit, RevenueCat or purchase capability is added.

Build and copy local assets (Windows or Mac)
-------------------------------------------
Use Node 22+ (the preparation machine uses Node 24) and the root lockfile.
From the REPOSITORY ROOT, on a fresh checkout:

  npm ci
  npm run ios:sync

On this prepared Windows worktree the installed node_modules junction was
preserved. Do not copy that junction to a Mac; install from the lockfile there.

ios:sync builds dist-ios, runs Capacitor sync, normalizes verified linked-plugin
paths to this checkout, then checks the copied bundle. Run this after changing
web code or plugins. Opening Xcode alone does not copy new web assets.

  npm run ios:check
  npm run ios:check -- --synced

The source check inspects identity, versions, Release configuration, resources,
plugin allowlist, privacy manifest, permissions and opaque 1024px icon. The
synced check additionally compares the copied web assets and checks for stale
files, billing code and recognizable private credentials. These checks are
packaging checks, not App Store approval or native compilation.

Mac steps (not executed on this Windows machine)
------------------------------------------------
Install Xcode 26+ and its iOS platform/runtime, accept its license and select
the intended Xcode in Command Line Tools. Capacitor 8 uses SPM by default;
CocoaPods is not required for these six SPM-compatible plugins.

  npm run ios:sync
  npm run ios:open

In Xcode choose the ROOK scheme and a booted iOS simulator, resolve packages,
and run. Select the real Apple Developer team in Signing & Capabilities only
after confirming the bundle ID. No team, provisioning profile, entitlement,
certificate, signing secret or paid account was fabricated here. The target
references App/ROOK.entitlements; it is empty while Apple sign-in is held.

For a CLI simulator build after packages resolve:

  xcodebuild -project ios/App/App.xcodeproj -scheme ROOK -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/DerivedData CODE_SIGNING_ALLOWED=NO build

For the eventual signed release, use the SAME ROOK scheme with a generic iOS
device and Product > Archive (Release). Validate the archive in Organizer before
any TestFlight/App Store upload. Neither archiving nor uploading has run here.
Do not treat a successful JavaScript build as a signed iPhone application.

Runtime boundaries preserved
----------------------------
The app loads packaged local assets. There is no remote server.url, cleartext
exception, arbitrary navigation allowlist or Release WebView debugging override.
Existing CSS owns safe-area insets; native contentInset remains never. Status
bar adaptation, lifecycle refresh, haptics, external browser and file sharing
reuse the existing adapters. Native hosts do not register the PWA service worker.

Training data and workout-photo storage semantics are unchanged. WKWebView has
its own storage, separate from Safari and a Home Screen PWA. Do not assume old
web/PWA data appears automatically. Test the existing explicit backup/import
flow; never silently replace a profile. Filesystem is used for temporary share
files, not a migration of canonical workout/photo storage.

Native Google sign-in and authenticated remote AI transport are implemented in
source and configured for the iOS build. The user's approved Firebase iOS app
registration also created its Google OAuth client. Existing Firebase Auth,
Google WEB provider and web-app SDK configuration were compared before/after
and remained unchanged. No users were signed out, tokens revoked, provider
secrets rotated or cloud training records modified by the setup.
Actual native sign-in still requires Mac/iPhone verification. Local training
does not require an account. A new native installation has its own storage and
requires its own first sign-in; this does not sign out the Safari/PWA session.

Camera/photo-library purpose strings cover user-initiated photo selection,
capture and save. They do not request permission at launch. PrivacyInfo.xcprivacy
is included in the App resource phase and declares the Filesystem plugin's
file-timestamp use (C617.1). This manifest does NOT claim that the whole service
collects no data, and does not replace App Store privacy disclosures.

Remaining release evidence
--------------------------
Before submission: compile on Mac; test a real iPhone; verify actual native
provider behavior; establish public privacy/support URLs and App Store metadata; review
data disclosures, third-party AI consent and account deletion for whichever
account features are actually enabled. Sign in with Apple is implemented in
source but held until the owner has an Apple Developer account and completes
provider configuration and signed-device verification. User has not provided official privacy
or support URLs yet. No public legal identity/contact was invented.

Existing icon/splash artwork was restored byte-for-byte from
assets/native-visual-provenance. The root monogram's original author/permission
remains unresolved in docs/visual-provenance-exceptions.md. Restoring these assets
does not resolve that release gate or alter any attribution.

Physical-device checks still required: offline launch/relaunch, local persistence
and backup restore, interrupted workout recovery, background/foreground clocks,
safe areas and keyboard, file import/export/share/cancel, photo choose/capture/
save/delete permissions, swipe viewer, all themes and rotation/iPad layout. If
account/AI functionality is enabled, verify it separately on the device.

Native Google and AI setup
-------------------------
1. Registration is complete in the EXISTING rook-1d2c8 Firebase/Google project.
   Bundle ID: com.rookstrength.rook
   iOS OAuth client:
   467300827470-f507hebesbdvkm6vcahm69eo30almbqo.apps.googleusercontent.com
   Existing WEB/server OAuth client (preserved):
   467300827470-2r0qme7i40osl67d3ghtsf0e2u6deh1n.apps.googleusercontent.com
   Do not replace/rotate the existing web client or disable/re-enable Google
   sign-in for this setup. Those actions are unnecessary and could disrupt web
   users. Existing account UIDs and the rook-sync persistence namespace remain.

2. .env.ios contains reviewed PUBLIC Firebase/OAuth app metadata and the explicit
   native rollout activation. It is portable source configuration, loaded ONLY
   by --mode ios. Normal production/development web builds do not load it. It
   deliberately reuses the existing Firebase WEB app config for the Firebase JS
   session, alongside the new iOS provider client. It contains no OAuth secret,
   service-account key or OpenAI key. ios:check enforces its public-key allowlist.
   .env.ios.local can override settings locally (e.g. hold native rollout with
   VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT=false); that file remains ignored.
   .env.ios.example documents the available public settings. Missing/invalid
   configuration keeps account UI unavailable and fails an enabled native build.

3. Run npm run ios:sync. build:ios generates GIDClientID, GIDServerClientID and
   the correctly reversed callback URL scheme in Info.plist from the SAME Vite
   environment used by JavaScript. It does not edit unrelated URL schemes or
   add an empty callback. The shared scheme, bundle ID and signing are unchanged.
   No native Firebase SDK or GoogleService-Info.plist is required by this
   credential-only Google bridge; Firebase JS still owns authentication and
   Firestore. Native Google SDK credentials must never be mistaken for a ROOK
   Firebase ID token. Google's SDK manages its own Keychain state, while the
   existing Firebase JS persistence restores the ROOK session in WKWebView.
   ROOK adds no separate raw provider-token store or token logging.

4. On Mac, resolve the official Google Swift package and run on a simulator and
   physical iPhone. Verify user cancellation, anonymous UID linking, an existing
   Google-account collision, sign-out/recovery, another-account profile opening,
   first-run cloud restore, relaunch persistence, offline recovery and namespace
   changes while the provider UI is open. Existing ROOK profile and cloud
   transaction safeguards remain authoritative; never merge profiles implicitly.

5. The native AI client explicitly uses CapacitorHttp to reach only
   https://rook-training.netlify.app/api/... . It does not use the local WebView
   origin and does not patch global fetch/XHR. Redirects are disabled; credentials
   stay in headers. The existing Firebase ID token, server verification, quotas
   and daily spend limit are reused. No backend deploy or CORS wildcard is
   necessary for this transport. Unauthenticated requests remain rejected.
   Abort/deadline rejects delivery of a late native response and never retries
   automatically. The underlying URLSession request may finish after cancellation,
   so a paid request already accepted by the server can still consume its quota.

6. AI status/transport and mock authenticated end-to-end tests can run on Windows.
   A real signed native Google login and paid AI request were NOT verified here.
   Actual sign-in and Coach/photo-review requests must be tested on iPhone after
   configuration. No secret belongs in VITE_ values, the app bundle or source.

Apple sign-in: implemented, activation held
-----------------------------------------
The owner confirmed they do not yet have an Apple Developer account. No Apple
account, paid membership, App ID, key or Firebase Apple-provider activation was
created. VITE_ROOK_APPLE_SIGN_IN_ROLLOUT=false in .env.ios; no Apple Team ID is
invented. The current build therefore offers Google and local use, without an
unusable Apple button. Existing Google/Firebase users and web configuration
were not changed by this work.

The same RookNativeAuth bridge uses AuthenticationServices for Apple. Each
request uses fresh secure random state and nonce; Apple's request receives the
SHA-256 nonce hash. Firebase JS receives the signed ID token and raw nonce and
remains the sole ROOK session authority. ROOK requests only email, supports
Apple's private relay address, and adds no provider-token logging or store.
First-run sign-in, anonymous-account linking, protected-profile recovery and
startup restore reuse the existing UID/profile guards and cloud transactions.
Cancelling a provider sheet is quiet; duplicate taps are serialized. Sign out
signs out ROOK; it does not sign the user out of their device Apple account.

An existing Google-linked profile must still be opened with Google. This change
does not add linking a second provider to an already non-anonymous account or
merge accounts by matching email. Signing into Apple can identify a different
Firebase UID; it must never unlock/overwrite the Google-owned profile. An
anonymous profile may explicitly link to Apple while retaining its UID. A
credential already used by another account yields the existing conflict flow.
Recheck these cases with both real providers before release.

After the owner obtains Apple Developer membership:
1. Register/confirm the Apple App ID com.rookstrength.rook under the real team
   and enable Sign in with Apple. Select that team in Xcode and obtain matching
   provisioning. The Firebase iOS registration already exists; do not duplicate
   it or replace the existing Google/web client.
2. Configure Apple as a provider in the EXISTING Firebase project rook-1d2c8,
   following Firebase's Apple instructions. Private .p8 keys, OAuth secrets and
   revocation credentials belong only in the appropriate Firebase/server secret
   configuration, never in VITE_ settings, Info.plist or the app bundle. Verify
   Apple relay-email configuration if the service sends mail to relay addresses.
3. Set the PUBLIC owner Team ID as VITE_ROOK_APPLE_TEAM_ID and explicitly set
   VITE_ROOK_APPLE_SIGN_IN_ROLLOUT=true for the intended iOS build. Native account
   rollout must also be enabled. Run npm run ios:sync. The generator writes the
   matching public Info.plist values and com.apple.developer.applesignin Default
   entitlement. It preserves unrelated entitlements and removes only its own
   Apple capability when held. Merely entering a Team ID is not provisioning.
4. On Mac compile and run a signed build. Test first authorization, repeated
   login, Hide My Email, cancellation, anonymous UID linking, existing-account
   collision, profile recovery, relaunch, sign-out and authenticated AI. Verify
   account deletion/token revocation with the actual enabled provider setup.
   Neither native compilation nor live Apple sign-in was possible on Windows.

Optional WEB Apple sign-in has a separate explicit gate. Configure an Apple
Services ID, approved web domain/return URL and Firebase Apple provider first.
Only then provide public VITE_ROOK_APPLE_SERVICE_ID, VITE_ROOK_APPLE_TEAM_ID and
VITE_ROOK_WEB_APPLE_SIGN_IN_ROLLOUT=true in the intended web environment. They
are not enabled by .env.ios or this local implementation. Web uses Firebase's
canonical Apple popup; native iOS uses AuthenticationServices, never a WebView
popup. Android Apple sign-in is not introduced here.

The source-button preview under artifacts/apple-sign-in is isolated, uses only
demo callbacks, and does not activate Apple authentication or change profiles.

Email/password authentication
-----------------------------
The same Firebase JS session supports explicit email registration, sign-in,
password reset and email verification on web and native. No additional iOS SDK,
password store or native entitlement is introduced. Existing first-run cloud
restore, anonymous UID linking and protected-profile guards remain authoritative.
Passwords stay in the form/operation memory; they are not ROOK profile fields,
backup data, Firestore entities or logs. Firebase manages persistent tokens.

The owner approved Email/Password activation in rook-1d2c8 on 2026-10-16. It is
enabled, with passwordRequired=true; Google configuration, improved email
privacy and all other Auth configuration were verified unchanged before/after.
No users were created, verification/reset emails sent or sessions revoked by
setup. VITE_ROOK_EMAIL_PASSWORD_ROLLOUT=true in .env.ios and local web environment.
Set this PUBLIC build flag in the intended hosting build environment before a
future web deployment; no hosting settings/deployment were changed here.
Rebuild and sync after any environment changes. Do not rotate Google credentials,
disable other providers, revoke sessions or change existing users. Preserve the
existing improved email-privacy protection. Registration uses at least eight
characters and validates any stricter Firebase password policy. Existing shorter
passwords may still be used for sign-in. No password-policy change is required.

New users explicitly choose Create account; sign-in never silently registers.
An existing local anonymous profile registers via linkWithCredential to retain
its UID. A collision never signs into/merges the other account. Existing secured
profiles sign in by verified UID, never email equality. This does not add a new
password to an already Google/Apple-linked profile without a separate explicit
provider-link feature. Password reset uses Firebase's hosted HTTPS email-action
page; replies do not reveal whether an address exists. Email verification is
available in Profile; checking verification reloads the user and refreshes the
Firebase ID token. Coach/photo review still require verified email according to
the existing server policy. Local training remains available before verification.

Native verification on a signed iPhone remains required: password-manager
autofill, keyboard, sign-in/relaunch, registration, real email delivery, reset
completion in Safari and verification refresh in ROOK. No real email was sent
or live test account created by the automated/local preview checks.

Reference documentation
-----------------------
https://capacitorjs.com/docs/ios
https://capacitorjs.com/docs/ios/spm
https://capacitorjs.com/docs/apis/filesystem
https://capacitorjs.com/docs/apis/http
https://capacitorjs.com/docs/ios/custom-code
https://developers.google.com/identity/sign-in/ios/start-integrating
https://developers.google.com/identity/sign-in/ios/sign-in
https://firebase.google.com/docs/auth/web/google-signin
https://firebase.google.com/docs/auth/web/password-auth
https://firebase.google.com/docs/auth/web/manage-users
https://firebase.google.com/docs/auth/web/account-linking
https://firebase.google.com/docs/auth/ios/apple
https://firebase.google.com/docs/auth/web/apple
https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.applesignin
https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple
https://developer.apple.com/app-store/review/guidelines/#login-services
https://developer.apple.com/documentation/bundleresources/adding-a-privacy-manifest-to-your-app-or-third-party-sdk
