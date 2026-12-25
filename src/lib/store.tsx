import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { backend } from "./backend";
import { analyse, excerpt, type AnalysisResult } from "./engine";
import { demoAlerts } from "./demo";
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
  refresh(): Promise<void>;
  /** queued = could not be saved yet (offline); it is saved automatically later */
  check(text: string): Promise<{ result: AnalysisResult; alert: Alert | null; queued?: boolean }>;
  setReview(id: string, s: ReviewStatus): Promise<void>;
  deleteAlert(id: string): Promise<void>;
  saveSettings(s: Settings): Promise<void>;
  deleteAll(): Promise<void>;
  signOut(): Promise<void>;
}
const StoreCtx = createContext<Ctx | null>(null);
export const useStore = () => {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside provider");
  return c;
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [safeCounts, setSafeCounts] = useState<SafeCount[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const started = useRef<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const again = () => setRetry((n) => n + 1);
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, []);

  // Last data loaded from the server, kept on this device so the app still opens offline (read-only).
  const cacheKey = (id: string) => "safewatch-cache-" + id;
  const saveCache = (id: string, data: object) => {
    if (backend.kind !== "supabase") return;
    try { localStorage.setItem(cacheKey(id), JSON.stringify({ ...JSON.parse(localStorage.getItem(cacheKey(id)) ?? "{}"), ...data })); } catch { /* full */ }
  };
  const readCache = (id: string): { alerts?: Alert[]; safeCounts?: SafeCount[]; audit?: AuditEntry[]; settings?: Settings } | null => {
    try { return JSON.parse(localStorage.getItem(cacheKey(id)) ?? "null"); } catch { return null; }
  };

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => alive && setAuthChecked(true), 15000);
    backend.currentUser().then((u) => { if (alive) { setUser(u); setAuthChecked(true); clearTimeout(t); } })
      .catch(() => alive && setAuthChecked(true));
    const off = backend.onAuthChange((u) => { setUser(u); setAuthChecked(true); });
    return () => { alive = false; clearTimeout(t); off(); };
  }, []);

  const loadAll = useCallback(async () => {
    const [a, s, l] = await Promise.all([backend.listAlerts(), backend.listSafeCounts(), backend.listAudit()]);
    setAlerts(a); setSafeCounts(s); setAudit(l); setOffline(false);
    const u = await backend.currentUser().catch(() => null);
    if (u) saveCache(u.id, { alerts: a, safeCounts: s, audit: l });
  }, []);

  /** Runs once per sign-in: first-run setup + demo seed, sign-in audit, retention purge. */
  useEffect(() => {
    if (!user || started.current === user.id) return;
    started.current = user.id;
    (async () => {
      setLoading(true); setError(null);
      try {
        let s = await backend.getSettings();
        if (!s) {
          // brand-new account: create settings and seed 5 demo alerts
          s = DEFAULT_SETTINGS;
          await backend.saveSettings(s);
          for (const d of demoAlerts()) await backend.createAlert(d);
        }
        setSettings(s);
        saveCache(user.id, { settings: s });
        const key = "safewatch-signin-" + user.id;
        let logged = false;
        try { logged = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
        if (!logged) await backend.addAudit("sign in");
        await purge(s.retention_days);
        await loadAll();
      } catch (e) {
        const cached = readCache(user.id);
        if (cached && (!navigator.onLine || /fetch|network|load failed/i.test(String(e)))) {
          // Offline: show the copy from this device and try again when the connection returns.
          if (cached.settings) setSettings(cached.settings);
          setAlerts(cached.alerts ?? []); setSafeCounts(cached.safeCounts ?? []); setAudit(cached.audit ?? []);
          setOffline(true);
          started.current = null;
        } else setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [user, loadAll, retry]);

  // A phone app in the background misses live updates: catch up when it comes back.
  useEffect(() => {
    if (!user) return;
    const onShow = () => { if (document.visibilityState === "visible") loadAll().catch(() => {}); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => { document.removeEventListener("visibilitychange", onShow); window.removeEventListener("focus", onShow); };
  }, [user, loadAll]);

  // Alerts from a linked child phone arrive on the server: refresh when they do.
  useEffect(() => {
    if (!user || !backend.subscribeAlerts) return;
    return backend.subscribeAlerts(() => { loadAll().catch(() => {}); });
  }, [user, loadAll]);

  async function purge(days: number) {
    const cutoff = new Date(Date.now() - days * 86400e3).toISOString();
    const n = await backend.purgeBefore(cutoff);
    if (n > 0) await backend.addAudit("retention purge");
    return n;
  }

  // Checks made while offline: the result is shown at once and saved here until the server is reachable.
  const PENDING_KEY = "safewatch-pending-saves";
  type Pending = { kind: "alert"; alert: NewAlert } | { kind: "safe"; date: string };
  const readPending = (): Pending[] => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]"); } catch { return []; } };
  const writePending = (p: Pending[]) => localStorage.setItem(PENDING_KEY, JSON.stringify(p.slice(-200)));

  const flushPending = useCallback(async () => {
    let items = readPending();
    if (!items.length || !user) return;
    while (items.length) {
      const item = items[0];
      try {
        if (item.kind === "safe") await backend.incrementSafe(item.date);
        else { const a = await backend.createAlert(item.alert); await backend.addAudit("alert created", a.id); }
      } catch { break; }
      items = items.slice(1);
      writePending(items);
    }
    await loadAll().catch(() => {});
  }, [user, loadAll]);

  useEffect(() => {
    if (!user) return;
    flushPending();
    window.addEventListener("online", flushPending);
    return () => window.removeEventListener("online", flushPending);
  }, [user, flushPending]);

  const value = useMemo<Ctx>(() => ({
    user, authChecked, loading, error, settings, alerts, safeCounts, audit, offline,
    refresh: loadAll,
    async check(text) {
      // The model runs on this device, so the result never waits for the network.
      const result = analyse(text, settings.threshold);
      if (!result.flagged) {
        // Safe messages are never stored: only today's count goes up.
        const date = localDate();
        try {
          await backend.incrementSafe(date);
          setSafeCounts(await backend.listSafeCounts());
          return { result, alert: null };
        } catch {
          writePending([...readPending(), { kind: "safe", date }]);
          return { result, alert: null, queued: true };
        }
      }
      const draft: NewAlert = {
        excerpt: excerpt(text), category: result.category, score: result.score,
        priority: result.priority!, reasons: result.reasons, source: result.source, is_demo: false,
      };
      try {
        const alert = await backend.createAlert(draft);
        await backend.addAudit("alert created", alert.id);
        await loadAll();
        return { result, alert };
      } catch {
        writePending([...readPending(), { kind: "alert", alert: draft }]);
        return { result, alert: null, queued: true };
      }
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
    async saveSettings(s) {
      await backend.saveSettings(s);
      setSettings(s);
      await backend.addAudit("settings changed");
      await purge(s.retention_days);
      await loadAll();
    },
    async deleteAll() {
      await backend.deleteAllData();
      await backend.saveSettings(DEFAULT_SETTINGS);
      setSettings(DEFAULT_SETTINGS);
      await backend.addAudit("all data deleted");
      await loadAll();
    },
    async signOut() {
      if (user) try { localStorage.removeItem(cacheKey(user.id)); } catch { /* ignore */ }
      await backend.signOut();
      started.current = null;
      setUser(null); setAlerts([]); setAudit([]); setSafeCounts([]);
    },
  }), [user, authChecked, loading, error, settings, alerts, safeCounts, audit, offline, loadAll]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
