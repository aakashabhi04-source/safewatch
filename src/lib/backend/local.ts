import type { Alert, AppUser, AuditEntry, Backend, SafeCount, Settings } from "../types";

/**
 * On-device backend for the installable phone app. Everything is kept in this
 * phone's browser storage and never leaves the device. Sign-in is a parent
 * account with a PIN, stored only as a salted SHA-256 hash, so a child who
 * picks up the phone cannot open the dashboard.
 */
interface Account { email: string; salt: string; hash: string }
interface Data { settings: Settings | null; alerts: Alert[]; safe: SafeCount[]; audit: AuditEntry[] }

const ACC = "safewatch:account";
const SESSION = "safewatch:session";
const DATA = "safewatch:data";

const read = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
};
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function hashPin(pin: string, salt: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function createBackend(): Backend {
  const listeners = new Set<(u: AppUser | null) => void>();
  const me = (): AppUser | null => {
    const acc = read<Account | null>(ACC, null);
    let ok = false;
    try { ok = sessionStorage.getItem(SESSION) === "1" || localStorage.getItem(SESSION) === "1"; } catch { /* ignore */ }
    return acc && ok ? { id: "local", email: acc.email } : null;
  };
  const emit = () => listeners.forEach((cb) => cb(me()));
  const data = (): Data => read<Data>(DATA, { settings: null, alerts: [], safe: [], audit: [] });
  const save = (d: Data) => write(DATA, d);
  const edit = (f: (d: Data) => void) => { const d = data(); f(d); save(d); };

  return {
    kind: "local",
    passwordAuth: true,
    pinAuth: true,
    hasAccount: () => !!read<Account | null>(ACC, null),
    async currentUser() { return me(); },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async signIn(_email, pin) {
      const acc = read<Account | null>(ACC, null);
      if (!acc) throw new Error("No account on this phone yet. Choose Sign up.");
      if ((await hashPin(pin, acc.salt)) !== acc.hash) throw new Error("Wrong PIN. Try again.");
      localStorage.setItem(SESSION, "1");
      emit();
    },
    async signUp(email, pin) {
      if (read<Account | null>(ACC, null)) throw new Error("This phone already has a parent account. Sign in with your PIN.");
      const salt = newId();
      write(ACC, { email, salt, hash: await hashPin(pin, salt) });
      localStorage.setItem(SESSION, "1");
      emit();
    },
    async signOut() { localStorage.removeItem(SESSION); emit(); },

    async listAlerts() { return data().alerts.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async createAlert(a) {
      const row: Alert = {
        id: newId(), created_at: a.created_at ?? new Date().toISOString(), excerpt: a.excerpt.slice(0, 280),
        category: a.category, score: a.score, priority: a.priority, reasons: a.reasons, source: a.source,
        review_status: a.review_status ?? "pending", is_demo: a.is_demo,
      };
      edit((d) => d.alerts.push(row));
      return row;
    },
    async setReview(id, review_status) { edit((d) => { const a = d.alerts.find((x) => x.id === id); if (a) a.review_status = review_status; }); },
    async deleteAlert(id) { edit((d) => { d.alerts = d.alerts.filter((x) => x.id !== id); }); },
    async purgeBefore(beforeIso) {
      let n = 0;
      edit((d) => { const keep = d.alerts.filter((a) => a.created_at >= beforeIso); n = d.alerts.length - keep.length; d.alerts = keep; });
      return n;
    },
    async incrementSafe(date) {
      edit((d) => { const s = d.safe.find((x) => x.date === date); if (s) s.count++; else d.safe.push({ date, count: 1 }); d.safe = d.safe.slice(-90); });
    },
    async listSafeCounts() { return data().safe; },
    async listAudit() { return data().audit.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async addAudit(action, alertId = null) {
      edit((d) => { d.audit.push({ id: newId(), created_at: new Date().toISOString(), action, alert_id: alertId }); d.audit = d.audit.slice(-1000); });
    },
    async getSettings() { return data().settings; },
    async saveSettings(s) { edit((d) => { d.settings = s; }); },
    async deleteAllData() { save({ settings: null, alerts: [], safe: [], audit: [] }); },
  };
}
