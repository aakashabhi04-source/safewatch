import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { backend } from "./backend";
import { isNetworkError } from "./backend/net";
import { analyse, excerpt, type AnalysisResult } from "./engine";
import { demoAlerts, modelReady } from "./demo";
import { localDate } from "./utils";
import type { Alert, AppUser, AuditEntry, NewAlert, ReviewStatus, SafeCount, Settings } from "./types";
import { DEFAULT_SETTINGS } from "./types";

interface Ctx {
  user: AppUser | null;
  authChecked: boolean;
  loading: boolean;
  error: string | null;
  settings: Settings;
  alerts: Alert[];
  safeCounts: SafeCount[];
  audit: AuditEntry[];
  /** true while showing the copy saved on this device because the server can't be reached */
  offline: boolean;
  /** true after opening a password reset link: the parent must choose a new password */
  recovery: boolean;
  refresh(): Promise<void>;
  /** queued = could not be saved yet (offline); it is saved automatically later */
  check(text: string): Promise<{ result: AnalysisResult; alert: Alert | null; queued?: boolean }>;
  setReview(id: string, s: ReviewStatus): Promise<void>;
  deleteAlert(id: string): Promise<void>;
  /** deletes the example alerts a new account starts with */
  removeDemoAlerts(): Promise<void>;
  saveSettings(s: Settings): Promise<void>;
  deleteAll(): Promise<void>;
  signOut(): Promise<void>;
  updatePassword(password: string): Promise<void>;
  endRecovery(): void;
}
const StoreCtx = createContext<Ctx | null>(null);
export const useStore = () => {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside provider");
  return c;
};

const errorText = (e: unknown) => (e as { message?: string } | null)?.message || String(e);
/** Server unreachable: a network failure, or the browser says it has no connection. */
const isOffline = (e: unknown) => isNetworkError(e) || !navigator.onLine;

// Last data loaded from the server, kept on this device so the app still opens offline (read-only).
type Cache = { alerts?: Alert[]; safeCounts?: SafeCount[]; audit?: AuditEntry[]; settings?: Settings };
const cacheKey = (id: string) => "safewatch-cache-" + id;
const readCache = (id: string): Cache | null => {
  try { return JSON.parse(localStorage.getItem(cacheKey(id)) ?? "null"); } catch { return null; }
};
const saveCache = (id: string, data: Cache) => {
  if (backend.kind !== "supabase") return;
  try { localStorage.setItem(cacheKey(id), JSON.stringify({ ...readCache(id), ...data })); } catch { /* full */ }
};

// Checks made while offline: the result is shown at once and saved here, per account, until the server is reachable.
type Pending = { id: string } & ({ kind: "alert"; alert: NewAlert } | { kind: "safe"; date: string });
const pendingKey = (uid: string) => "safewatch-pending-saves-" + uid;
const readPending = (uid: string): Pending[] => {
  try { return JSON.parse(localStorage.getItem(pendingKey(uid)) ?? "[]"); } catch { return []; }
};
const writePending = (uid: string, p: Pending[]) => {
  try {
    if (p.length) localStorage.setItem(pendingKey(uid), JSON.stringify(p.slice(-200)));
    else localStorage.removeItem(pendingKey(uid));
  } catch { /* full */ }
};
type PendingBody = { kind: "alert"; alert: NewAlert } | { kind: "safe"; date: string };
const queue = (uid: string, item: PendingBody) =>
  writePending(uid, [...readPending(uid), { ...item, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) } as Pending]);
