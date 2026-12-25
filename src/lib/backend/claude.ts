import type { Alert, AppUser, AuditEntry, Backend, SafeCount, Settings } from "../types";

/**
 * Backend for the published Claude artifact. Each parent signs in with their
 * Claude account; everything is stored under data/users/<their id>/, which the
 * platform keeps private to that person (not even the app's owner can read it),
 * playing the role of Supabase Row Level Security.
 *
 *   data/users/<id>/profile                 settings
 *   data/users/<id>/profile/alerts/<id>     one document per alert
 *   data/users/<id>/profile/safe/<date>     daily count of safe checks
 *   data/users/<id>/profile/audit/<id>      one document per action
 */
type Snap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined };
type Col = {
  doc(id?: string): DocRef;
  get(): Promise<{ docs: Snap[] }>;
  where(f: string, op: string, v: unknown): Col;
  orderBy(f: string, d?: "asc" | "desc"): Col;
  limit(n: number): Col;
};
type DocRef = {
  id: string;
  get(): Promise<Snap>;
  set(d: Record<string, unknown>): Promise<void>;
  update(d: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  collection(p: string): Col;
};
type DB = { doc(p: string): DocRef; collection(p: string): Col };
declare global {
  interface Window { claude?: { use(name: string): Promise<any> } }
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function createBackend(): Backend {
  let ready: Promise<{ db: DB; user: AppUser } | null> | null = null;
  const connect = () => {
    ready ??= (async () => {
      const c = window.claude;
      if (!c) return null;
      const [db, user] = await Promise.all([c.use("db"), c.use("user")]);
      if (!db || !user) return null;
      const id = await user.id();
      if (!id) return null;
      let name = "";
      try { name = (await user.me())?.name || ""; } catch { /* name is optional */ }
      return { db, user: { id, name } };
    })();
    return ready;
  };
  const root = async () => {
    const r = await connect();
    if (!r) throw new Error("Sign in to Claude to use SafeWatch");
    return r.db.doc(`data/users/${r.user.id}/profile`);
  };
  const col = async (name: "alerts" | "safe" | "audit") => (await root()).collection(name);
  const all = async (name: "alerts" | "safe" | "audit") => (await (await col(name)).get()).docs;

  return {
    kind: "claude",
    passwordAuth: false,
    async currentUser() { return (await connect())?.user ?? null; },
    onAuthChange() { return () => {}; },
    async signIn() {}, async signUp() {}, async signOut() {},

    async listAlerts() {
      const docs = await all("alerts");
      return docs.filter((d) => d.exists).map((d) => ({ ...(d.data() as object), id: d.id }) as Alert)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async createAlert(a) {
      const id = newId();
      const row: Alert = {
        id, created_at: a.created_at ?? new Date().toISOString(), excerpt: a.excerpt.slice(0, 280),
        category: a.category, score: a.score, priority: a.priority, reasons: a.reasons, source: a.source,
        review_status: a.review_status ?? "pending", is_demo: a.is_demo,
      };
      const { id: _omit, ...body } = row;
      await (await col("alerts")).doc(id).set(body);
      return row;
    },
    async setReview(id, review_status) { await (await col("alerts")).doc(id).update({ review_status }); },
    async deleteAlert(id) { await (await col("alerts")).doc(id).delete(); },
    async purgeBefore(beforeIso) {
      const c = await col("alerts");
      const old = (await c.get()).docs.filter((d) => String(d.data()?.created_at ?? "") < beforeIso);
      for (const d of old) await c.doc(d.id).delete();
      return old.length;
    },

    async incrementSafe(date) {
      const ref = (await col("safe")).doc(date);
      const snap = await ref.get();
      const n = snap.exists ? Number(snap.data()?.count ?? 0) : 0;
      await ref.set({ date, count: n + 1 });
    },
    async listSafeCounts() {
      return (await all("safe")).map((d) => d.data() as unknown as SafeCount);
    },

    async listAudit() {
      return (await all("audit")).map((d) => ({ ...(d.data() as object), id: d.id }) as AuditEntry)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async addAudit(action, alertId = null) {
      await (await col("audit")).doc(newId()).set({ action, alert_id: alertId, created_at: new Date().toISOString() });
    },

    async getSettings() {
      const s = await (await root()).get();
      if (!s.exists) return null;
      const d = s.data() as Partial<Settings>;
      return { retention_days: Number(d.retention_days ?? 30), threshold: Number(d.threshold ?? 0.74) };
    },
    async saveSettings(s) { await (await root()).set({ ...s }); },
    async deleteAllData() {
      for (const name of ["alerts", "safe", "audit"] as const) {
        const c = await col(name);
        for (const d of (await c.get()).docs) await c.doc(d.id).delete();
      }
      await (await root()).delete();
    },
  };
}
