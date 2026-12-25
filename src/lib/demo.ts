import type { NewAlert } from "./types";

/** Five demo alerts seeded into a brand-new account, each labelled "Demo". */
export function demoAlerts(): NewAlert[] {
  const ago = (days: number, hours = 0) => new Date(Date.now() - (days * 24 + hours) * 3600e3).toISOString();
  return [
    { created_at: ago(0, 2), excerpt: "nobody in class likes you, you're such a loser, just stop coming to school",
      category: "harassment", score: 0.93, priority: "High", reasons: ["loser", "nobody", "likes you"], source: "model", is_demo: true },
    { created_at: ago(1, 5), excerpt: "i know where you live. watch your back tomorrow",
      category: "threat", score: 0.62, priority: "High", reasons: ["i know where you live", "watch your back"], source: "rule", is_demo: true },
    { created_at: ago(2, 3), excerpt: "girls like you should stay in the kitchen and stop talking about football",
      category: "identity_gender", score: 0.86, priority: "Medium", reasons: ["girls", "kitchen", "like you"], source: "model", is_demo: true },
    { created_at: ago(4, 1), excerpt: "you're so pretty. this is our little secret ok, dont tell your parents we talk",
      category: "grooming", score: 0.41, priority: "High", reasons: ["our little secret", "dont tell your parents"], source: "rule", is_demo: true },
    { created_at: ago(5, 6), excerpt: "lol you're too old for this game grandpa, go back to your retirement home",
      category: "identity_age", score: 0.78, priority: "Low", reasons: ["old", "grandpa", "retirement"], source: "model", is_demo: true },
  ];
}
