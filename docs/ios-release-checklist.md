# ROOK · January release checks

This repository contains the web sources and the iOS shell. The bundle identifier in Capacitor is `com.rookstrength.rook`. Confirm ownership, the team, capabilities, version and build number before signing. Keep Xcode signing material and server credentials outside Git. The local demo uses synthetic profiles and disabled online services.

## Build and verification

1. Install from the lock file with `npm ci`. Use the same supported Node version on CI and the Mac.
2. Run `npm run test:release -- --testTimeout=60000 --hookTimeout=60000` and `npm run qa:coach-plans`. Run the Firestore suite inside the emulator separately. The normal runner skips these tests when the emulator is absent.
3. Build the browser app with `npm run build`. Confirm that `dist/index.html` prefetches the Year in Review script and stylesheet. Install once online, allow the service worker to activate, switch to airplane mode, reload and open the story.
4. Configure the optional features below. Run `npm run ios:sync` from the same revision. Check the generated Info.plist and entitlements. Run `npm run ios:check -- --synced` again after any changes. Do not copy a previous dist or a previous public directory.
5. On a Mac use `npm run ios:open`, resolve Swift packages, confirm the signed targets and archive. Use the [current Apple SDK requirements](https://developer.apple.com/support/upcoming-requirements/). Review the generated privacy report and [third-party SDK requirements](https://developer.apple.com/support/third-party-SDK-requirements/) for the actual archive. Distribute to an approved test group only with release approval.

## Services and release configuration

- Local training works with native account rollout off. To test sync, use the reviewed Firebase JS project configuration, including `VITE_ROOK_ACCOUNT_SYNC_ROLLOUT` and the settings shown in `.env.ios.example` in a private local environment. The two Google clients must belong to the same Firebase project. Native Google is shown only when Apple is available too. Check the [login guidelines](https://developer.apple.com/app-store/review/guidelines/#login-services).
- Configure the Apple capability, Team ID, provider in Firebase and permitted redirect URI. Verify code revocation against the [Firebase endpoint](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/accounts/revokeToken). Keep server settings in the server environment, including `ROOK_FIREBASE_PROJECT_ID`, the server credential, `ROOK_FIREBASE_WEB_API_KEY` and `ROOK_APPLE_REDIRECT_URI`. Native requests are restricted to the reviewed HTTPS host in `src/aiTransport.js`.
- With release approval, deploy the reviewed Firestore rules **before** enabling account deletion on the server. Confirm stale clients cannot repopulate deleted profiles. Enable the account API independently of AI. Test POST /api/account/delete on disposable accounts, including a failed deletion and a retry. Confirm removal from Auth and the account tree. Inspect the remaining deletion marker and quota records. Confirm [account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) is reachable for every enabled provider.
- The device profile remains after cloud deletion. Confirm sync stays disabled after relaunch. Check the local deletion option separately using synthetic data. An exported backup and copies on other devices remain outside this operation.
- Configure a monitored `VITE_ROOK_SUPPORT_EMAIL`. Check the Help panel and the generated `support.html`. Confirm operator identity, contact, purposes, retention and deletion terms. Publish approved privacy and support pages at public HTTPS URLs after approval. Keep the in-app text in sync. The fallback public issue tracker is for fictional bug reports only.
- Review [App Privacy](https://developer.apple.com/app-store/app-privacy-details/) against the actual shipped configuration. Inspect account identifiers, email, optional name, training logs and measurements, restrictions, user text, imported plans, photos selected for analysis, usage limits and operational logs. For each enabled service record recipient, purpose, linkage, actual retention, deletion and any tracking. Check the backend, hosting and SDKs too.
- Verify OpenAI permission separately for Coach, planning, restrictions and import. Denial must send no content. Reset permissions and try again. Photo review asks every time. Check the manual path for unknown age and under 18. The profile age is self-reported. Verify provider settings and actual retention before publishing policy language. See [Apple privacy guidance](https://developer.apple.com/app-store/review/guidelines/#privacy).
- Check `docs/visual-provenance-exceptions.md` and retain evidence for the base R and its derivatives. Retain the exercise illustration license and credits in Appearance. Resolve [rights](https://developer.apple.com/app-store/review/guidelines/#intellectual-property) before submitting screenshots.

## Device checks to record against the actual build

| Area | Verify on the signed build |
| --- | --- |
| First run | Clean install, upgrade, restored profile, skip, Try a set, Freestyle, repeat and restore from backup. No unexpected account or AI requests. |
| Layout | Small and large iPhones, iPad including narrow window, supported rotations, numeric keyboard on the final set, light and dark themes. Check enlarged text, Reduce Motion, VoiceOver, focus order and day movement without drag. |
| Active training | Mark one set complete and leave another as a draft. Interrupt with a call, lock, suspend, terminate and relaunch. Repeat at midnight, after a time zone change and with a storage error. No lost or duplicate sets. |
| Rest | Grant and deny notifications. Extend, skip, end, restart and lock. Check the remaining time and verify only the latest rest produces one notification, with no private information. |
| Accounts | Guest to linked, wrong account, cancel, email verification, Apple, Google, password reset and a collision. On two devices edit the same workout offline, delete another, reconnect in both orders. Verify the conflict summary, retained edits, isolation after sign-out, deletion and a stale client. |
| Backup | Use a large archive with photos. Cancel the share sheet, test insufficient space, repeat and restore. Check counts, images, local Coach history, memory and usable training data. Inspect temporary files. |
| Coach | Test real responses with approved test data, declined permissions, revoked access, timeout, rate limit and service outage. Review an edited split, save it for the next block and change equipment before applying. No automatic application. |
| Progress | Log a different session from the planned one. Compare Today, Coach, History and Progress. Verify the dates of the weekly review. Swipe across the New Records artwork in both directions. Check Dec 17 and Dec 18. |

## Suggested reviewer route

Open ROOK, use the local start option and log a set in Freestyle. Finish it and open Progress. Open Profile to create or edit a weekly plan. In Coach, ask for a different split, review the comparison and cancel or confirm. Open Profile → Help for privacy controls and Profile → Account & sync for account settings. Supply working reviewer access separately for any enabled online feature. Confirm labels and paths on the submitted build.

Complete the [age rating](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating/), [EU trader status](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/), [device screenshots](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/), review contact and test access using verified owner information. Keep live credentials out of these notes.
