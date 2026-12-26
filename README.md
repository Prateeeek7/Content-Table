# On the Table

**EnCode 2027 × Live2.ai, “Spend It Right”.** A brand manager types one sentence. The budget becomes a table, every paid post becomes a slip of paper on it, and a slip’s area is its price. The manager can question the plan, change it by talking or by dragging the table’s edge, approve it, and then open a sealed envelope to see what those creators’ next posts really got.

![The plan for a sunscreen goal with ten lakh rupees](report/pictures/desktop-plan.png)

- **Report:** [five pages, PDF](report/On%20the%20Table%20-%20report.pdf)
- **How it works:** [SYSTEM.md](SYSTEM.md)
- **Demo video:** [two minutes, with voice and captions](video/on-the-table-demo.mp4)

## Run it

Needs [Node](https://nodejs.org) 20 or later. Nothing to install.

```bash
git clone https://github.com/Prateeeek7/Content-Table.git
```

```bash
cd Content-Table
```

```bash
node server/local.js
```

Open http://localhost:4173. The four example goals work without a key, and so do simple goals and requests in English or Hindi.

For open questions and free wording, add a free [Groq](https://console.groq.com) key. It is typed invisibly and kept in `.env`, which git ignores:

```bash
python3 pipeline/groq_key.py
```

## What we found

| | 15 March 2019 test | Final exam, 2 August 2019 |
|---|---|---|
| Later posts, never seen before | 52,930 | 57,825 |
| Our error against the creator’s recent average | 19% smaller | 17% smaller |
| Our error against the creator’s usual | 11% smaller | 10% smaller |
| Later posts inside the 80% range | 79.9% | **77.0%** |
| Views of our picks against the most followed creators | 3.13× | 2.49× |
| The website’s own plans beat the most followed | 80 of 88 | 84 of 88 |
| Trend Scout’s topics that grew, of 20 (last month’s fastest growers) | 12.3 (1.6)¹ | 14 (2) |

Against a language model given the same facts, our error is 7% smaller. Its 80% ranges held only 56% of posts.

¹ Average of seven planning days from 15 March to 7 June 2019.

Rebuilding with the training rows in another order leaves errors, ranges and wins the same to within 0.2 points. Picks move more: the final exam’s 2.49× became 2.70× (`data/results/other_row_order.json`).

**What did not work.** Holding money back, following growing topics and marking down odd-looking creators brought no extra views. The final exam’s range fell short of 80%. The report says why we still keep each part, and what each one is for.

## Reproduce the results

Python 3.10 and Node 20. The language model’s saved answers are in the repository, so no key is needed.

```bash
pip install -r requirements.txt
```

```bash
python3 reproduce.py quick
```

The full run downloads 3.2 GB once, rebuilds every number in the folder `reproduced/`, and compares it with the published files. It takes about 10 minutes on a laptop, plus the download. If it stops, start it again and it goes on:

```bash
python3 reproduce.py
```

## Put it online

The page and its small server run on Cloudflare’s free plan. You need your own Cloudflare account; everything else is prepared in [wrangler.jsonc](wrangler.jsonc).

1. Sign in. This opens your browser:

```bash
npx wrangler login
```

2. Publish. It prints the address:

```bash
npx wrangler deploy
```

3. Add the Groq key as a secret. Paste it when asked. Without it, the page still works for simple sentences:

```bash
npx wrangler secret put GROQ_API_KEY
```

## What is where

| Folder | What it holds |
|---|---|
| `site/` | The website. Plain HTML, CSS and JavaScript, no packages. `site/data/` holds the forecasts and the sealed results. |
| `server/` | `read.js` turns a sentence into a request with the language model. `local.js` runs it on your computer, `worker.js` online. |
| `pipeline/` | Data, models and tests in Python. Each file starts with what it does and how to run it. |
| `data/results/` | Every published result, the rules written before the final exam, and fingerprints of the code taken before each one-time test. |
| `report/` | The report and the program that builds it from the results. |
| `video/` | The demo video, its words and spoken lines, and the program that films the running website. |

## Data and names

Posts: [YouNiverse](https://github.com/epfl-dlab/YouNiverse) by Ribeiro and West (CC BY 4.0), its raw version. Daily view counts: [Zenodo 14602718](https://zenodo.org/records/14602718) (CC BY 4.0). Fonts: Khand, Mukta and Kalam (Open Font License, see `site/fonts/LICENCES.txt`). The voice in the video is a computer voice, [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0).

Creators appear only as “Travel 06”. Their names, channel ids and titles are not in this repository. Unusual numbers are something to check, not an accusation. Prices, brands and campaigns are assumed.
