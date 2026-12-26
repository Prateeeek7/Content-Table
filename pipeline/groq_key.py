"""Store your free Groq key in .env, without ever showing it.

Usage (from the project folder): python3 pipeline/groq_key.py
"""
import getpass
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV, URL = os.path.join(ROOT, ".env"), "https://api.groq.com/openai/v1"


class Stop(Exception):
    """A message for the person running this. Never contains the key."""


def load_key():
    key = os.environ.get("GROQ_API_KEY", "")
    if not key and os.path.exists(ENV):
        for line in open(ENV):
            if line.strip().startswith("GROQ_API_KEY="):
                key = line.split("=", 1)[1].strip().strip("'\"")
    if not key:
        raise Stop("No key yet. Run: python3 pipeline/groq_key.py")
    return key


def clean(typed):
    """Drop what a paste can add: terminal paste marks, spaces, quotes, a leading GROQ_API_KEY=."""
    x = re.sub(r"\x1b\[20[01]~|[\x00-\x1f\x7f]", "", typed).strip()
    return re.sub(r"^(export\s+)?GROQ_API_KEY\s*=\s*", "", x).strip().strip("'\"").strip()


def store_key(typed, path=ENV):
    key = clean(typed)
    if not re.fullmatch(r"gsk_[A-Za-z0-9]{20,}", key):
        why = ("nothing was pasted" if not key else "it does not start with gsk_" if not key.startswith("gsk_") else
               "it is too short, so part of it is missing" if len(key) < 24 else "it has a space or another character that does not belong")
        raise Stop(f"That does not look like a Groq key: {why} ({len(key)} characters received). Nothing was saved. Run the command again.")
    ignore = os.path.join(ROOT, ".gitignore")
    if not (os.path.exists(ignore) and any(x.strip() in (".env", ".env*") for x in open(ignore))):
        raise Stop(".gitignore does not list .env, so the key could be published by mistake. Nothing was saved.")
    old = [x for x in open(path).read().splitlines() if not x.strip().startswith("GROQ_API_KEY=")] if os.path.exists(path) else []
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("\n".join(old + [f"GROQ_API_KEY={key}"]) + "\n")
    os.chmod(path, 0o600)                                    # only this user can read it
    return key


def main():
    key = store_key(getpass.getpass("Paste your Groq key (it stays invisible), then press Enter: "))
    import requests                                          # loaded only now, so the question above appears at once
    try:
        r = requests.get(URL + "/models", headers={"Authorization": "Bearer " + key}, timeout=30, allow_redirects=False)
    except requests.RequestException:
        raise Stop("Key saved in .env, but Groq could not be reached to check it. Check your internet connection.")
    if r.status_code != 200:
        raise Stop(f"Saved, but Groq did not accept it (answer {r.status_code}). Check the key and run this again.")
    print("Done. Key saved in .env, readable only by you, and Groq accepts it.")


if __name__ == "__main__":
    try:
        main()
    except Stop as e:
        sys.exit(str(e))
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelled. Nothing was saved.")
