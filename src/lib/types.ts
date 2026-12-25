import type { CategoryKey, Priority } from "./engine";

export type ReviewStatus = "pending" | "confirmed" | "uncertain" | "dismissed";

export interface Alert {
  id: string;
  created_at: string; // ISO
  excerpt: string; // max 280 chars
  category: CategoryKey;
  score: number;
  priority: Priority;
  reasons: string[];
  source: "model" | "rule";
  review_status: ReviewStatus;
  is_demo: boolean;
}
export type NewAlert = Omit<Alert, "id" | "created_at" | "review_status"> & { created_at?: string; review_status?: ReviewStatus };

export type AuditAction =
  | "sign in" | "alert created" | "review changed" | "alert deleted" | "retention purge"
  | "settings changed" | "all data deleted";

export interface AuditEntry { id: string; created_at: string; action: AuditAction; alert_id: string | null }
export interface Settings { retention_days: number; threshold: number }
export interface SafeCount { date: string; count: number }
export interface AppUser { id: string; email?: string; name?: string }

/** Storage + auth. One implementation for Supabase, one for the Claude artifact database. */
export interface Backend {
  kind: "supabase" | "claude" | "local";
  /** true if this backend has its own sign-in screen */
  passwordAuth: boolean;
  /** on-device app: the password is a parent PIN kept on this phone */
  pinAuth?: boolean;
  hasAccount?(): boolean;
  currentUser(): Promise<AppUser | null>;
  onAuthChange(cb: (u: AppUser | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;

  listAlerts(): Promise<Alert[]>;
  createAlert(a: NewAlert): Promise<Alert>;
  setReview(id: string, status: ReviewStatus): Promise<void>;
  deleteAlert(id: string): Promise<void>;
  /** delete alerts created before `beforeIso`, returning how many */
  purgeBefore(beforeIso: string): Promise<number>;

  incrementSafe(date: string): Promise<void>;
  listSafeCounts(): Promise<SafeCount[]>;

  listAudit(): Promise<AuditEntry[]>;
  addAudit(action: AuditAction, alertId?: string | null): Promise<void>;

  /** null when the parent has no settings row yet (a brand-new account) */
  getSettings(): Promise<Settings | null>;
  saveSettings(s: Settings): Promise<void>;
  deleteAllData(): Promise<void>;
}

export const DEFAULT_SETTINGS: Settings = { retention_days: 30, threshold: 0.74 };
