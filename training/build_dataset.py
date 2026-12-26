"""Collects the labelled public datasets into one table: text, label, source, split.

Usage: python build_dataset.py <datasets_dir> <kaggle_tweets.csv> <out.parquet>
<datasets_dir> holds the clones listed in SOURCES.md (folder name = owner_repo).
Every source is split 80/10/10 into train/val/test, except the Kaggle tweets, which keep the exact
70/15/15 split of the first model so old and new accuracy can be compared on the same 6,901 tweets.
"""
import re, sys
import numpy as np, pandas as pd, pyarrow as pa
from sklearn.model_selection import train_test_split
from preprocess import clean_text
from phrases import generate, S
import phrases_ta

D, KAGGLE, OUT = sys.argv[1:4]
SEED = 42
rng = np.random.RandomState(SEED)
SAFE, OTHER = "not_cyberbullying", "other_cyberbullying"
parts = []

def add(texts, label, source, n=None, maxwords=80):
    s = pd.Series(list(texts)).dropna().astype(str)
    w = s.str.split().str.len()
    s = s[(w >= 1) & (w <= maxwords)].drop_duplicates()
    if n and len(s) > n: s = s.sample(n, random_state=SEED)
    parts.append(pd.DataFrame({"text": s.values, "label": label, "source": source}))

# 1. Kaggle cyberbullying tweets, same split as prototype/train.py
k = pd.read_csv(KAGGLE).dropna().drop_duplicates(subset="tweet_text")
k = k[k.tweet_text.map(clean_text).str.len() > 0]
X, y = np.array(k.tweet_text, dtype=object), np.array(k.cyberbullying_type, dtype=object)
Xa, Xt, ya, yt = train_test_split(X, y, test_size=.3, stratify=y, random_state=SEED)
Xv, Xe, yv, ye = train_test_split(Xt, yt, test_size=.5, stratify=yt, random_state=SEED)
kag = pd.concat([pd.DataFrame({"text": x, "label": y, "source": "kaggle_tweets", "split": s}) for x, y, s in [(Xa, ya, "train"), (Xv, yv, "val"), (Xe, ye, "test")]])

# 2. Jigsaw / Wikipedia comments: insults, threats, identity attacks, and clean comments
j = pd.read_csv(f"{D}/Melvynkoh94_LSTM_Keras/data/train.csv")
j["comment_text"] = j.comment_text.str.replace(r"\s+", " ", regex=True)
j["n"] = j.comment_text.str.split().str.len()
add(j[j.threat == 1].comment_text, "threat", "jigsaw", maxwords=60)
CUES = {"gender": r"gay|fag|homo|lesbian|bitch|whore|slut|wom[ae]n|girls?\b|tranny", "religion": r"muslim|islam|jew|christian|hindu|allah",
        "ethnicity": r"nigg|black|white|asian|chink|mexican|indian|african|arab|paki|spic"}
ih = j[(j.identity_hate == 1) & (j.threat == 0)]
for lab, rx in CUES.items():
    hit = ih.comment_text.str.contains(rx, case=False)
    others = sum(ih.comment_text.str.contains(r, case=False).astype(int) for l, r in CUES.items() if l != lab)
    add(ih[hit & (others == 0)].comment_text, lab, "jigsaw", maxwords=60)
add(j[(j.insult == 1) & (j.identity_hate == 0) & (j.threat == 0)].comment_text, OTHER, "jigsaw", 7000, 50)
clean = j[j[["toxic", "severe_toxic", "obscene", "threat", "insult", "identity_hate"]].sum(axis=1) == 0]
add(clean.comment_text, SAFE, "jigsaw", 12000, 40)

# 3. Suicidal-intention tweets (1 = suicidal, 0 = not)
s = pd.read_csv(f"{D}/laxmimerit_twitter-suicidal-intention-dataset/twitter-suicidal_data.csv")
add(s[s.intention == 1].tweet, "self_harm", "suicidal_tweets"); add(s[s.intention == 0].tweet, SAFE, "suicidal_tweets")

# 4. PAN12 chat logs. A predator chat is mostly small talk, so only windows that contain a request
#    typical of grooming are used as grooming; other-chat windows without sexual words are safe chat.
def windows(seg, k=12):
    w = str(seg).split(); return [" ".join(w[i:i + k]) for i in range(0, len(w) - k + 1, k)]
