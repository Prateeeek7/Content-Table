# System design

One rule shapes everything: **numbers come from our models and data, words may come from a language model, and the manager has the last say.**

```mermaid
flowchart LR
  subgraph Laptop["Once, on a laptop"]
    raw["YouNiverse, raw<br>85.4 million videos"] --> ind["Indian creators<br>find, count, tidy"]
    ind --> past["What was known<br>on the planning day"]
    past --> intel["Influencer Intel<br>low, middle, high views"]
    past --> aud["Campaign Auditor<br>five checks"]
    ind --> scout["Trend Scout<br>topics that will grow"]
    ind --> later["Real later results"]
  end
  subgraph Page["In the browser"]
    desk["Desk: shortlist by fit,<br>agents’ rules, exact solver"]
    table["Table, memo pad, talk line"]
    env["Envelope: two seals,<br>real results"]
    desk <--> table --> env
  end
  intel --> cj["creators.json"] --> desk
  aud --> cj
  scout --> cj
  later --> rj["results.json<br>fingerprint in creators.json"] --> env
  table -- "a sentence" --> read["read.js<br>local or Cloudflare Worker"] --> llm["gpt-oss on Groq"]
  read -- "what was meant, no figures" --> table
```

## From a sentence to a plan

1. **Read the goal.** The language model names the subjects of the product, the audience and the moment, what to avoid, languages, size, and at most one open question. Its reply must fit a fixed form. The budget is copied word for word and worked out by our code (`site/money.js`), so “seven and a half lakh” and “साढ़े सात लाख” are ₹7,50,000, and a phone’s price or a follower count is not taken for the budget. If the service is down, a small reader in the page takes over and says so (`site/listen.js`).
2. **Shortlist by fit alone.** The 60 creators whose past year of titles fits best. No forecast is used here, so the model cannot hide a creator without the manager being able to ask.
3. **Forecast.** Each creator has a low, middle and high for their next post, made by our trained model on the planning day.
4. **Let the agents act**, by the rules below.
5. **Solve.** An exact search over whole posts finds the most expected views under the budget: at least 4 creators, at most 3 posts each, at most 35% on one creator, at least one from the heart of the goal (`site/planner.js`). The browser’s answers match a separate Python solver on 120 cases, and trying every plan on 240 small ones.
6. **Hold money.** For creators with several posts, only the first is paid. The mark for the rest is where their updated forecast falls below the best other use of that money.
7. **Ask, only if it matters.** The plan is solved under both answers to the open question. It is asked only if at least 15% of the money would move, and the page shows how much.

The plan is solved again after every change. If a forecast changes, the plan changes.

## How a disagreement is settled

An agent gets as much power over the money as it has earned on later posts.

| Agent | What it showed | Power |
|---|---|---|
| Influencer Intel | Closest forecast a planner could have made, on both tests | Decides who is paid and how much |
| Campaign Auditor | Its flags came true when YouTube removed spam subscribers in December 2018 | Counts a doubted forecast at half. The creator may then lose their place |
| Trend Scout | Picks growing topics far better than last month’s list, but growth did not bring a creator more views | Says what to make. May bring in one creator below the line, for at most 1% of the plan’s views |
| The manager | | Can overrule all three. The slip is marked “your call” |

**How the manager hears it.** The memo pad names a disagreement only if it touched the plan: who wanted what, what was done, what it cost in views, and one button to overrule it. A violet stamp marks the slip. A creator’s card has one line from each agent (`site/voices.js`).

Rules we tried and dropped: removing every flagged creator (costs more views than the fakes do), raising forecasts for growing topics (not supported by the data), and giving the Scout a small general bonus (it almost never changed a plan).

## Talking to it

- About 30 kinds of request are understood in the page itself, at once and offline (`listen.js`).
- Anything else goes to the language model, which returns requests from the same list, or an open answer with gaps where figures go.
- `talk.js` carries requests out and writes the reply from the plan. An open answer loses any sentence whose figure is not in the facts, belongs to a creator it does not name, or promises something.

## The envelope

- On approval the plan, the forecasts and the results file’s fingerprint are hashed together (SHA-256) and shown on the envelope.
- The results file was fingerprinted when the website’s data was made. The page checks both seals before it shows a result.
- Which posts count is mechanical: a creator’s first post after the planning day, then their first two from day 29. Paid posts do not exist in this data, so these are ordinary posts.
- After post 1, the held money is released or moved by the marks set at planning time.

## Keeping the tests fair

| Risk | What we do |
|---|---|
| Views counted later leak the future | Rebuild each post’s views as of the planning day from weekly channel totals (`rebuild_past.py`) |
| Hindsight in choosing creators | Who qualifies is decided as of the planning day |
| A clue that sees the future | `test_no_future.py` and `test_trend_no_future.py` delete everything later and compare |
| Tuning on the test | Choices made on August and December 2018. Code fingerprinted, then 15 March 2019 run once |
| Results that depend on luck | Everything rebuilt with training rows in another order (`other_row_order.json`). The published order is kept, so `reproduce.py` gives the same numbers (ends of randomly redrawn ranges within 0.01) |
| Slow tuning on March while building the website | A final exam on August and September 2019, with its rules written first (`data/results/final_exam_rules.md`) |

## Safety and cost

- The key stays in `.env` or a Worker secret. The page never sees it, and logs hold only sizes and times.
- Only the page’s own address may send sentences. Online, each visitor gets 12 a minute.
- A strict content policy allows scripts only from the site itself (`site/_headers`). Nothing is loaded from other websites.
- Everything runs on free plans. When the language model’s allowance is used up, the page says so and simple sentences keep working.
- Sentences the page cannot read by itself go to Groq, so nothing confidential should be typed in.

## Checks

| Command | What it checks |
|---|---|
| `cd site && npm test` | 45 tests: solver, agents’ rules, amounts said in words, conversation, a misbehaving language model, seals and held money |
| `node site/check/browsers.mjs chrome out` | Walks the page on desktop and phone (also `webkit`, `firefox`; needs Playwright) |
| `site/check/look.js` | Inside the page: finds any text cut off, too small, or sliding sideways |
| `python3 reproduce.py` | Rebuilds every published number and compares |
