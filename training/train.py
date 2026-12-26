"""Trains the 9-category detector and writes model.json for the apps.

Usage: python train.py <data.parquet> <out_model.json> <out_metrics.json> [--verify verify.json]

1. A first model finds Kaggle "other_cyberbullying" TRAINING tweets that read as harmless. Many of them
   are ordinary tweets, and they teach the detector to flag normal chat; those rows are left out.
   Validation and test rows are never cleaned.
2. Logistic regression on TF-IDF words + word pairs over 9 classes.
3. The alert threshold is chosen on VALIDATION data and then shifted to 0.74, so the setting parents
   already have saved keeps its meaning.
"""
import argparse, json, re
import numpy as np, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, f1_score

ap = argparse.ArgumentParser(); ap.add_argument("data"); ap.add_argument("model"); ap.add_argument("metrics"); ap.add_argument("--verify", help="also write the Kaggle test tweets with probabilities, for the app tests")
ap.add_argument("--alpha", type=float, default=.12); ap.add_argument("--phrase-weight", type=float, default=2.0)
ap.add_argument("--kaggle-noise", type=float, default=.6); ap.add_argument("--max-fpr", type=float, default=.03)
a = ap.parse_args()
SAFE, OTHER, THRESHOLD = "not_cyberbullying", "other_cyberbullying", 0.74
CHAT = ["samsum", "sms", "dailydialog", "pan12_chat", "suicidal_tweets", "tanglish_comments", "hinglish_tweets"]
df = pd.read_parquet(a.data)
tr, va, te = (df[df.split == s] for s in ("train", "val", "test"))

def vectorizer():
    # Digits are left out: amounts, phone numbers and one-time codes say nothing about bullying.
    return TfidfVectorizer(preprocessor=None, lowercase=False, ngram_range=(1, 2), min_df=3, sublinear_tf=True, dtype=np.float32)
def no_digits(texts):
    v = vectorizer().fit(texts); keep = [t for t in v.get_feature_names_out() if not re.search(r"\d", t)]
    return TfidfVectorizer(lowercase=False, ngram_range=(1, 2), vocabulary=keep, sublinear_tf=True, dtype=np.float32).fit(texts)
def fit(frame, C_alpha):
    v = no_digits(frame.clean); X = v.transform(frame.clean)
    share = frame.label.value_counts(); w = frame.label.map((len(frame) / (len(share) * share)) ** .5).values
    w = w * np.where(frame.source == "phrases", a.phrase_weight, 1)
    return v, LogisticRegression(max_iter=300, tol=1e-3, alpha=C_alpha).fit(X, frame.label.values, sample_weight=w)

noisy = (tr.source == "kaggle_tweets") & (tr.label == OTHER)
v0, m0 = fit(tr[~(tr.source.eq("kaggle_tweets") & tr.label.isin([OTHER, SAFE]))], 1.0)
p_bad = 1 - m0.predict_proba(v0.transform(tr[noisy].clean))[:, list(m0.classes_).index(SAFE)]
dropped = tr[noisy].index[p_bad < a.kaggle_noise]
print(f"left out {len(dropped)} of {noisy.sum()} noisy 'other' tweets")
vec, clf = fit(tr.drop(dropped), a.alpha)
classes = [str(c) for c in clf.classes_]; safe = classes.index(SAFE)
# Drop terms that barely move any class, then measure exactly the model that ships.
names = vec.get_feature_names_out(); use = np.flatnonzero(np.abs(clf.coef_ - clf.coef_.mean(0)).max(0) >= .05)
names, idf = names[use], vec.idf_[use].astype(float).round(3); clf.coef_ = clf.coef_[:, use].astype(float).round(3); clf.intercept_ = clf.intercept_.astype(float).round(4)
vec = TfidfVectorizer(lowercase=False, ngram_range=(1, 2), vocabulary=list(names), sublinear_tf=True); vec.idf_ = idf

def scores(frame, b=clf.intercept_):
    z = vec.transform(frame.clean) @ clf.coef_.T + b
    e = np.exp(z - z.max(1, keepdims=True)); return e / e.sum(1, keepdims=True)
# threshold: lowest one that keeps false alarms on everyday chat within --max-fpr
pv = 1 - scores(va)[:, safe]; chat = va.source.isin(CHAT) & (va.label == SAFE)
t = float(np.quantile(pv[chat], 1 - a.max_fpr))
# shift the safe intercept so that risk == t becomes risk == 0.74
delta = np.log(THRESHOLD / (1 - THRESHOLD)) - np.log(t / (1 - t))
b = clf.intercept_.copy(); b[safe] = round(b[safe] - delta, 4)
print("raw threshold", round(t, 3))

def report(frame):
    p = scores(frame, b); risk = 1 - p[:, safe]; flag = risk >= THRESHOLD
    q = p.copy(); q[:, safe] = -1
    pred = np.where(flag, np.array(classes)[q.argmax(1)], SAFE); y = frame.label.values; bad = y != SAFE
    r = {"n": len(y), "accuracy": round(float((pred == y).mean()), 4), "macro_f1": round(f1_score(y, pred, average="macro", labels=sorted(set(y))), 4)}
    if bad.any(): r["caught"] = round(float(flag[bad].mean()), 4)
    if (~bad).any(): r["false_alarms"] = round(float(flag[~bad].mean()), 4)
    return r, pred, p
M = {"alpha": a.alpha, "features": len(vec.vocabulary_), "train_rows": int(len(tr) - len(dropped)), "dropped_noisy": int(len(dropped))}
for name, f in (("val", va), ("test", te)):
    r, pred, p = report(f); M[name] = r
    M[name + "_per_class"] = {k: {m: round(x, 3) for m, x in d.items()} for k, d in classification_report(f.label, pred, output_dict=True, zero_division=0).items() if isinstance(d, dict)}
    M[name + "_by_source"] = {s: report(f[f.source == s])[0] for s in sorted(f.source.unique())}
    k = f[f.source == "kaggle_tweets"]; pk = scores(k); six = [i for i, c in enumerate(classes) if c not in ("threat", "self_harm", "grooming")]
    M[name + "_kaggle_argmax6"] = round(float((np.array(classes)[six][pk[:, six].argmax(1)] == k.label).mean()), 4)
M["top_words"] = {c: [f"{names[i]} ({clf.coef_[k][i] - clf.coef_[safe][i]:.1f})" for i in np.argsort(clf.coef_[safe] - clf.coef_[k])[:30]] for k, c in enumerate(classes) if k != safe}
json.dump(M, open(a.metrics, "w"), indent=1)
json.dump({"format": "safewatch-logreg-tfidf-v1", "classes": classes, "threshold": THRESHOLD, "ngram_range": [1, 2], "sublinear_tf": True, "norm": "l2",
  "vocabulary": {str(t): i for i, t in enumerate(names)}, "idf": idf.tolist(), "coefficients": clf.coef_.tolist(), "intercepts": b.tolist()}, open(a.model, "w"), separators=(",", ":"))
if a.verify:
    k = te[te.source == "kaggle_tweets"]
    json.dump({"texts": k.text.tolist(), "labels": k.label.tolist(), "proba": scores(k, b).round(5).tolist()}, open(a.verify, "w"))
print("kept", len(names), json.dumps({k: M[k] for k in ("features", "val", "val_kaggle_argmax6", "val_by_source")}))