G = re.compile(r"\b(your|ur) (mom|dad|parents|mother|father)\b.*\b(home|know|find out|asleep|work|sleep)|dont tell|don't tell|\b(send|got|have|see) .{0,15}\bpics?\b|\bon (the )?cam\b|web ?cam|\balone\b|\bsexy\b|\bkiss|\bnaked|\bundies|\bpanties|\bwearing\b|\bvirgin|\btouch|\bsex\b|\bmeet (me|you|u)\b", re.I)
SEX = re.compile(r"sex|cock|pussy|dick|cum|naked|horny|asl|cam\b|pics?\b|kiss|tits|boob|fuck|nude|virgin|penis|suck|slut|bitch|touch|\bass\b|wet\b|hard\b|alone|wearing", re.I)
E_ = f"{D}/YuliaConstien_Cybergrooming_Detection_IM/Data/EnglishData/"
pan = pd.concat([pd.read_csv(E_ + f) for f in ("train_seg.csv", "val_seg.csv")])
add([w for t in pan[pan.label == 1].segment for w in windows(t) if G.search(w)], "grooming", "pan12_chat")
add([w for t in pan[pan.label == 0].segment for w in windows(t) if not SEX.search(w)], SAFE, "pan12_chat", 8000)

# 5. Everyday conversation: SMS, SAMSum messenger chats, DailyDialog
sms = pd.read_csv(f"{D}/mohitgupta-1O1_kaggle-sms-spam-collection-dataset-/spam.csv", encoding="latin1")
add(sms.v2, SAFE, "sms")
sam = pa.ipc.open_stream(f"{D}/anayatasinha_Text-Summarizer/research/samsum_dataset/train/data-00000-of-00001.arrow").read_pandas()
add([re.sub(r"^[^:]{1,30}: ", "", l) for d in sam.dialogue for l in d.splitlines()], SAFE, "samsum", 22000)
dd = pd.read_csv(f"{D}/amitabhadey_DailyDialogDataset/DailyDialog.csv").Dialogues_Text
add([u.strip() for d in dd for u in str(d).split("$$$")], SAFE, "dailydialog", 10000)

# 6. Hinglish and Tanglish in Latin letters
latin = lambda x: x[x.astype(str).str.contains("[a-z]", case=False) & ~x.astype(str).str.contains("[\u0900-\u0DFF]")]
h = pd.read_csv(f"{D}/LCS2-IIITD_Hinglish_offense_detection-Neurocomputing2021/data/raw/Hate-speech-dataset/hate_speech.tsv", sep="\t", header=None, on_bad_lines="skip", quoting=3)
h[1] = h[1].astype(str).str.strip()
add(latin(h[h[1] == "yes"][0]), OTHER, "hinglish_tweets"); add(latin(h[h[1] == "no"][0]), SAFE, "hinglish_tweets")
t = pd.read_csv(f"{D}/bharathichezhiyan_dravidiancodemix-dataset/programs/tamil_offensive_full_train.csv", sep=None, engine="python", on_bad_lines="skip", header=None)
# The comments are about films, so "offensive" often only means "bad film". Only rows with an actual
# insult word are used as harassment, and normal comments must not contain one.
t["strong"] = t[0].astype(str).str.lower().str.contains(phrases_ta.STRONG.pattern)
add(latin(t[t[1].isin(["Offensive_Targeted_Insult_Individual", "Offensive_Untargetede"]) & t.strong][0]), OTHER, "tanglish_comments")
add(latin(t[(t[1] == "Not_offensive") & ~t.strong][0]), SAFE, "tanglish_comments", 9000)
for line in open(f"{D}/Zishaanuddin_Hate_Speech_Classifier_In_Hinglish/Hinglish_Profanity_List.csv", encoding="utf8", errors="replace"):
    w = line.split(",")[0].strip()
    if re.fullmatch("[a-z ]{4,20}", w): S["hins"].append(w)
S["hins"] = sorted(set(S["hins"]))

df = pd.concat(parts); df["split"] = np.where((r := rng.rand(len(df))) < .8, "train", np.where(r < .9, "val", "test"))
g = pd.DataFrame(generate() + phrases_ta.generate(), columns=["text", "label"]); g["source"] = "phrases"; g["split"] = np.where(rng.rand(len(g)) < .9, "train", "val")
df = pd.concat([kag, df, g], ignore_index=True)
df["clean"] = df.text.map(clean_text); df = df[df.clean.str.len() > 1]
# Nothing in training may repeat a benchmark message, or a validation/test text.
bench = set(t for f in ("chat_benchmark.tsv", "chat_final.tsv", "tanglish_benchmark.tsv") for t in pd.read_csv(f, sep="\t", quoting=3).text.map(clean_text))
held = set(df[df.split != "train"].clean)
drop = df.clean.isin(bench) | ((df.split == "train") & df.clean.isin(held))
kagg_eval = (df.source == "kaggle_tweets") & (df.split != "train")
df = df[~drop | kagg_eval]
df = df[kagg_eval.reindex(df.index) | ~df.duplicated(["clean", "label"])]
df.to_parquet(OUT)
print(df.groupby(["split", "label"]).size().unstack(0)); print(df.groupby(["source", "label"]).size().to_string()); print("removed", int(drop.sum()))
