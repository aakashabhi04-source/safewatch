import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Alert, AppUser, AuditEntry, Backend, Device, Settings } from "../types";
import { isNetworkError } from "./net";

/** Supabase auth redirects put `#access_token=…` or `#error=…` in the URL. */
const isAuthHash = (h: string) => /(^#|&)(access_token|error|error_code|error_description)=/.test(h);

/** Reads `#error=…&error_code=…&error_description=…` from an auth link, if the app was opened with one. */
function readRedirectError(hash: string): { code: string; message: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  if (!p.get("error") && !p.get("error_code") && !p.get("error_description")) return null;
  return { code: p.get("error_code") || p.get("error") || "unknown", message: p.get("error_description") || "" };
}

/**
 * Supabase backend. Row Level Security (supabase/migrations) limits every
 * query to the signed-in parent's own rows, so no user_id filter is needed for
 * reads; inserts set user_id explicitly and RLS checks it.
 */
export function createBackend(): Backend {
  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  if (!url || !key) throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY");
  // Read before the client starts, which may clear the hash once it has taken the session from it.
  const startHash = window.location.hash;
  const sb: SupabaseClient = createClient(url, key);
  // Once the client has finished with an auth redirect, drop it from the address bar.
  sb.auth.getSession().finally(() => {
    const h = window.location.hash;
    if (isAuthHash(h) || (isAuthHash(startHash) && (h === "" || h === "#"))) {
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
  });
  const toUser = (u: { id: string; email?: string } | null | undefined): AppUser | null =>
    u ? { id: u.id, email: u.email } : null;
  /** getSession, but never waiting more than a few seconds: with an expired token and no
   *  connection supabase-js keeps retrying the refresh for about 25 seconds. */
  const quickSession = async () => {
    if (!navigator.onLine) return { session: null, error: Object.assign(new Error("offline"), { name: "AuthRetryableFetchError" }) };
    const timeout = new Promise<{ session: null; error: Error }>((resolve) =>
      setTimeout(() => resolve({ session: null, error: Object.assign(new Error("Load failed: timeout"), { name: "AuthRetryableFetchError" }) }), 4000));
    const real = sb.auth.getSession().then(({ data, error }) => ({ session: data.session, error }));
    return Promise.race([real, timeout]);
  };
  const uid = async () => {
    const { session } = await quickSession();
    const user = session?.user ?? savedUser();
    if (!user) throw new Error("Not signed in");
    return user.id;
  };
  let signingOut = false;
  /** The user from the session supabase-js keeps in localStorage, even if its token has expired. */
  const savedUser = (): AppUser | null => {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        if (k.startsWith("sb-") && k.endsWith("-auth-token")) return toUser(JSON.parse(localStorage.getItem(k)!).user);
      }
    } catch { /* ignore */ }
    return null;
  };
  /** Throws a real Error (keeping code, details, hint) so callers can read `.message`. */
  const check = <T,>(r: { data: T; error: { message: string } | null }) => {
    if (r.error) throw Object.assign(new Error(r.error.message), r.error);
    return r.data;
  };
  /** Removes this browser's push subscription row and unsubscribes it (used on sign-out). */
  const forgetPush = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  };
  const appUrl = () => window.location.origin + window.location.pathname;

  return {
    kind: "supabase",
    passwordAuth: true,
    authRedirectError: readRedirectError(startHash),
    async currentUser() {
      const { session, error } = await quickSession();
      const u = toUser(session?.user);
      if (u) return u;
      // An expired session that can't be refreshed because the server is unreachable: stay signed in
      // on the saved session (data is then read from this device) and refresh once the connection is
      // back. navigator.onLine can't be trusted here (iOS reports online behind a dead connection).
      if (isNetworkError(error) || !navigator.onLine) return savedUser();
      return null;
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((event, s) => {
        // A token refresh that failed for lack of a connection reports "no session" (as INITIAL_SESSION
        // or SIGNED_OUT); that is not a sign-out, so keep the parent in the app on the saved session.
        if (!s && event === "INITIAL_SESSION") return;
        if (!s && event === "SIGNED_OUT" && !signingOut && !navigator.onLine) return;
        cb(toUser(s?.user), event);
      });
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async signUp(email, password) {
      // The confirmation email links back to this app (it must be listed in Supabase > Auth > URL Configuration).
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: appUrl() } });
      if (error) throw error;
      // With email confirmation on, an existing address returns a placeholder user with no identities.
      if (data.user && data.user.identities?.length === 0)
        throw new Error("This email already has an account. Sign in instead, or reset your password.");
    },
    async resendConfirmation(email) {
      const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: appUrl() } });
      if (error) throw error;
    },
    async resetPassword(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
      if (error) throw error;
    },
    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw error;
    },
    async signOut() {
      // "local" clears this device's session without needing the server, so it also works offline.
      signingOut = true;
      // Stop this phone's notifications for the account first (needs the session; best effort, 3 s at most).
      await Promise.race([forgetPush(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
      try {
        const { error } = await sb.auth.signOut({ scope: "local" });
        // The session is removed before the server is told, so an error only matters if it is still here.
        if (error && savedUser()) throw error;
      } finally { signingOut = false; }
    },

    async listAlerts() {
      return check(await sb.from("alerts").select("*").order("created_at", { ascending: false })) as Alert[];
    },
    async createAlert(a) {
      const row = { ...a, user_id: await uid(), excerpt: a.excerpt.slice(0, 280) };
      return check(await sb.from("alerts").insert(row).select().single()) as Alert;
    },
    async setReview(id, review_status) {
      check(await sb.from("alerts").update({ review_status }).eq("id", id));
    },
    async deleteAlert(id) { check(await sb.from("alerts").delete().eq("id", id)); },
    async purgeBefore(beforeIso) {
      const rows = check(await sb.from("alerts").delete().lt("created_at", beforeIso).select("id")) as { id: string }[];
      return rows.length;
    },

    async incrementSafe(date) {
      // atomic upsert-increment in SQL (see migration)
      check(await sb.rpc("increment_safe_count", { p_date: date }));
    },
    async listSafeCounts() {
      return check(await sb.from("daily_safe_counts").select("date,count").order("date", { ascending: false }).limit(60)) as { date: string; count: number }[];
    },

    async listAudit() {
      return check(await sb.from("audit_log").select("id,created_at,action,alert_id").order("created_at", { ascending: false }).limit(500)) as AuditEntry[];
    },
    async addAudit(action, alert_id = null) {
      check(await sb.from("audit_log").insert({ user_id: await uid(), action, alert_id }));
    },

    async getSettings() {
      const rows = check(await sb.from("settings").select("retention_days,threshold").limit(1)) as Settings[];
      return rows[0] ?? null;
    },
    async saveSettings(s) {
      check(await sb.from("settings").upsert({ user_id: await uid(), ...s }));
    },
    async deleteAllData() {
      const id = await uid();
      for (const t of ["alerts", "daily_safe_counts", "audit_log", "settings", "devices"])
        check(await sb.from(t).delete().eq("user_id", id));
    },

    devices: {
      async list() {
        return check(await sb.from("devices").select("id,name,created_at,paired_at,last_seen_at")
          .not("paired_at", "is", null).order("paired_at", { ascending: false })) as Device[];
      },
      async createPairingCode(name) {
        return check(await sb.rpc("create_pairing_code", { p_name: name })) as string;
      },
      async remove(id) {
        check(await sb.from("devices").delete().eq("id", id));
        check(await sb.from("audit_log").insert({ user_id: await uid(), action: "phone removed" }));
      },
    },

    subscribeAlerts(cb) {
      let ch: ReturnType<typeof sb.channel> | null = null;
      let closed = false;
      uid().then((id) => {
        if (closed) return;
        // A fresh name each time: re-subscribing under a name still being removed would get a dead channel.
        ch = sb.channel(`alerts-${id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "alerts", filter: `user_id=eq.${id}` }, () => cb())
          .subscribe();
      }).catch(() => { /* not signed in */ });
      return () => { closed = true; if (ch) sb.removeChannel(ch); };
    },

    push: {
      async save({ endpoint, p256dh, auth, userAgent }) {
        check(await sb.rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_user_agent: userAgent ?? null }));
      },
      async remove(endpoint) { check(await sb.from("push_subscriptions").delete().eq("endpoint", endpoint)); },
      async publicKey() {
        const r = await sb.rpc("push_public_key");
        if (!r.error && typeof r.data === "string" && r.data) return r.data;
        // No key yet: the sender creates its keys once and returns only the public one.
        const f = await sb.functions.invoke("push-alert", { body: { init: true } });
        const k = (f.data as { publicKey?: string } | null)?.publicKey;
        return typeof k === "string" ? k : "";
      },
    },
  };
}
