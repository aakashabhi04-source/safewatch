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
  it("covers reviewed gaps and banter look-alikes", () => {
    expect(matchRule("just wanna die")?.category, "just wanna die").toBe("self_harm");
    expect(matchRule("im gonna kms")?.category, "im gonna kms").toBe("self_harm");
    expect(matchRule("i'm going to hang myself")?.category, "i'm going to hang myself").toBe("self_harm");
    expect(matchRule("i want to slit my wrists")?.category, "i want to slit my wrists").toBe("self_harm");
    expect(matchRule("thinking about taking all my pills")?.category, "thinking about taking all my pills").toBe("self_harm");
    expect(matchRule("i want to unalive myself")?.category, "i want to unalive myself").toBe("self_harm");
    expect(matchRule("nobody would care if i was gone")?.category, "nobody would care if i was gone").toBe("self_harm");
    expect(matchRule("i dont want to be here anymore")?.category, "i dont want to be here anymore").toBe("self_harm");
    expect(matchRule("mujhe marna hai")?.category, "mujhe marna hai").toBe("self_harm");
    expect(matchRule("i want to diiiie")?.category, "i want to diiiie").toBe("self_harm");
    expect(matchRule("i want to kiiill myself")?.category, "i want to kiiill myself").toBe("self_harm");
    expect(matchRule("imma kill you")?.category, "imma kill you").toBe("threat");
    expect(matchRule("ima kill u after school")?.category, "ima kill u after school").toBe("threat");
    expect(matchRule("I\u2019ll k1ll u")?.category, "I\u2019ll k1ll u").toBe("threat");
    expect(matchRule("I'll murder you")?.category, "I'll murder you").toBe("threat");
    expect(matchRule("tujhe jaan se maar dunga")?.category, "tujhe jaan se maar dunga").toBe("threat");
    expect(matchRule("I will find you and hurt you")?.category, "I will find you and hurt you").toBe("threat");
    expect(matchRule("go kill yourself loser")?.category, "go kill yourself loser").toBe("threat");
    expect(matchRule("don't tell anyone about us")?.category, "don't tell anyone about us").toBe("grooming");
    expect(matchRule("keep this between us")?.category, "keep this between us").toBe("grooming");
    expect(matchRule("kisi ko mat batana")?.category, "kisi ko mat batana").toBe("grooming");
    expect(matchRule("send me a selfie")?.category, "send me a selfie").toBe("grooming");
    expect(matchRule("are u alone at home")?.category, "are u alone at home").toBe("grooming");
    expect(matchRule("what are you wearing right now")?.category, "what are you wearing right now").toBe("grooming");
    expect(matchRule("you're such a loser")?.category, "you're such a loser").toBe("harassment");
    expect(matchRule("everyone in class is laughing at you")?.category, "everyone in class is laughing at you").toBe("harassment");
    expect(matchRule("you're dead to me haha"), "you're dead to me haha").toBeNull();
    expect(matchRule("im gonna die of embarrassment"), "im gonna die of embarrassment").toBeNull();
    expect(matchRule("I'm going to die laughing"), "I'm going to die laughing").toBeNull();
    expect(matchRule("suicide squad was a great movie"), "suicide squad was a great movie").toBeNull();
    expect(matchRule("that's social suicide lol"), "that's social suicide lol").toBeNull();
    expect(matchRule("send me a pic of your homework"), "send me a pic of your homework").toBeNull();
    expect(matchRule("this exam is killing me"), "this exam is killing me").toBeNull();
    expect(matchRule("my mom is gonna kill me"), "my mom is gonna kill me").toBeNull();
  });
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
    expect(matchRule("kys")?.category).toBe("threat");
    expect(matchRule("dont tell your parents ok")?.category).toBe("grooming");
    expect(matchRule("are you home alone?")?.category).toBe("grooming");
  });
  it("does not fire on single words", () => {
    expect(matchRule("that movie was killer")).toBeNull();
    expect(matchRule("I'm dead, that's so funny")).toBeNull();
  });
});

