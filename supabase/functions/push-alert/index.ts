// Sends an instant notification to every phone of a parent when a child phone reports an alert.
// Called by the alerts_push trigger (supabase/migrations/20261226100000_push.sql) through pg_net.
// Deploy with "Verify JWT" OFF: the caller proves itself with the x-webhook-secret header instead.
// Keys: the webhook secret and the VAPID pair live in the Vault (20261226120000_push_keys.sql);
// the pair is created here on first use. Edge Function secrets VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// PUSH_WEBHOOK_SECRET and VAPID_SUBJECT override them when set.
// (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.)
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const LABELS: Record<string, string> = {
  harassment: "General harassment",
  threat: "Threat",
  self_harm: "Self-harm",
  grooming: "Grooming / sexual request",
  identity_age: "Age-based bullying",
  identity_ethnicity: "Race / ethnicity-based bullying",
  identity_gender: "Gender-based bullying",
  identity_religion: "Religion-based bullying",
};

// The parent app calls {"init": true} from the browser.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });

/** Compares two strings in time that does not depend on where they differ. */
function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

type Config = { webhook: string; pub: string; priv: string };

const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function loadConfig(sb: ReturnType<typeof admin>): Promise<Config> {
  const { data } = await sb.rpc("push_config");
  const c = (data ?? {}) as Record<string, string | null>;
  return {
    webhook: Deno.env.get("PUSH_WEBHOOK_SECRET") || c.webhook_secret || "",
    pub: Deno.env.get("VAPID_PUBLIC_KEY") || c.vapid_public || "",
    priv: Deno.env.get("VAPID_PRIVATE_KEY") || c.vapid_private || "",
  };
}

/** Creates and saves the VAPID pair the first time; if two calls race, both use the saved one. */
async function ensureKeys(sb: ReturnType<typeof admin>, cfg: Config): Promise<Config> {
  if (cfg.pub && cfg.priv) return cfg;
  const pair = webpush.generateVAPIDKeys();
  const { error } = await sb.rpc("push_store_vapid", { p_public: pair.publicKey, p_private: pair.privateKey });
  if (error) throw new Error("could not save keys");
  return loadConfig(sb);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const sb = admin();
  let body: Record<string, unknown> = {};
  try { body = (await req.json()) ?? {}; } catch { /* bad body */ }

  // {"init": true}: anyone may ask for the PUBLIC key (the app needs it to subscribe).
  // The private key is never returned or logged.
  if (body.init === true) {
    try {
      const cfg = await ensureKeys(sb, await loadConfig(sb));
      return json(200, { publicKey: cfg.pub });
    } catch {
      return json(500, { error: "keys unavailable" });
    }
  }

  let cfg = await loadConfig(sb);
  if (!cfg.webhook || !safeEqual(req.headers.get("x-webhook-secret") ?? "", cfg.webhook)) return json(401, { error: "unauthorized" });
  try { cfg = await ensureKeys(sb, cfg); } catch { return json(500, { error: "keys unavailable" }); }
  const subject = Deno.env.get("VAPID_SUBJECT") || "https://aakashabhi04-source.github.io/safewatch/";
  webpush.setVapidDetails(subject, cfg.pub, cfg.priv);

  const alertId = String(body.alert_id ?? "");
  if (!UUID.test(alertId)) return json(400, { error: "alert_id required" });

  // The alert's own user_id decides who is notified, not the request body.
  const { data: alert, error } = await sb.from("alerts")
    .select("id,user_id,category,priority,app,sender,source,is_demo").eq("id", alertId).maybeSingle();
  if (error) return json(500, { error: error.message });
  if (!alert || alert.is_demo) return json(200, { sent: 0 });

  const { data: subs, error: subErr } = await sb.from("push_subscriptions")
    .select("id,endpoint,p256dh,auth").eq("user_id", alert.user_id);
  if (subErr) return json(500, { error: subErr.message });
  if (!subs?.length) return json(200, { sent: 0 });

  // Lock screens are visible to anyone nearby: never include the message itself.
  const label = LABELS[alert.category] ?? "Concerning message";
  const app = clean(alert.app, 40), sender = clean(alert.sender, 80);
  const payload = JSON.stringify({
    title: `SafeWatch: ${alert.priority} alert`,
    body: `${label}${app ? ` on ${app}` : ""}${sender ? ` from ${sender}` : ""}. Tap to review.`,
    url: `#alert-${alert.id}`,
    tag: alert.id,
  });

  const gone: string[] = [];
  const results = await Promise.allSettled(subs.map((s) =>
    webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
      { TTL: 3600, urgency: "high", timeout: 10000 })
      .catch((e: { statusCode?: number }) => {
        if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.id);
        throw e;
      })));
  if (gone.length) await sb.from("push_subscriptions").delete().in("id", gone);

  const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  for (const f of failed) console.error("push failed", (f.reason as { statusCode?: number })?.statusCode ?? "", String((f.reason as Error)?.message ?? f.reason));
  return json(200, { sent: results.length - failed.length, failed: failed.length, removed: gone.length });
});
