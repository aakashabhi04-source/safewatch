"""Export the trained 84.7% classifier (prototype/model/classifier.joblib) to the
SafeWatch model.json format: {classes, vocabulary, idf, coefficients, intercepts, threshold}.
Also writes the held-out test split with sklearn probabilities so the browser engine can be checked."""
import sys, json
sys.path.insert(0, '/mnt/project-files/prototype')
import joblib, pandas as pd
from sklearn.model_selection import train_test_split
from preprocess import clean_text
d = joblib.load('/mnt/project-files/prototype/model/classifier.joblib')
pipe = d['pipeline']; tf = pipe.named_steps['tfidf']; clf = pipe.named_steps['clf']
vocab = tf.get_feature_names_out()
classes = [str(c) for c in clf.classes_]
out = {
  "format": "safewatch-logreg-tfidf-v1",
  "classes": classes,
  "threshold": d['threshold'],
  "ngram_range": [1, 2], "sublinear_tf": True, "norm": "l2",
  "vocabulary": {str(t): i for i, t in enumerate(vocab)},
  "idf": [round(float(x), 3) for x in tf.idf_],
  "coefficients": [[round(float(x), 3) for x in row] for row in clf.coef_],
  "intercepts": [round(float(x), 4) for x in clf.intercept_],
}
json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))
df = pd.read_csv('/mnt/project-files/prototype/data/cyberbullying_tweets.csv').dropna().drop_duplicates(subset='tweet_text')
df = df[df.tweet_text.map(clean_text).str.len() > 0]
X, y = df.tweet_text.values, df.cyberbullying_type.values
_, Xt, _, yt = train_test_split(X, y, test_size=.3, stratify=y, random_state=42)
_, Xte, _, yte = train_test_split(Xt, yt, test_size=.5, stratify=yt, random_state=42)
pr = pipe.predict_proba(Xte)
json.dump({"texts": [str(t) for t in Xte], "labels": [str(v) for v in yte], "proba": pr.round(5).tolist()}, open(sys.argv[2], 'w'))
print(len(vocab), classes, d['threshold'])
