"""Speaks the lines in lines.json with Kokoro-82M, a free speech model (Apache 2.0), into video/voice/00.wav and so on.
The finished files are already in that folder; run this only to change the words or the voice.
  pip install kokoro soundfile, then download kokoro-v1_0.pth, config.json and voices/ from huggingface.co/hexgrad/Kokoro-82M
  python3 video/speak.py <folder with the model> [voice, usually af_heart]
"""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf, spacy, torch
from spacy.language import Language

# misaki turns text into sounds. Its English word tagger is a separate download, so the few tags that matter here are set by hand.
KIND = {**dict.fromkeys("a an the this that each no".split(), "DT"), **dict.fromkeys("in of for on from by with as at because until".split(), "IN"),
        "to": "TO", "and": "CC", "but": "CC", "so": "RB", ".": ".", ",": ",", ":": ":", "used": "VBN"}

@Language.component("few_tags")
def few_tags(doc):
    for t in doc: t.tag_ = KIND.get(t.lower_, "NN" if t.is_alpha else "")
    return doc

def small(*_, **__):
    n = spacy.blank("en"); n.add_pipe("few_tags"); return n

spacy.util.is_package, spacy.load = (lambda _: True), small
from misaki import en, espeak
from kokoro.model import KModel

SOUNDS = {"lakh": "[lakh](/lˈaːk/)", "IPL": "[IPL](/ˌIpˌiˈɛl/)", "views that go": "views [that](/ðæt/) go"}
here, model, voice = Path(__file__).parent, Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "af_heart"
british = voice[0] == "b"
sounds = en.G2P(trf=False, british=british, fallback=espeak.EspeakFallback(british=british))
speaker = KModel(repo_id="hexgrad/Kokoro-82M", config=str(model / "config.json"), model=str(model / "kokoro-v1_0.pth")).eval()
pack = torch.load(model / f"voices/{voice}.pt", weights_only=True)
(here / "voice").mkdir(exist_ok=True); total = 0
for k, line in enumerate(json.loads((here / "lines.json").read_text())):
    text = line["say"]
    for word, sound in SOUNDS.items(): text = text.replace(word, sound)
    p = sounds(text)[0]; torch.manual_seed(0)
    with torch.no_grad(): a = speaker(p, pack[len(p) - 1], 1.0).numpy()
    loud = np.flatnonzero(np.abs(a) > .01); a = a[max(0, loud[0] - 1200):loud[-1] + 2400]  # cut the silence, keep 0.05 s before and 0.1 s after
    a[-1200:] *= np.linspace(1, 0, 1200); sf.write(here / f"voice/{k:02d}.wav", a, 24000); total += len(a) / 24000
print(f"{k + 1} lines, {total:.1f} seconds of speech, voice {voice}")
