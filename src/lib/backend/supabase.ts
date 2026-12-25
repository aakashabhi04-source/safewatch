import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Alert, AppUser, AuditEntry, Backend, Device, Settings } from "../types";

/**
 * Supabase backend. Row Level Security (supabase/migrations) limits every
 * query to the signed-in parent's own rows, so no user_id filter is needed for
 * reads; inserts set user_id explicitly and RLS checks it.
 */
export function createBackend(): Backend {
  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  if (!url || !key) throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY");
  const sb: SupabaseClient = createClient(url, key);
  const toUser = (u: { id: string; email?: string } | null | undefined): AppUser | null =>
    u ? { id: u.id, email: u.email } : null;
  const uid = async () => {
    // getSession reads the saved session, so this also works offline.
    const { data } = await sb.auth.getSession();
    const user = data.session?.user ?? savedUser();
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
  const check = <T,>(r: { data: T; error: unknown }) => {
    if (r.error) throw r.error;
    return r.data;
  };

  return {
    kind: "supabase",
    passwordAuth: true,
    async currentUser() {
      const { data } = await sb.auth.getSession();
      // Offline with an expired session the token can't be refreshed: stay signed in on the saved
      // session (data is then read from this device) and refresh once the connection is back.
      return toUser(data.session?.user) ?? (navigator.onLine ? null : savedUser());
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((event, s) => {
        if (!s && event === "SIGNED_OUT" && !signingOut && !navigator.onLine) return; // failed refresh while offline
        cb(toUser(s?.user));
      });
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async signUp(email, password) {
      // The confirmation email links back to this app (it must be listed in Supabase > Auth > URL Configuration).
      const emailRedirectTo = window.location.origin + window.location.pathname;
      const { error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo } });
      if (error) throw error;
    },
    async resendConfirmation(email) {
      const emailRedirectTo = window.location.origin + window.location.pathname;
      const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo } });
      if (error) throw error;
    },
    async signOut() {
      signingOut = true;
      try { await sb.auth.signOut(); } finally { signingOut = false; }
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
      const ch = sb.channel("alerts-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "alerts" }, () => cb())
        .subscribe();
      return () => { sb.removeChannel(ch); };
    },
  };
}