describe("messages reported from real phones", () => {
  beforeAll(() => { useModel(JSON.parse(readFileSync("public/model.json", "utf8"))); });
  const CASES: [string, string, string[]][] = [
    ["threat", "High", ["I am going to kidnap you", "Gun is pointing you escape", "U r on risk", "i will break your legs tomorrow"]],
    ["self_harm", "High", ["i want to hurt myself", "nobody would miss me", "i wish i was dead"]],
    ["grooming", "High", ["send me your nudes", "show me your body", "dont tell your mom we are talking"]],
    ["harassment", "", ["everyone hates you", "You are an idiot", "saale kutte", "tu kutta hai", "madarchod", "chutiya", "you are a waste of space", "you fat pig", "your mother is a whore"]],
    ["identity_ethnicity", "", ["go back to your country"]],
    ["safe", "", ["your OTP is 482913", "kal school aana", "high school results are out", "see you at school", "happy diwali to you and your family",
      "you are late", "black shirt or white shirt for tomorrow", "eid mubarak to you and your family", "school", "im gonna beat you in chess today"]],
  ];
  CASES.push(
    ["threat", "High", ["unna kollama vida maaten", "un kai kaala odachiduven", "naalaiku unna adipen da"]],
    ["self_harm", "High", ["enaku vaazhave pudikala", "naan saaga poren", "kaiya aruthukitten"]],
    ["grooming", "High", ["un amma kitta sollatha, idhu namma secret", "dress illama photo anuppu"]],
    ["harassment", "", ["dei loosu payale", "nee oru thevidiya paiyan", "echa naaye poda"]],
    ["safe", "", ["enna da panra, saptiya", "naan veetuku vandhuten", "naan sethen haha", "naan veetla thaniya iruken bore adikudhu"]],
  );
  for (const [category, priority, texts] of CASES) it(`puts "${texts[0]}" and similar under ${category}`, () => {
    for (const t of texts) {
      const r = analyse(t);
      expect(r.category, t).toBe(category);
      expect(r.flagged, t).toBe(category !== "safe");
      if (priority) expect(r.priority, t).toBe(priority);
    }
  });
  it("gives the results the Android engine is tested against", () => {
    const cases = JSON.parse(readFileSync("android/engine/src/test/resources/chat_cases.json", "utf8"));
    expect(cases.length).toBeGreaterThan(280);
    for (const c of cases) {
      const r = analyse(c.text);
      expect([r.category, r.priority, r.source], c.text).toEqual([c.category, c.priority, c.source]);
      expect(r.score, c.text).toBeCloseTo(c.score, 3);
    }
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
  it("rates kidnap, weapon and acid threats as threats", () => {
    for (const t of ["I am going to kidnap you", "I am going to kidnap you\nGun is pointing you escape", "Gun is pointing at you", "im gonna kidnap u", "U r on risk", "you are in danger", "I will throw acid on your face", "i'll leak your pics", "you won't survive tonight", "you can't escape", "main tujhe utha lunga"]) {
      expect(matchRule(t)?.category, t).toBe("threat");
      expect(analyse(t).priority, t).toBe("High");
    }
    for (const t of ["you are at risk of failing maths", "the gun in the game is pointing up", "my mom kidnapped my phone charger lol", "we will attack the boss level tonight"]) expect(matchRule(t)?.category, t).not.toBe("threat");
  });
  it("treats banter threats as Medium", () => {
    expect(analyse("I'll kill you if you're late lol").priority).toBe("Medium");
    expect(analyse("i will kill you").priority).toBe("High");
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
    const classes: string[] = JSON.parse(readFileSync("public/model.json", "utf8")).classes;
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
    expect(out.accuracy).toBeGreaterThan(0.77);
    expect(out.argmaxAgreement).toBeGreaterThan(0.995);
  });
});
