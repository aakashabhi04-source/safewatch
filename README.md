# SafeWatch – AI Parental Monitoring for Cyberbullying and Unsafe Content

React + TypeScript + Tailwind + shadcn-style UI, with Supabase for auth and database.
Detection runs in the browser (`src/lib/engine.ts`), so message text is never sent to a server.

## What's inside

| Path | What it is |
| --- | --- |
| `src/lib/engine.ts` | Detection engine: text cleaning, safety phrase rules, logistic-regression classifier, keyword fallback. Replace this file to swap the detector. |
| `public/model.json` | The trained classifier (81,407 TF-IDF words and word pairs, 6 classes). Format: `classes, vocabulary, idf, coefficients, intercepts, threshold`. |
| `src/lib/store.tsx` | App logic: privacy rules, audit log, retention purge on load, demo seed for new accounts. |
| `src/lib/backend/supabase.ts` | Supabase auth + database (default build). |
| `src/lib/backend/claude.ts` | Alternative backend used by the hosted Claude version (`npm run build:claude`). |
| `src/pages/*` | Login, Dashboard, Check a message, Alert detail, Safety guidance, Audit log, Settings, Model info. |
| `supabase/migrations/*.sql` | Tables, Row Level Security on every table, `increment_safe_count`, nightly retention purge via pg_cron. |
| `supabase/functions/retention-purge` | Optional Edge Function alternative to pg_cron. |
| `training/` | Collects the public datasets, trains the detector and writes `public/model.json` (see `training/SOURCES.md`). |
| `src/test/engine.test.ts` | Engine tests, including a check that the browser model matches scikit-learn on the 6,901-tweet test set. |

## Parent app (installable web app)

`npm run build:app` builds the parent app into `dist-app/` as an installable web app (PWA):
home-screen icon, full screen, and it still opens offline with the last data it loaded.
The GitHub Actions workflow in `.github/workflows/pages.yml` rebuilds it on every push to `main`
and publishes it to the `gh-pages` branch, served at https://aakashabhi04-source.github.io/safewatch/

The published build uses Supabase (settings in `.env.app`): parents sign up and sign in with
email and password, and alerts from linked child phones (`android/`) arrive in the same account.
Without Supabase settings, `build:app` falls back to an on-device version with a parent PIN that
keeps everything on the phone (`src/lib/backend/local.ts`) and cannot link child phones.

On the phone: open the link, then Safari > Share > Add to Home Screen (iPhone) or
Chrome > ⋮ > Install app (Android). A new deploy shows the next time the app is opened online.

## Supabase setup

1. Create a Supabase project. Under **Database > Extensions** enable `pg_cron`.
2. In the **SQL editor**, run both migrations in order:
   `supabase/migrations/20261220000000_safewatch.sql` (tables, Row Level Security, retention purge),
   then `supabase/migrations/20261225000000_child_devices.sql` (child phone linking and alerts).
   `supabase-setup.sql`, where provided, is the same two files in one, for a single paste.
3. In **Authentication > URL Configuration**, set the Site URL to the deployed parent app
   (for example `https://<user>.github.io/safewatch/`) and add it as a redirect URL with `**`
   (`https://<user>.github.io/safewatch/**`), plus `http://localhost:5173/**` for local work.
   Confirmation and password reset emails link back to these addresses.
4. Copy `.env.example` to `.env` (local) or `.env.app` (PWA build) and fill in the project URL
   and anon (publishable) key.
5. `npm install`, then `npm run dev` or `npm run build:app`.

## Import into Lovable

Lovable imports projects from GitHub. Push this folder to a new GitHub repository, then in Lovable
open the project from that repository (or create a project and connect it to the repo), connect
Supabase from Lovable's Supabase integration, and run the migrations above. `src/components/ui`
uses the same file names and props as shadcn/ui, so Lovable's own shadcn components can replace them.

## Privacy rules built in

- Messages are checked on the device: text a parent pastes into the parent app, and new WhatsApp,
  Instagram and SMS notifications on a child phone running the SafeWatch child app (see `android/`).
  Only flagged messages leave the device, as excerpts sent to the parent's own account.
- "I confirm I am allowed to check this message." must be ticked before Analyse.
- Safe messages are never stored; only a daily count.
- Flagged messages are stored as an excerpt of at most 280 characters and deleted after
  `retention_days` (default 30), nightly and on each page load. Any alert can be deleted at once.
- The audit log has no column for message text.

## Measured results

Whole detector on 15,288 held-out messages from 9 public sources, first version → this version:
right category 77.0% → 86.1%, harmful messages caught 81.9% → 84.9%, false alarms 22.0% → 7.2%.
On the original 6,901 tweets alone, six-class accuracy went from 84.7% to 81.6% and false alarms from
21% to 30%. On fresh hand-written phone messages, right category: 48% → 80% (75, mostly English) and
32% → 93% (60, Tanglish).
Data sources, training steps and limits: `training/SOURCES.md`.

