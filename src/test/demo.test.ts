import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { analyse, useModel, excerpt } from "../lib/engine";
import { DEMO_MESSAGES, demoAlerts } from "../lib/demo";

describe("demo alerts", () => {
  beforeAll(() => useModel(JSON.parse(readFileSync("public/model.json", "utf8"))));

  it("flags every example message, each with a different category", () => {
    const cats = DEMO_MESSAGES.map((m) => analyse(m.text));
    for (const r of cats) expect(r.flagged).toBe(true);
    expect(new Set(cats.map((r) => r.category)).size).toBe(DEMO_MESSAGES.length);
  });

  it("stores exactly what the detector says, marked as examples", () => {
    const alerts = demoAlerts();
    expect(alerts).toHaveLength(DEMO_MESSAGES.length);
    alerts.forEach((a, i) => {
      const r = analyse(DEMO_MESSAGES[i].text);
      expect(a.excerpt).toBe(excerpt(DEMO_MESSAGES[i].text));
      expect(a.category).toBe(r.category);
      expect(a.score).toBe(r.score);
      expect(a.priority).toBe(r.priority);
      expect(a.reasons).toEqual(r.reasons);
      expect(a.source).toBe(r.source);
      expect(a.is_demo).toBe(true);
      expect(Date.parse(a.created_at!)).toBeLessThanOrEqual(Date.now());
    });
  });
});
