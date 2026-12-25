# SafeWatch – child-phone app (Android)

Runs on the child's Android phone. It reads new **WhatsApp, Instagram and SMS** notifications,
checks each message on the phone with the same detector as the web app, and sends the parent a
**text message** (works with iPhone or Android) only when a message is flagged.

## How it works

| Part | File |
| --- | --- |
| Detector (cleaning, phrase rules, TF-IDF + logistic regression) | `engine/src/main/kotlin/.../Engine.kt` |
| Reading message notifications | `app/.../monitor/MessageExtractor.kt`, `MonitorService.kt` |
| When to text the parent (minimum priority, repeat grouping, 6 per hour cap) | `app/.../alert/AlertPolicy.kt` |
| Sending the SMS | `app/.../alert/SmsSender.kt` |
| Setup, PIN lock, status screen | `app/.../ui/` |

The model is `public/model.json` converted to a compact binary by `scripts/model-to-bin.mjs`
(81,407 features). `EngineTest` checks the Kotlin port against scikit-learn on the 6,901-tweet test set.

## Privacy and safety rules

- Safe messages are dropped straight away: never stored, never sent.
- Flagged messages are kept on the phone as an excerpt of at most 280 characters for 30 days.
- The SMS holds the category, app, sender, time and a short quote (90 characters).
- The app shows a "SafeWatch is active" notification, and setup asks the parent to confirm the
  child knows it is installed. Settings are behind a parent PIN.
- It cannot read messages on iPhones; Apple does not allow it.

## Limits

- It sees what appears in notifications. Muted chats, or messages read while the chat is open,
  produce no notification and are not checked.
- Someone with access to the phone's settings can turn off notification access.
- The detector was trained on English tweets; it is not tested on Tamil or Tanglish.

## Build

GitHub Actions (`.github/workflows/android.yml`) tests, builds and publishes `SafeWatch-Child.apk`
as a GitHub release on every change. To sign every build with the same key (so updates install over
the old version), add the repository secrets `SIGNING_KEYSTORE_BASE64` and `SIGNING_STORE_PASSWORD`.

Locally: `node scripts/model-to-bin.mjs`, then `gradle -p android :engine:test :app:assembleRelease`
with the Android SDK installed.
