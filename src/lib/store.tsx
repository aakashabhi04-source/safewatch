import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { backend } from "./backend";
import { analyse, excerpt, type AnalysisResult } from "./engine";
import { demoAlerts } from "./demo";
import { localDate } from "./utils";
import type { Alert, AppUser, AuditEntry, ReviewStatus, SafeCount, Settings } from "./types";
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
  refresh(): Promise<void>;
  check(text: string): Promise<{ result: AnalysisResult; alert: Alert | null }>;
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
    setAlerts(a); setSafeCounts(s); setAudit(l);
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
        const key = "safewatch-signin-" + user.id;
        let logged = false;
        try { logged = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
        if (!logged) await backend.addAudit("sign in");
        await purge(s.retention_days);
        await loadAll();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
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

  const value = useMemo<Ctx>(() => ({
    user, authChecked, loading, error, settings, alerts, safeCounts, audit,
    refresh: loadAll,
    async check(text) {
      const result = analyse(text, settings.threshold);
      if (!result.flagged) {
        // Safe messages are never stored: only today's count goes up.
        await backend.incrementSafe(localDate());
        setSafeCounts(await backend.listSafeCounts());
        return { result, alert: null };
      }
      const alert = await backend.createAlert({
        excerpt: excerpt(text), category: result.category, score: result.score,
        priority: result.priority!, reasons: result.reasons, source: result.source, is_demo: false,
      });
      await backend.addAudit("alert created", alert.id);
      await loadAll();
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
      await backend.signOut();
      started.current = null;
      setUser(null); setAlerts([]); setAudit([]); setSafeCounts([]);
    },
  }), [user, authChecked, loading, error, settings, alerts, safeCounts, audit, loadAll]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
