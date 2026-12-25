import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Alert, AppUser, AuditEntry, Backend, Settings } from "../types";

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
    const { data } = await sb.auth.getUser();
    if (!data.user) throw new Error("Not signed in");
    return data.user.id;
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
      return toUser(data.session?.user);
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, s) => cb(toUser(s?.user)));
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async signUp(email, password) {
      const { error } = await sb.auth.signUp({ email, password });
      if (error) throw error;
    },
    async signOut() { await sb.auth.signOut(); },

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
      for (const t of ["alerts", "daily_safe_counts", "audit_log", "settings"])
        check(await sb.from(t).delete().eq("user_id", id));
    },
  };
}
