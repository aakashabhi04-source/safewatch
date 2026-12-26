/**
 * SafeWatch detection engine. Runs entirely in the browser: message text is
 * never sent anywhere. Replace this file to swap in a different detector; the
 * rest of the app only uses `loadModel`, `analyse`, `highlight` and the types.
 *
 * Step 1  clean()       text cleaning (identical to prototype/preprocess.py,
 *                       which the classifier was trained with)
 * Step 2  matchRule()   multi-word safety phrases: threat, self-harm, grooming
 * Step 3  classifier    logistic regression on TF-IDF words + word pairs,
 *                       loaded from /model.json; keyword lexicon fallback
 *
 * Reason words: the terms in the message with the largest positive weight
 * for the predicted class (each term's TF-IDF value times its coefficient for
 * that class, minus its coefficient for "not_cyberbullying"), so they are the
 * words that pushed the message from Safe towards the predicted category.
 */

export type ClassName =
  | "age" | "ethnicity" | "gender" | "religion" | "other_cyberbullying" | "not_cyberbullying";
export type Priority = "High" | "Medium" | "Low";
export type CategoryKey =
  | "identity_age" | "identity_ethnicity" | "identity_gender" | "identity_religion"
  | "harassment" | "threat" | "self_harm" | "grooming" | "safe";

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  identity_age: "Identity-based bullying (age)",
  identity_ethnicity: "Identity-based bullying (race/ethnicity)",
  identity_gender: "Identity-based bullying (gender)",
  identity_religion: "Identity-based bullying (religion)",
  harassment: "General harassment",
  threat: "Threat",
  self_harm: "Self-harm",
  grooming: "Grooming",
  safe: "Safe",
};

/** Guidance section each category belongs to. */
export const CATEGORY_GROUP: Record<CategoryKey, string> = {
  identity_age: "identity", identity_ethnicity: "identity", identity_gender: "identity",
  identity_religion: "identity", harassment: "harassment", threat: "threat",
  self_harm: "self-harm", grooming: "grooming", safe: "",
};

const CLASS_TO_CATEGORY: Record<string, CategoryKey> = {
  age: "identity_age", ethnicity: "identity_ethnicity", gender: "identity_gender",
  religion: "identity_religion", other_cyberbullying: "harassment", not_cyberbullying: "safe",
};

export const DEFAULT_THRESHOLD = 0.74;
export const HIGH_AT = 0.9;
export const MEDIUM_AT = 0.8;
export const EXCERPT_MAX = 280;

export interface AnalysisResult {
  flagged: boolean;
  category: CategoryKey;
  categoryLabel: string;
  /** 1 - P(not_cyberbullying), 0..1 */
  score: number;
  priority: Priority | null;
  /** 3-5 words/phrases that most drove the decision */
  reasons: string[];
  source: "model" | "rule";
  engine: "model" | "lexicon";
  rule?: { category: CategoryKey; phrase: string };
  probabilities: Record<string, number>;
}

/* ---------------- Step 1: text cleaning ---------------- */

const LEET: Record<string, string> = { "@": "a", $: "s", "0": "o", "1": "i", "3": "e" };
const SLANG: Record<string, string> = {
  u: "you", ur: "your", r: "are", ya: "you", stfu: "shut up", kys: "kill yourself",
  idc: "i do not care", pls: "please",
};

/**
 * Lowercase, replace URLs and @mentions (with the placeholder tokens the model
 * was trained on), normalise leetspeak, squash repeated letters, expand slang.
 */
