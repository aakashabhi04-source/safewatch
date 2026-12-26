# Detector training

Public labelled datasets, downloaded separately and **not** stored in this repository. Check each
source's terms before using the model commercially; it was trained for a college project.

| Source (GitHub clone, folder name `owner_repo`) | What it adds |
| --- | --- |
| Kaggle cyberbullying tweets (the first model's data) | age, ethnicity, gender, religion, other bullying |
| `Melvynkoh94/LSTM_Keras` (Jigsaw toxic comments) | direct insults, threats, identity attacks, clean comments |
| `laxmimerit/twitter-suicidal-intention-dataset` | self-harm messages, ordinary tweets |
| `YuliaConstien/Cybergrooming_Detection_IM` (PAN12 chat logs) | grooming requests, ordinary chat |
| `mohitgupta-1O1/kaggle-sms-spam-collection-dataset-` | everyday SMS |
| `anayatasinha/Text-Summarizer` (SAMSum) | everyday messenger chat |
| `amitabhadey/DailyDialogDataset` | everyday conversation |
| `LCS2-IIITD/Hinglish_offense_detection-Neurocomputing2021` | Hinglish hate / normal tweets |
| `bharathichezhiyan/dravidiancodemix-dataset` | Tanglish insults / normal comments |
| `Zishaanuddin/Hate_Speech_Classifier_In_Hinglish` | Hinglish abuse word list |
| `phrases.py`, `phrases_ta.py` (written for this project) | short phone-style messages for every category, in English and Tanglish |

`chat_benchmark.tsv` was used while tuning; `chat_final.tsv` was written before the final model was
trained and scored only at release. `tanglish_benchmark.tsv` has a `dev` half used for tuning and a `final` half. All three are removed from the training data. They were written by the same
author as the phrase files, so treat their scores as a guide, not as proof of accuracy on real children's chats.

## Rebuild

```
pip install -r requirements.txt
python build_dataset.py <datasets_dir> <cyberbullying_tweets.csv> data.parquet
python train.py data.parquet ../public/model.json metrics.json --verify ../android/engine/src/test/resources/verify.json
cd .. && npx esbuild src/lib/engine.ts --bundle --format=esm --outfile=/tmp/engine.mjs
node training/make_cases.mjs /tmp/engine.mjs
node training/score_benchmark.mjs /tmp/engine.mjs public/model.json final "" chat_final.tsv
```
