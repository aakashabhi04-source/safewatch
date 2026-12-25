import { analyse, engineKind, excerpt, DEFAULT_THRESHOLD } from "./engine";
import type { NewAlert } from "./types";

/** Example messages for a brand-new account, one per kind of alert, with how long ago each "arrived". */
export const DEMO_MESSAGES: { text: string; daysAgo: number; hoursAgo: number }[] = [
  { text: "you are a pathetic loser, nobody likes you at school", daysAgo: 0, hoursAgo: 2 },
  { text: "i know where you live. watch your back tomorrow", daysAgo: 1, hoursAgo: 5 },
  { text: "you throw like a girl, women are so stupid at sports", daysAgo: 2, hoursAgo: 3 },
  { text: "you're so pretty. this is our little secret ok, dont tell your parents we talk", daysAgo: 4, hoursAgo: 1 },
  { text: "lol you middle school kids are so childish and dumb", daysAgo: 5, hoursAgo: 6 },
];

/**
 * Example alerts (is_demo) made by running the detector on DEMO_MESSAGES, so their category,
 * score, priority and reasons are exactly what a real check of the same text gives.
 */
export function demoAlerts(threshold = DEFAULT_THRESHOLD): NewAlert[] {
  const ago = (days: number, hours: number) => new Date(Date.now() - (days * 24 + hours) * 3600e3).toISOString();
  return DEMO_MESSAGES.flatMap(({ text, daysAgo, hoursAgo }) => {
    const r = analyse(text, threshold);
    if (!r.flagged || !r.priority) return [];
    return [{
      created_at: ago(daysAgo, hoursAgo), excerpt: excerpt(text), category: r.category, score: r.score,
      priority: r.priority, reasons: r.reasons, source: r.source, is_demo: true,
    }];
  });
}

/** Resolves true once the trained model has replaced the keyword fallback, or false after `timeoutMs`. */
export function modelReady(timeoutMs = 60_000): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (engineKind() === "model") resolve(true);
      else if (Date.now() - start >= timeoutMs) resolve(false);
      else setTimeout(tick, 250);
    };
    tick();
  });
}
