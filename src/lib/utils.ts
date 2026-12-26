import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Local calendar date as YYYY-MM-DD (never toISOString, which is UTC). */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** How an alert's strength is shown. A safety-phrase alert's level comes from the phrase, not the
 *  AI score, so showing that score (often low) beside "High" would contradict the level. */
export const riskText = (score: number, source: "model" | "rule") =>
  source === "rule" ? "safety phrase" : `risk ${pct(score)}`;