const clearLocal = (uid: string) => {
  try { localStorage.removeItem(cacheKey(uid)); localStorage.removeItem(pendingKey(uid)); } catch { /* ignore */ }
};
// Older versions kept one queue for every account on the device.
try { localStorage.removeItem("safewatch-pending-saves"); } catch { /* ignore */ }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<AppUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [safeCounts, setSafeCounts] = useState<SafeCount[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [offline, setOffline] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [retry, setRetry] = useState(0);
  const started = useRef<string | null>(null);
  const uidRef = useRef<string | null>(null);
  const offlineRef = useRef(false);
  const loadSeq = useRef(0);
  const flushing = useRef<Promise<void> | null>(null);
  const uid = user?.id ?? null;
  uidRef.current = uid;
  // A link error from an email is only relevant on the sign-in page; forget it once signed in.
  useEffect(() => { if (uid) backend.authRedirectError = null; }, [uid]);

  // Token refreshes re-send the same user: keep the same object so effects keyed on it don't restart.
  const setUser = useCallback((u: AppUser | null) => {
    setUserState((prev) => (prev?.id === u?.id ? prev : u));
  }, []);
  const markOffline = (v: boolean) => { offlineRef.current = v; setOffline(v); };

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => alive && setAuthChecked(true), 15000);
    backend.currentUser().then((u) => { if (alive) { setUser(u); setAuthChecked(true); clearTimeout(t); } })
      .catch(() => alive && setAuthChecked(true));
    const off = backend.onAuthChange((u, event) => {
      setUser(u); setAuthChecked(true);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (!u) setRecovery(false);
    });
    return () => { alive = false; clearTimeout(t); off(); };
  }, [setUser]);

  /** Loads alerts, safe counts and audit. Only the newest call's answer is used. */
  const loadAll = useCallback(async () => {
    const seq = ++loadSeq.current;
    const id = uidRef.current;
    const wasOffline = offlineRef.current;
    const [a, s, l] = await Promise.all([backend.listAlerts(), backend.listSafeCounts(), backend.listAudit()]);
    if (seq !== loadSeq.current || id !== uidRef.current) return;
    setAlerts(a); setSafeCounts(s); setAudit(l); markOffline(false); setError(null);
    if (id) saveCache(id, { alerts: a, safeCounts: s, audit: l });
    if (wasOffline) {
      // Settings may have changed elsewhere while this device was showing its saved copy.
      const fresh = await backend.getSettings().catch(() => null);
      if (fresh && id === uidRef.current) { setSettings(fresh); if (id) saveCache(id, { settings: fresh }); }
    }
  }, []);

  async function purge(days: number) {
    const cutoff = new Date(Date.now() - days * 86400e3).toISOString();
    const n = await backend.purgeBefore(cutoff);
    if (n > 0) await backend.addAudit("retention purge");
    return n;
  }

  /** Runs once per sign-in: first-run setup + demo seed, sign-in audit, retention purge. */
  useEffect(() => {
    if (!uid || started.current === uid) return;
    started.current = uid;
    (async () => {
      setLoading(true);
      try {
        // Known offline: don't wait on requests that stall behind a token refresh; use this device's copy.
        if (!navigator.onLine && backend.kind === "supabase") throw Object.assign(new Error("offline"), { name: "AuthRetryableFetchError" });
        let s = await backend.getSettings();
        // Remembered on the device so the examples are still added if this first start is interrupted.
        const demoKey = "safewatch-demo-pending-" + uid;
        if (!s) {
          try { localStorage.setItem(demoKey, "1"); } catch { /* ignore */ }
          s = DEFAULT_SETTINGS;
          await backend.saveSettings(s);
        }
        let isNew = false;
        try { isNew = localStorage.getItem(demoKey) === "1"; } catch { /* ignore */ }
        if (uidRef.current !== uid) return;
        setSettings(s);
        saveCache(uid, { settings: s });
        const key = "safewatch-signin-" + uid;
        let logged = false;
        try { logged = sessionStorage.getItem(key) === "1"; } catch { /* ignore */ }
        if (!logged) {
          await backend.addAudit("sign in");
          try { sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
        }
        await purge(s.retention_days);
        await loadAll();
        if (isNew) {
          // Example alerts must match what the detector says, so wait for the trained model.
          const threshold = s.threshold;
          void modelReady().then(async (ok) => {
            if (!ok || uidRef.current !== uid) return;
            try { localStorage.removeItem(demoKey); } catch { /* ignore */ }
            for (const d of demoAlerts(threshold)) await backend.createAlert(d);
            await loadAll();
          }).catch(() => { /* examples are optional */ });
        }
      } catch (e) {
        started.current = null; // retried when the connection returns or the app is shown again
        if (uidRef.current !== uid) return;
        const cached = readCache(uid);
        if (cached && isOffline(e)) {
          // Offline: show the copy from this device.
          if (cached.settings) setSettings(cached.settings);
          setAlerts(cached.alerts ?? []); setSafeCounts(cached.safeCounts ?? []); setAudit(cached.audit ?? []);
          markOffline(true);
        } else setError(isOffline(e) ? "Can't reach the server. Check the connection; SafeWatch tries again automatically." : errorText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [uid, loadAll, retry]);

  /** Sends checks saved while offline, one call at a time, oldest first. */
  const flushPending = useCallback((): Promise<void> => {
    if (flushing.current) return flushing.current;
    const id = uidRef.current;
    if (!id || !readPending(id).length) return Promise.resolve();
    flushing.current = (async () => {
      let sent = 0;
      for (;;) {
        const item = readPending(id)[0];
        if (!item || uidRef.current !== id) break;
        try {
          if (item.kind === "safe") await backend.incrementSafe(item.date);
          else {
            const a = await backend.createAlert(item.alert);
            writePending(id, readPending(id).filter((p) => p.id !== item.id));
            sent++;
            await backend.addAudit("alert created", a.id).catch(() => {});
            continue;
          }
        } catch (e) {
          // Drop only what the database will refuse every time (bad data, a failed check, row security),
          // e.g. a phone clock far ahead; outages, rate limits and expired sign-ins are retried later.
          const code = String((e as { code?: unknown })?.code ?? "");
          const permanent = /^(22|23)/.test(code) || code === "P0001" || code === "42501";
          if (!permanent || isNetworkError(e) || !navigator.onLine) break;
          writePending(id, readPending(id).filter((p) => p.id !== item.id));
          continue;
        }
        writePending(id, readPending(id).filter((p) => p.id !== item.id));
        sent++;
      }
      if (sent) await loadAll().catch(() => {});
    })().finally(() => { flushing.current = null; });
    return flushing.current;
  }, [loadAll]);

  // Back online, or the app shown again (a phone app in the background misses live updates):
  // finish a failed start-up, send queued checks and catch up. visibilitychange and focus often
  // fire together, so they share one short-delayed handler.
  useEffect(() => {
    if (!uid) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const resume = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (started.current !== uid) setRetry((n) => n + 1);
        else loadAll().catch(() => {});
        flushPending();
      }, 300);
    };
    flushPending();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
    };
  }, [uid, loadAll, flushPending]);

  // Alerts from a linked child phone arrive on the server: refresh when they do.
  useEffect(() => {
    if (!uid || !backend.subscribeAlerts) return;
    return backend.subscribeAlerts(() => { loadAll().catch(() => {}); });
  }, [uid, loadAll]);

  const value = useMemo<Ctx>(() => ({
    user, authChecked, loading, error, settings, alerts, safeCounts, audit, offline, recovery,
    refresh: loadAll,
    async check(text) {
      // The model runs on this device, so the result never waits for the network.
      const result = analyse(text, settings.threshold);
      const checkedAt = new Date().toISOString();
      if (!result.flagged) {
        // Safe messages are never stored: only today's count goes up.
        const date = localDate();
        try {
          if (!navigator.onLine && backend.kind === "supabase") throw new Error("offline");
          await backend.incrementSafe(date);
        } catch {
          if (uid) queue(uid, { kind: "safe", date });
          return { result, alert: null, queued: true };
        }
        backend.listSafeCounts().then(setSafeCounts).catch(() => {});
        return { result, alert: null };
      }
      const draft: NewAlert = {
        excerpt: excerpt(text), category: result.category, score: result.score,
        priority: result.priority!, reasons: result.reasons, source: result.source, is_demo: false,
      };
      let alert: Alert;
      try {
        if (!navigator.onLine && backend.kind === "supabase") throw new Error("offline");
        alert = await backend.createAlert(draft);
      } catch {
        // Not saved: keep it, with the time of the check, and send it when the server is reachable.
        if (uid) queue(uid, { kind: "alert", alert: { ...draft, created_at: checkedAt } });
        return { result, alert: null, queued: true };
      }
      await backend.addAudit("alert created", alert.id).catch(() => {});
      await loadAll().catch(() => {});
      return { result, alert };
    },
    async setReview(id, s) {
      await backend.setReview(id, s);
      await backend.addAudit("review changed", id);
      await loadAll();
    },
    async deleteAlert(id) {
      await backend.deleteAlert(id);
      await backend.addAudit("alert deleted", id);
      await loadAll();
    },
    async removeDemoAlerts() {
      for (const a of alerts.filter((x) => x.is_demo)) {
        await backend.deleteAlert(a.id);
        await backend.addAudit("alert deleted", a.id);
      }
      await loadAll();
    },
    async saveSettings(s) {
      await backend.saveSettings(s);
      setSettings(s);
      if (uid) saveCache(uid, { settings: s });
      await backend.addAudit("settings changed");
      await purge(s.retention_days);
      await loadAll();
    },
    async deleteAll() {
      await backend.deleteAllData();
      if (uid) writePending(uid, []);
      await backend.saveSettings(DEFAULT_SETTINGS);
      setSettings(DEFAULT_SETTINGS);
      await backend.addAudit("all data deleted");
      await loadAll();
    },
    async signOut() {
      await backend.signOut();
      if (uid) clearLocal(uid);
      started.current = null;
      setUser(null); setRecovery(false); setError(null); markOffline(false);
      setAlerts([]); setAudit([]); setSafeCounts([]); setSettings(DEFAULT_SETTINGS);
    },
    async updatePassword(password) {
      if (!backend.updatePassword) throw new Error("Passwords can't be changed here.");
      await backend.updatePassword(password);
      setRecovery(false);
    },
    endRecovery() { setRecovery(false); },
  }), [user, uid, authChecked, loading, error, settings, alerts, safeCounts, audit, offline, recovery, loadAll, setUser]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
