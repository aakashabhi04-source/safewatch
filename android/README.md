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
| Linking with the parent app, alert upload, offline queue | `app/.../sync/` |

The model is `public/model.json` converted to a compact binary by `scripts/model-to-bin.mjs`
(81,407 features). `EngineTest` checks the Kotlin port against scikit-learn on the 6,901-tweet test set.

## Privacy and safety rules

- Safe messages are dropped straight away: never stored, never sent, never uploaded.
- Flagged messages are kept on the phone as an excerpt of at most 280 characters for 30 days, or
  for the retention the parent chose in the parent app when linked.
- To avoid repeat alerts for reposted notifications, the phone remembers a short hash of each
  message in memory only. Only flagged messages' hashes are saved (for 24 hours), so a reboot does
  not text the parent again; nothing about safe messages is written to storage.
- Nothing is included in Android backups or device-to-device transfers.
- The SMS holds the category, app, sender, time and a short quote (90 characters).
- The app shows a "SafeWatch is active" notification, and setup asks the parent to confirm the
  child knows it is installed. Settings are behind a parent PIN.
- It cannot read messages on iPhones; Apple does not allow it.

## Parent app sync

Optionally, the phone can also send flagged alerts to the parent web app (Supabase). SMS alerts
keep working either way.

- **Linking:** in the parent app, make a code (valid 10 minutes). Codes are 8 characters, letters and
  digits without the easily confused I, O, 0 and 1, shown like `ABCD-2345`. On the phone, unlock with
  the PIN, tap **Link with code** under *Parent app* and enter it; the dash is optional and letters
  are capitalised automatically. The phone receives a device token
  (stored in private app storage, never logged) and calls only the `pair_device`, `report_alert`,
  `device_status` and `device_settings` functions from `supabase/migrations/20261225000000_child_devices.sql`.
- **What is sent:** only flagged messages: category, priority, score, reasons, app, sender, time and
  an excerpt of at most 280 characters. Safe messages are never uploaded or queued.
- **Settings:** the phone uses the parent app's detection threshold and retention, fetched after
  linking, after each upload and every few hours. The *Parent app* card shows the values in use.
- **Offline:** failed uploads wait in a queue on the phone (at most 200) and are retried after the next
  successful upload and whenever the app is opened.
- **Removing:** if the parent removes the phone in their app, the phone notices on the next upload or
  when the app is opened, and unlinks itself. **Unlink** on the phone forgets the link locally.

The server is set at build time. Without it the app shows "Online sync isn't set up in this build"
and works with SMS only.

| Gradle property or environment variable | Value |
| --- | --- |
| `SAFEWATCH_SUPABASE_URL` | Project URL, e.g. `https://abcd.supabase.co` |
| `SAFEWATCH_SUPABASE_ANON_KEY` | The project's public anon key |

For example `gradle -p android :app:assembleDebug -PSAFEWATCH_SUPABASE_URL=... -PSAFEWATCH_SUPABASE_ANON_KEY=...`,
or put both lines in `~/.gradle/gradle.properties`. In CI, pass them as environment variables from
repository secrets. The URL must be `https://` (Android blocks plain HTTP).

## Installing and first run

- **Play Protect:** a sideloaded APK may show "Unsafe app blocked" or a Play Protect warning. Tap
  **More details**, then **Install anyway**.
- **Restricted settings (Android 13+):** for apps installed outside the Play Store, the
  notification access switch can be greyed out. Open **App info** (the button under that step on
  the status screen), tap **⋮** in the top corner, choose **Allow restricted settings**, confirm,
  then turn on notification access again.
- **Permissions refused twice:** Android stops asking. The **Allow** button then opens the app's
  settings page, where the permission can be turned on under *Permissions*.
- **Battery optimisation:** Xiaomi, Samsung, Oppo, Vivo and similar phones may stop SafeWatch in the
  background. Set **Settings > Apps > SafeWatch > Battery > Unrestricted** (on Xiaomi also turn on
  *Autostart*). The status screen shows "Last message checked"; if that time stops moving while
  messages arrive, the phone has stopped the listener.

## Testing alerts

**Send test SMS** checks that texts reach the parent's number. To rehearse with real messages, send a
flagged message from another phone. The same message from the same sender is only checked once a
day, the same sender is texted at most once per 10 minutes, and at most 6 texts go out per hour; the
alert list shows why no text was sent ("Saved only: …"). Between rehearsals, tap
**Clear test history** (under *Parent alerts*, behind the PIN) to reset this memory. The alert list
itself is kept.

"Delivery report received" means the network returned a delivery report; some networks send one
even when delivery failed, so confirm with the parent on the first test.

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