## Tests

`npm test` (add `SAFEWATCH_VERIFY=path/to/test.json` to run the scikit-learn agreement check).

## Sign-up emails (custom SMTP)

Supabase's built-in email service only sends to members of the Supabase project team and is
limited to a few emails an hour, so other parents won't receive their confirmation email.
Before inviting other parents, connect your own email provider:

1. Create an SMTP account with a provider (for example Resend, Brevo, SendGrid or Amazon SES)
   and verify the sending domain or address.
2. In Supabase open **Authentication > Emails > SMTP Settings**, turn on **Custom SMTP** and
   enter the host, port, username, password and sender address from the provider.
3. In **Authentication > Rate Limits**, raise "emails sent per hour" to suit.
4. In **Authentication > URL Configuration**, keep the Site URL and redirect URLs pointing at the
   deployed parent app (for example `https://<user>.github.io/safewatch/` and `.../**`).

For a private demo you can instead turn off **Confirm email** under Authentication > Providers >
Email, so accounts can sign in straight away.

## Demo checklist

Before the demo:

1. Create the parent account and open the confirmation email well in advance, then sign in once
   on the demo device. The app starts with five example alerts; remove them from the dashboard
   with **Remove example alerts** if you want an empty start.
2. On the child's Android phone, install the APK from **Child phones** (scan the QR code). If Play
   Protect warns, choose **More details > Install anyway**. Then in **Settings > Apps > SafeWatch**,
   open ⋮ and choose **Allow restricted settings**, otherwise Android blocks notification access.
3. Open the child app and grant notification access and SMS permission.
4. In the parent app open **Child phones**, make a code and type it in the child app's
   **Link with code**.
5. Tap **Send test SMS** in the child app and check that it arrives.

For each rehearsal, use fresh wording for the test messages, or tap **Clear test history** in the
child app first: it skips messages it has already checked and limits texts per hour. At the end,
tap **Unlink** in the child app and remove the phone under **Child phones** in the parent app.

## Instant iPhone notifications (Web Push)

When a linked child phone reports an alert, every phone where the parent turned on **Settings > Instant notifications on this phone** gets a notification within seconds, even with SafeWatch closed. The notification shows the priority, category, app and sender, never the message text. Demo alerts never notify.

How it works: the `alerts_push` trigger (`supabase/migrations/20261226100000_push.sql`) calls the `push-alert` Edge Function through `pg_net`; the function sends a Web Push to each saved subscription and deletes subscriptions the push service reports as gone. Nothing secret is stored in this repository.

On iPhone this needs iOS 16.4 or later, and SafeWatch must be opened from the Home Screen (Safari > Share > Add to Home Screen) before the **Turn on** button appears.

### One-time setup (project owner, all in the Supabase dashboard)

1. **VAPID keys.** On any computer run `npx web-push generate-vapid-keys` and keep the public and private key.
2. **Deploy the function.** Edge Functions > Deploy a new function > name it `push-alert` and paste `supabase/functions/push-alert/index.ts` (or run `supabase functions deploy push-alert --no-verify-jwt`). Open the function's settings and turn **Verify JWT** OFF (the trigger proves itself with a shared secret instead).
3. **Function secrets.** Edge Functions > Secrets, add:
   - `VAPID_PUBLIC_KEY` – the public key from step 1
   - `VAPID_PRIVATE_KEY` – the private key from step 1
   - `VAPID_SUBJECT` – `mailto:` followed by your email address
   - `PUSH_WEBHOOK_SECRET` – a long random string (for example from `openssl rand -hex 32`)
4. **Database.** SQL Editor, run (with the same random string as `PUSH_WEBHOOK_SECRET`):
   ```sql
   select vault.create_secret('<same random secret>', 'push_webhook_secret');
   select vault.create_secret('https://qtmntmylmmveaznzphsk.supabase.co/functions/v1/push-alert', 'push_function_url');
   ```
   then run `supabase/migrations/20261226100000_push.sql`. (Database > Extensions should show `pg_net` enabled afterwards.)
5. **App.** Put the VAPID **public** key in `.env.app` as `VITE_VAPID_PUBLIC_KEY=...` and rebuild/redeploy the app (`npm run build:app`).

Then, on each parent phone: open SafeWatch from the Home Screen > Settings > **Turn on** > Allow, and tap **Send a test**.

To change the secret later, use `select vault.update_secret((select id from vault.secrets where name = 'push_webhook_secret'), '<new secret>');` and update `PUSH_WEBHOOK_SECRET` to match.

Troubleshooting: Edge Functions > push-alert > Logs shows each call (`401` = the two secrets differ; `VAPID keys not set` = step 3). `select * from net._http_response order by created desc limit 5;` shows the trigger's recent calls. Without the Vault secrets the trigger does nothing and alerts are still saved.
