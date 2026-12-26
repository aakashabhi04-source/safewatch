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
  /** set for alerts sent by a linked child phone */
  app?: string | null;
  sender?: string | null;
  device_id?: string | null;
}
export type NewAlert = Omit<Alert, "id" | "created_at" | "review_status" | "app" | "sender" | "device_id"> & { created_at?: string; review_status?: ReviewStatus };

export type AuditAction =
  | "sign in" | "alert created" | "review changed" | "alert deleted" | "retention purge"
  | "settings changed" | "all data deleted" | "phone linked" | "phone removed" | "phone alert received";

export interface AuditEntry { id: string; created_at: string; action: AuditAction; alert_id: string | null }
export interface Device {
  id: string; name: string; created_at: string; paired_at: string | null; last_seen_at: string | null;
}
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
  /** `event` is the auth event name where the backend has one (e.g. "PASSWORD_RECOVERY") */
  onAuthChange(cb: (u: AppUser | null, event?: string) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  /** sends the sign-up confirmation email again (email backends only) */
  resendConfirmation?(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** emails a password reset link (email backends only) */
  resetPassword?(email: string): Promise<void>;
  /** sets a new password for the signed-in user, e.g. after a reset link */
  updatePassword?(password: string): Promise<void>;
  /** error from an auth link the app was opened with (e.g. an expired confirmation link) */
  authRedirectError?: { code: string; message: string } | null;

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

  /* Linked child phones (online backends only) */
  devices?: {
    list(): Promise<Device[]>;
    /** one-time pairing code (8 characters, no dash), valid 10 minutes */
    createPairingCode(name: string): Promise<string>;
    remove(id: string): Promise<void>;
  };
  /** live updates: called when alerts change on the server; returns an unsubscribe function */
  subscribeAlerts?(cb: () => void): () => void;
  /** Web Push subscriptions of this parent's phones (online backends only) */
  push?: {
    save(sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string }): Promise<void>;
    remove(endpoint: string): Promise<void>;
    /** The server's public notification key; "" if the server has none yet. */
    publicKey(): Promise<string>;
  };
}

export const DEFAULT_SETTINGS: Settings = { retention_days: 30, threshold: 0.74 };
