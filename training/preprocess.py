"""Text cleaning shared by training and the app (Module 1: text preprocessing).

The same function must be used at train time and at prediction time,
otherwise the model sees differently shaped text in the app.
"""
import re

_URL = re.compile(r"https?://\S+|www\.\S+")
_MENTION = re.compile(r"@\w+")
_REPEAT = re.compile(r"(.)\1{2,}")          # "sooooo" -> "soo"
_NON_TEXT = re.compile(r"[^a-z0-9'!?\s]")
_SPACES = re.compile(r"\s+")

# A few common spelling variations / leetspeak seen in chat text.
_LEET = str.maketrans({"@": "a", "$": "s", "0": "o", "1": "i", "3": "e"})
_SLANG = {
    "u": "you", "ur": "your", "r": "are", "ya": "you", "stfu": "shut up",
    "kys": "kill yourself", "idc": "i do not care", "pls": "please",
}


def clean_text(text: str) -> str:
    if not isinstance(text, str):
        return ""
    t = text.lower()
    t = _URL.sub(" url ", t)
    t = _MENTION.sub(" user ", t)
    t = t.replace("#", " ")
    # Leetspeak only inside words that also contain letters (keeps "2024" intact).
    t = " ".join(w.translate(_LEET) if re.search(r"[a-z]", w) else w for w in t.split())
    t = _REPEAT.sub(r"\1\1", t)
    t = _NON_TEXT.sub(" ", t)
    t = " ".join(_SLANG.get(w, w) for w in t.split())
    return _SPACES.sub(" ", t).strip()