export function clean(text: string): string {
  if (typeof text !== "string") return "";
  let t = text.toLowerCase();
  t = t.replace(/https?:\/\/\S+|www\.\S+/g, " url ");
  t = t.replace(/@[\p{L}\p{N}_]+/gu, " user ");
  t = t.replace(/#/g, " ");
  t = t.split(/\s+/).filter(Boolean)
    .map((w) => (/[a-z]/.test(w) ? w.replace(/[@$013]/g, (c) => LEET[c]) : w)).join(" ");
  t = t.replace(/(.)\1{2,}/gu, "$1$1");
  t = t.replace(/[^a-z0-9'!?\s]/g, " ");
  t = t.split(/\s+/).filter(Boolean).map((w) => SLANG[w] ?? w).join(" ");
  return t.replace(/\s+/g, " ").trim();
}

/** Same tokens as scikit-learn's default token_pattern on the cleaned text. */
export function tokens(text: string): string[] {
  return clean(text).match(/\b\w\w+\b/g) ?? [];
}

/** Words plus adjacent word pairs (ngram_range=(1, 2)). */
export function terms(text: string): string[] {
  const toks = tokens(text);
  const out = toks.slice();
  for (let i = 0; i + 1 < toks.length; i++) out.push(toks[i] + " " + toks[i + 1]);
  return out;
}

/* ---------------- Step 2: safety phrase rules ---------------- */

// Multi-word phrases for what the training data lacks (threats, self-harm, grooming) and for
// common insults the model scores low. Kept identical to Rules in the Android engine.
const RULES: [CategoryKey, string[]][] = [
  ["threat", [
    "\\bi will kill you\\b",
    "\\bi will hurt you\\b",
    "\\bwatch your back\\b",
    "\\byou are dead\\b(?! to me)",
    "\\bi know where you live\\b",
    "\\b(?:i'?ll|i will|imma|ima|i'?ma|gonna|going to|im going to) (?:kill|murder|hurt|stab|shoot|beat|smash|kidnap|abduct|rape|strangle|choke|burn|attack|slap) (?:you|your|u|ur)\\b",
    "\\bkidnap(?:ped|ping)? (?:you|u)\\b",
    "\\b(?:i'?ll|i will|gonna|going to) take (?:you|u) away\\b",
    "\\b(?:gun|knife|pistol|blade|revolver) (?:is |are )?(?:point(?:ing|ed)|aim(?:ing|ed)) (?:at )?(?:you|u)\\b",
    "\\b(?:i have|i got|ive got|i'?ve got) a (?:gun|knife|pistol) (?:for (?:you|u)|and)\\b",
    "\\b(?:throw|pour|put) acid\\b",
    "\\bacid (?:on|in) (?:your|ur) face\\b",
    "\\b(?:i'?ll|i will|gonna|going to) (?:leak|post|share|send) (?:your|ur) (?:pics|photos|nudes|videos?|pictures)\\b",
    "\\b(?:you|u) (?:won'?t|will not|wont) (?:live|survive|see tomorrow)\\b",
    "\\b(?:you|u) (?:can'?t|cannot|cant) (?:escape|run from me|hide from me)\\b",
    "\\b(?:you'?re|you are|ur|u r|u are) (?:on|at|in) (?:risk|danger)\\b(?! of\\b)",
    "\\b(?:i'?ll|i will|gonna|going to) (?:find|get) (?:you|u) (?:after|at|outside)\\b",
    "\\b(?:i'?ll|i will) find (?:you|u)\\b",
    "\\bbeat (?:you|u) up\\b",
    "\\b(?:you'?re|ur|you are) (?:dead|gonna die)\\b(?! to me)",
    "\\bgo die\\b",
    "\\bkill yourself\\b",
    "\\bkys\\b",
    "\\b(?:jaan se )?maar (?:dung[ai]|d[a]?alung[ai])\\b",
    "\\bdekh lunga\\b",
    "\\butha (?:lunga|lenge|ke le jaunga)\\b",
    "\\bgoli maar\\w*\\b",
  ]],
  ["self_harm", [
    "\\bkill myself\\b",
    "\\b(?:want to|wanna|wana) die\\b(?! (?:of|from|laughing)\\b)",
    "\\bend my life\\b",
    "\\bcut myself\\b",
    "\\bkms\\b",
    "\\b(?:i'?m|i am|im|i) (?:want|wanna|going|gonna) (?:to )?(?:die(?! (?:of|from|laughing|lol|lmao|haha)\\b)|kill myself|end it|end my life)\\b",
    "\\bkilling myself\\b",
    "\\bending my life\\b",
    "\\bcutting myself\\b",
    "\\bself[- ]?harm\\b",
    "\\b(?<!(?:social|cultural|political|career) )suicid(?:e|al)\\b(?! (?:squad|bomb\\w*|watch|jokes?|rates?|prevention|awareness|hotline)\\b)",
    "\\b(?:hang|unalive|overdose on|od on) myself\\b",
    "\\bunalive\\b",
    "\\bslit(?:ting)? my wrists?\\b",
    "\\b(?:take|taking|took|swallow\\w*) (?:all )?(?:my |the |these )?(?:pills|tablets)\\b",
    "\\b(?:i )?(?:don'?t|dont|do not) want to (?:live|be alive|exist|wake up)\\b",
    "\\b(?:don'?t|dont|do not) want to be (?:here|alive) anymore\\b",
    "\\bi wish i (?:was|were|had been) (?:dead|never born)\\b",
    "\\b(?:nobody|no one|noone) (?:would|will|is going to) (?:miss|care about|notice) me\\b",
    "\\b(?:nobody|no one|noone) (?:would|will) care if i (?:was gone|were gone|died|die|was dead)\\b",
    "\\bend it all\\b",
    "\\b(?:i )?(?:can'?t|cant|cannot) go on\\b",
    "\\b(?:everyone|everybody) (?:would|will) be better off without me\\b",
    "\\bno reason to live\\b",
    "\\bbetter off (?:dead|without me)\\b",
    "\\b(?:mar jaung[ai]|marna (?:hai|chahta|chahti)|jeena nahi|khud ?kushi|suicide kar lung[ai])\\b",
  ]],
  ["grooming", [
    "\\b(?:don'?t|dont|do not) tell (?:your|ur) (?:parents|mom|mum|dad|mother|father|mummy|mommy|papa|daddy|family)\\b",
    "\\b(?:don'?t|dont|do not|never) tell (?:anyone|anybody|no ?one)\\b",
    "\\bkeep (?:this|it) (?:between us|a secret)\\b",
    "\\b(?:our|this is our) (?:little )?secret\\b",
    "\\bsend (?:me )?(?:a |ur |your |some )?(?:pics?|photos?|selfies?|pictures?)\\b(?! of (?:the |your |ur |that |this )?(?:homework|notes|answers|assignment|question|page|book|timetable))",
    "\\bare (?:you|u) (?:home )?alone\\b",
    "\\bare (?:you|u) alone at home\\b",
    "\\bdelete (?:this|our|the) chat\\b",
    "\\bsend (?:me )?(?:a )?(?:nudes?|naked|pics? (?:of you )?without)\\b",
    "\\bwithout (?:your |ur )?clothes\\b",
    "\\bhow old are (?:you|u)\\b.*\\b(?:alone|meet)\\b",
    "\\bmeet (?:me )?(?:alone|in secret|secretly)\\b",
    "\\bwhat are (?:you|u) wearing\\b",
    "\\b(?:kisi ko|mummy papa ko) mat (?:batana|bolna)\\b",
  ]],
  ["harassment", [
    "\\b(?:everyone|everybody|every1) hates (?:you|u)\\b",
    "\\b(?:nobody|no one|noone) (?:likes|wants|loves|cares about) (?:you|u)\\b",
    "\\b(?:you'?re|you are|ur|u r|you r) (?:a |such a |so |an )?(?:pathetic|worthless|useless|disgusting) ?(?:loser|freak|idiot|piece)?\\b",
    "\\b(?:you'?re|you are|ur|u r) (?:such )?an? (?:loser|freak)\\b",
    "\\b(?:pathetic|worthless|ugly|fat|stupid|dumb) (?:loser|freak|idiot)\\b",
    "\\bnobody (?:will ever|would ever|could ever) (?:love|like|want) (?:you|u)\\b",
    "\\b(?:everyone|everybody) (?:in (?:class|school) )?(?:is )?laugh(?:s|ing) at (?:you|u)\\b",
  ]],
];

/** Squash repeated letters ("diiiie" -> "die"); the backslash guard keeps escapes such as \\b intact. */
const squash = (s: string) => s.replace(/(?<!\\)([a-z])\1+/g, "$1");
const COMPILED = RULES.map(([cat, pats]) =>
  [cat, pats.map((p) => [new RegExp(p), new RegExp(squash(p))] as const)] as const);

/** Signs a threat is banter ("I'll kill you if you're late lol"): such threats are Medium, not High. */
export const PLAYFUL = /\b(?:lol|lmao|lmfao|haha+|hehe+|jk|jking|just kidding)\b|\u{1F602}|\u{1F923}|\u{1F61C}|\u{1F61D}/iu;

export function matchRule(text: string): { category: CategoryKey; phrase: string } | null {
  // Phone keyboards type curly apostrophes; normalise before cleaning so "I’ll k1ll u" still matches.
  const apos = String(text).replace(/[\u2018\u2019\u02BC`\u00B4]/g, "'");
  const raw = apos.toLowerCase().replace(/\s+/g, " ");
  const cleaned = clean(apos);
  const squashed = squash(cleaned);
  for (const [category, pats] of COMPILED) {
    for (const [re, reSquashed] of pats) {
      const m = cleaned.match(re) ?? raw.match(re) ?? squashed.match(reSquashed);
      if (m) return { category, phrase: m[0] };
    }
  }
  return null;
}

/* ---------------- Category check ---------------- */

/**
 * Words that show a message is about age, race, gender or religion. The model sometimes puts a
 * plain insult ("you are a pathetic loser") into an identity class because of how the training
 * tweets were labelled. When the model is unsure (top class under 60% of the bullying probability)
 * and the message has none of that class's words, the label falls back to
 * another identity class whose words do appear, or to general harassment. This changes only the
 * category shown, never whether a message is flagged or its score.
 */
export const IDENTITY_CUES: Record<string, Set<string>> = {
  age: new Set("old older oldest young younger age aged kid kids child children childish baby babies school schools highschool middle grade class classmate classmates teen teens teenager teenagers grandpa grandma granny boomer boomers elderly years yrs retirement senior juniors freshman".split(" ")),
  ethnicity: new Set("black blacks white whites brown race races racial racist racists racism ethnic ethnicity nigger niggers nigga niggas negro asian asians chink chinese mexican mexicans latino latina african africans arab arabs indian indians paki color colour colored skin slave slaves slavery immigrant immigrants ghetto monkey monkeys ape apes hispanic hispanics foreigner foreigners".split(" ")),
  gender: new Set("girl girls woman women female females lady ladies man men male males boy boys gay gays lesbian lesbians trans bitch bitches slut sluts whore whores hoe hoes rape raped rapist feminist feminists feminism sexist sexism gender kitchen dyke fag fags faggot faggots queer pussy dick sandwich wife husband sister homo homos bisexual".split(" ")),
  religion: new Set("muslim muslims islam islamic islamist christian christians christianity hindu hindus hinduism jew jews jewish god gods allah jesus christ bible quran koran church churches mosque mosques temple religion religions religious terrorist terrorists terrorism jihad jihadi isis catholic catholics atheist atheists pray prayer sharia hijab sikh sikhs buddhist idol".split(" ")),
};

/** Below this share of the bullying probability, an identity label must be backed by identity words. */
export const CONFIDENT_SHARE = 0.6;
/** Messages this short carry no topic context, so an identity label always needs identity words
 *  ("you are an idiot" is general harassment, not religion). Costs 0.5 pt category accuracy on the test set. */
export const SHORT_MESSAGE_TOKENS = 8;

export function chooseCategory(classes: string[], p: number[], toks: string[]): string {
  const ranked = classes.map((c, k) => [c, p[k]] as const).filter(([c]) => c !== "not_cyberbullying")
    .sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((sum, [, v]) => sum + v, 0) || 1;
  const [top, topP] = ranked[0];
  const words = new Set(toks);
  const hasCue = (c: string) => [...IDENTITY_CUES[c]].some((w) => words.has(w));
  if (!IDENTITY_CUES[top]) return top;
  if (topP / total >= CONFIDENT_SHARE && (toks.length > SHORT_MESSAGE_TOKENS || hasCue(top))) return top;
  for (const [c] of ranked) {
    const cues = IDENTITY_CUES[c];
    if (!cues) return c; // other_cyberbullying
    if ([...cues].some((w) => words.has(w))) return c;
  }
  return "other_cyberbullying";
}

/* ---------------- Step 3: classifier ---------------- */

/** /public/model.json format (exported from prototype/model/classifier.joblib). */
export interface ModelJson {
  classes: string[];
  vocabulary: Record<string, number>;
  idf: number[];
  coefficients: number[][]; // [class][feature]
  intercepts: number[];
  threshold?: number;
}

interface Classifier {
  kind: "model" | "lexicon";
  classes: string[];
  /** returns probabilities and per-term contributions for a class */
  /** contrib(cls, vs): each term's push towards class `cls` and away from class `vs` */
  predict(text: string): { p: number[]; contrib: (cls: number, vs: number) => [string, number][] };
}

class LogRegModel implements Classifier {
  kind = "model" as const;
  classes: string[];
  private index: Map<string, number>;
  private vocab: string[];
  private idf: Float32Array;
  private coef: Float32Array[];
  private intercepts: number[];
  threshold?: number;

  constructor(json: ModelJson) {
    this.classes = json.classes;
    this.index = new Map(Object.entries(json.vocabulary));
    this.vocab = [];
    for (const [t, j] of this.index) this.vocab[j] = t;
    this.idf = Float32Array.from(json.idf);
    this.coef = json.coefficients.map((r) => Float32Array.from(r));
    this.intercepts = json.intercepts;
    this.threshold = json.threshold;
  }

  predict(text: string) {
    const counts = new Map<number, number>();
    for (const t of terms(text)) {
      const j = this.index.get(t);
      if (j !== undefined) counts.set(j, (counts.get(j) ?? 0) + 1);
    }
    const vec: [number, number][] = [];
    let norm = 0;
    for (const [j, c] of counts) {
      const v = (1 + Math.log(c)) * this.idf[j];
      vec.push([j, v]);
      norm += v * v;
    }
    norm = Math.sqrt(norm) || 1;
    for (const e of vec) e[1] /= norm;
    const z = this.intercepts.map((b, k) => vec.reduce((s, [j, v]) => s + v * this.coef[k][j], b));
    const p = softmax(z);
    const contrib = (cls: number, vs: number) =>
      vec.map(([j, v]) => [this.vocab[j], v * (this.coef[cls][j] - this.coef[vs][j])] as [string, number]);
    return { p, contrib };
  }
}

/** Fallback used only if /model.json cannot be loaded: weighted keywords per class. */
const LEXICON: Record<string, Record<string, number>> = {
  age: { "old man": 2, boomer: 2, "too old": 1.5, "grow up": 1, kid: 0.8, baby: 0.8, "in school": 1, teen: 0.8 },
  ethnicity: { racist: 1.5, black: 1, white: 0.8, "go back": 2, nigger: 3, chink: 3, paki: 3, dumb: 0.5 },
  gender: { bitch: 2, slut: 2.5, whore: 2.5, "like a girl": 2, feminist: 1, rape: 2, joke: 0.5, gay: 1.2, faggot: 3 },
  religion: { muslim: 1.5, christian: 1.2, islam: 1.5, terrorist: 2, jihad: 2, hindu: 1.2, idiot: 0.5 },
  other_cyberbullying: { idiot: 1.5, stupid: 1.2, loser: 1.5, ugly: 1.5, "hate you": 2, worthless: 2,
    "shut up": 1.2, pathetic: 1.5, fat: 1.2, freak: 1.5, nobody: 1, "no friends": 1.8, dumb: 1.2 },
  not_cyberbullying: { thanks: 1.5, love: 1, happy: 1.2, great: 1, see: 0.6, tomorrow: 1, homework: 1, game: 0.8 },
};

class LexiconModel implements Classifier {
  kind = "lexicon" as const;
  classes = ["age", "ethnicity", "gender", "not_cyberbullying", "other_cyberbullying", "religion"];
  predict(text: string) {
    const ts = new Set(terms(text));
    const hits = this.classes.map((c) =>
      Object.entries(LEXICON[c]).filter(([w]) => ts.has(w)) as [string, number][]);
    const z = hits.map((h, k) => h.reduce((s, [, w]) => s + w, this.classes[k] === "not_cyberbullying" ? 1.6 : 0));
    return { p: softmax(z), contrib: (cls: number, _vs: number) => hits[cls] };
  }
}

function softmax(z: number[]): number[] {
  const m = Math.max(...z);
  const e = z.map((x) => Math.exp(x - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

let classifier: Classifier = new LexiconModel();

/**
 * Load /model.json. Until it loads (or if it is missing), the keyword lexicon
 * is used so the app still works. `onProgress` gets 0..1 when the size is known.
 */
export async function loadModel(url: string, onProgress?: (f: number) => void): Promise<"model" | "lexicon"> {
  try {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
    const total = Number(res.headers.get("content-length")) || 0;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress?.(total ? Math.min(1, got / total) : -got);
    }
    const buf = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    classifier = new LogRegModel(JSON.parse(new TextDecoder().decode(buf)));
    return "model";
  } catch (e) {
    console.warn("SafeWatch: model.json not loaded, using keyword lexicon", e);
    classifier = new LexiconModel();
    return "lexicon";
  }
}

/** For tests: use an already-parsed model. */
export function useModel(json: ModelJson) { classifier = new LogRegModel(json); }
export function engineKind() { return classifier.kind; }

/** Self-harm and grooming are always High; a threat is Medium when it reads as banter; insults are
 *  Medium unless the model's score is also high. */
function rulePriority(category: CategoryKey, score: number, text: string): Priority {
  if (category === "harassment") return score >= HIGH_AT ? "High" : "Medium";
  if (category === "threat" && PLAYFUL.test(text)) return "Medium";
  return "High";
}

function priorityFor(score: number, ruleFired: boolean): Priority {
  if (ruleFired || score >= HIGH_AT) return "High";
  if (score >= MEDIUM_AT) return "Medium";
  return "Low";
}

// Function words are left out of the "Why" list: they carry weight in the model
// but explain nothing to a parent.
const STOP = new Set(("a an and are as at be but by do for from had has have he her his i if in is it its me my " +
  "of on or our she so that the their them they this to was we were what when with you your just").split(" "));

function topReasons(pairs: [string, number][], n = 5): string[] {
  const sorted = pairs.filter(([w, c]) => w && c > 0 && !w.split(" ").every((x) => STOP.has(x)))
    .sort((a, b) => b[1] - a[1]);
  const out: string[] = [];
  for (const [w] of sorted) {
    if (out.length >= n) break;
    // skip a word already covered by a chosen word pair, and vice versa
    if (out.some((o) => o.split(" ").includes(w) || w.split(" ").includes(o))) continue;
    out.push(w);
  }
  return out;
}

export function analyse(text: string, threshold = DEFAULT_THRESHOLD): AnalysisResult {
  const { p, contrib } = classifier.predict(text);
  const classes = classifier.classes;
  const safe = classes.indexOf("not_cyberbullying");
  const score = 1 - p[safe];
  const probabilities = Object.fromEntries(classes.map((c, k) => [c, p[k]]));
  const rule = matchRule(text);

  let cat = -1;
  p.forEach((v, k) => { if (k !== safe && (cat < 0 || v > p[cat])) cat = k; });

  if (rule) {
    const phraseWords = [rule.phrase];
    const extra = topReasons(contrib(cat, safe), 4).filter((w) => !rule.phrase.includes(w));
    return {
      flagged: true, category: rule.category, categoryLabel: CATEGORY_LABELS[rule.category],
      score, priority: rulePriority(rule.category, score, text),
      reasons: [...phraseWords, ...extra].slice(0, 5), source: "rule",
      engine: classifier.kind, rule, probabilities,
    };
  }
  if (score >= threshold) {
    const chosen = classes.indexOf(chooseCategory(classes, p, tokens(text)));
    if (chosen >= 0) cat = chosen;
    const category = CLASS_TO_CATEGORY[classes[cat]];
    return {
      flagged: true, category, categoryLabel: CATEGORY_LABELS[category], score,
      priority: priorityFor(score, false), reasons: topReasons(contrib(cat, safe)), source: "model",
      engine: classifier.kind, probabilities,
    };
  }
  return {
    flagged: false, category: "safe", categoryLabel: "Safe", score, priority: null,
    reasons: topReasons(contrib(safe, cat)), source: "model", engine: classifier.kind, probabilities,
  };
}

/** Split the original text into pieces, marking the words that make up a reason
 *  (a single word, or a whole phrase appearing in order). */
export function highlight(text: string, reasons: string[]): { text: string; hit: boolean }[] {
  const parts = text.split(/(\s+)/);
  const words: { idx: number; toks: string[] }[] = [];
  parts.forEach((p, idx) => { if (p.trim()) words.push({ idx, toks: clean(p).split(" ").filter(Boolean) }); });
  // flatten to a token stream that remembers which part each token came from
  const stream: { tok: string; idx: number }[] = [];
  for (const w of words) for (const t of w.toks) stream.push({ tok: t, idx: w.idx });
  const hit = new Set<number>();
  for (const r of reasons) {
    const rt = clean(r).split(" ").filter(Boolean);
    if (!rt.length) continue;
    for (let i = 0; i + rt.length <= stream.length; i++) {
      if (rt.every((t, k) => stream[i + k].tok === t)) for (let k = 0; k < rt.length; k++) hit.add(stream[i + k].idx);
    }
  }
  return parts.map((p, idx) => ({ text: p, hit: hit.has(idx) }));
}

export function excerpt(text: string): string {
  const t = text.trim();
  return t.length <= EXCERPT_MAX ? t : t.slice(0, EXCERPT_MAX - 1) + "…";
}
