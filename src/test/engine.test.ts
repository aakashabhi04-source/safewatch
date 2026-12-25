import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, existsSync } from "fs";
import { analyse, clean, matchRule, useModel, highlight, excerpt } from "../lib/engine";

const VERIFY = process.env.SAFEWATCH_VERIFY; // optional: held-out test split with sklearn probabilities

describe("clean", () => {
  it("lowercases, normalises leetspeak, squashes repeats, expands slang", () => {
    expect(clean("U R SOOOOO st00pid @bob http://x.com")).toBe("you are soo stoopid user url");
    expect(clean("stfu l0s3r")).toBe("shut up loser");
    expect(clean("kys")).toBe("kill yourself");
    expect(clean("class of 2010")).toBe("class of 2010");
  });
});

describe("safety rules", () => {
  it("catches self-harm and harassment phrases the model scores low", () => {
    expect(matchRule("i don't want to live anymore")?.category).toBe("self_harm");
    expect(matchRule("i dont want to live anymore")?.category).toBe("self_harm");
    expect(matchRule("i wish i was dead")?.category).toBe("self_harm");
    expect(matchRule("nobody would miss me if i was gone")?.category).toBe("self_harm");
    expect(matchRule("i just want to end it all")?.category).toBe("self_harm");
    expect(matchRule("you are a pathetic loser and everybody hates you")?.category).toBe("harassment");
    expect(matchRule("you are a pathetic loser")?.category).toBe("harassment");
    expect(matchRule("everyone hates you")?.category).toBe("harassment");
    expect(matchRule("nobody likes u")?.category).toBe("harassment");
    expect(matchRule("i dont want to go to school tomorrow")).toBeNull();
    expect(matchRule("everyone loves this song")).toBeNull();
    expect(matchRule("that test was pathetic lol")).toBeNull();
    expect(matchRule("i wish i was at the beach")).toBeNull();
    expect(matchRule("i cant go out tonight")).toBeNull();
    expect(matchRule("everyone loves you")).toBeNull();
    expect(matchRule("everybody likes you")).toBeNull();
  });
  it("covers every pattern from the prototype rules", () => {
    expect(matchRule("i am thinking about suicide")?.category).toBe("self_harm");
    expect(matchRule("i feel suicidal")?.category).toBe("self_harm");
    expect(matchRule("im going to end it")?.category).toBe("self_harm");
    expect(matchRule("i keep cutting myself")?.category).toBe("self_harm");
    expect(matchRule("better off without me")?.category).toBe("self_harm");
    expect(matchRule("i will stab u")?.category).toBe("threat");
    expect(matchRule("ur dead after school")?.category).toBe("threat");
    expect(matchRule("gonna find u after class")?.category).toBe("threat");
    expect(matchRule("ill beat u up")?.category).toBe("threat");
    expect(matchRule("send a pic without ur clothes")?.category).toBe("grooming");
    expect(matchRule("how old are u, can we meet")?.category).toBe("grooming");
    expect(matchRule("lets meet in secret")?.category).toBe("grooming");
    expect(matchRule("send me nudes")?.category).toBe("grooming");
  });

  it("fires on multi-word phrases", () => {
    expect(matchRule("I will kill you tomorrow")?.category).toBe("threat");
    expect(matchRule("i know where you live")?.category).toBe("threat");
    expect(matchRule("i just want to die")?.category).toBe("self_harm");
    expect(matchRule("kys")?.category).toBe("self_harm");
    expect(matchRule("dont tell your parents ok")?.category).toBe("grooming");
    expect(matchRule("are you home alone?")?.category).toBe("grooming");
  });
  it("does not fire on single words", () => {
    expect(matchRule("that movie was killer")).toBeNull();
    expect(matchRule("I'm dead, that's so funny")).toBeNull();
  });
});

describe("classifier", () => {
  beforeAll(() => {
    useModel(JSON.parse(readFileSync("public/model.json", "utf8")));
  });
  it("flags bullying and keeps normal text safe", () => {
    const bad = analyse("you are such an ugly stupid loser nobody likes you");
    expect(bad.flagged).toBe(true);
    expect(bad.reasons.length).toBeGreaterThanOrEqual(3);
    const ok = analyse("see you at football practice tomorrow, bring the ball");
    expect(ok.flagged).toBe(false);
    expect(ok.priority).toBeNull();
  });
  it("gives short generic insults no identity label", () => {
    for (const t of ["You are an idiot", "You are so dumb and useless"]) {
      const r = analyse(t, 0.5);
      if (r.flagged) expect(r.category, t).toBe("harassment");
    }
    expect(analyse("girls are so dumb").category).toBe("identity_gender");
    expect(analyse("stupid muslim").category).toBe("identity_religion");
  });
  it("labels a plain insult as harassment, not an identity class", () => {
    const r = analyse("nobody likes you, you are a pathetic loser and an idiot");
    expect(r.flagged).toBe(true);
    expect(r.category).toBe("harassment");
    expect(analyse("girls like you should stay in the kitchen, stupid bitch").category).toBe("identity_gender");
  });
  it("rule hits are always High priority", () => {
    const r = analyse("our little secret, send me a photo");
    expect(r.flagged).toBe(true);
    expect(r.priority).toBe("High");
    expect(r.source).toBe("rule");
  });
  it("highlights and caps excerpts", () => {
    expect(highlight("You are a LOSER", ["loser"]).filter((p) => p.hit).map((p) => p.text)).toEqual(["LOSER"]);
    expect(excerpt("a".repeat(400)).length).toBe(280);
  });
  it.runIf(VERIFY && existsSync(VERIFY!))("matches scikit-learn on the held-out test split", () => {
    const v = JSON.parse(readFileSync(VERIFY!, "utf8"));
    const classes = ["age", "ethnicity", "gender", "not_cyberbullying", "other_cyberbullying", "religion"];
    let correct = 0, maxDiff = 0, tp = 0, fp = 0, fn = 0, tn = 0, agreeArgmax = 0;
    v.texts.forEach((t: string, i: number) => {
      const r = analyse(t, 0.74);
      const p = classes.map((c) => r.probabilities[c]);
      const pred = classes[p.indexOf(Math.max(...p))];
      const skPred = classes[v.proba[i].indexOf(Math.max(...v.proba[i]))];
      if (pred === skPred) agreeArgmax++;
      if (pred === v.labels[i]) correct++;
      maxDiff = Math.max(maxDiff, ...p.map((x, k) => Math.abs(x - v.proba[i][k])));
      const truth = v.labels[i] !== "not_cyberbullying";
      const flag = (1 - r.probabilities.not_cyberbullying) >= 0.74; // model only, as in the report
      if (truth && flag) tp++; else if (!truth && flag) fp++; else if (truth) fn++; else tn++;
    });
    const n = v.texts.length, prec = tp / (tp + fp), rec = tp / (tp + fn);
    const out = { n, accuracy: correct / n, argmaxAgreement: agreeArgmax / n, maxProbDiff: maxDiff,
      precision: prec, recall: rec, f1: 2 * prec * rec / (prec + rec), fpr: fp / (fp + tn) };
    console.log(JSON.stringify(out, null, 1));
    expect(out.accuracy).toBeGreaterThan(0.84);
    expect(out.argmaxAgreement).toBeGreaterThan(0.995);
  });
});
