# Outlet Visit Companion

[![CI](https://github.com/jafersathikb48/outlet-visit-companion/actions/workflows/ci.yml/badge.svg)](https://github.com/jafersathikb48/outlet-visit-companion/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE) ![Python](https://img.shields.io/badge/Python-3.9+-3776AB?style=flat-square&logo=python&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white) ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)

A phone app for BDMs who sell iPhones to retail outlets. It tells them which shops to see today and why, takes them through five questions at the counter, and gives them a note to send the owner. The office sees what was agreed as a result of that, not as a separate report.

**Live demo: https://jafersathikb48.github.io/outlet-visit-companion/** (visits stay in your own browser)

<p>
<img src="screenshots/today.jpg" width="240" alt="Today's list for Prakash in Madurai: shops with a reason in rupees, one ticked as met">
<img src="screenshots/shop.jpg" width="240" alt="Shop page for Meenakshi Traders with six months of billing and a question about its two outlet codes">
<img src="screenshots/note.jpg" width="240" alt="Note for the owner listing what was agreed, what was paid and the next order">
</p>

## Run it

You need Python 3.9 or newer. There is nothing to install.

```bash
git clone https://github.com/jafersathikb48/outlet-visit-companion.git
cd outlet-visit-companion
python server.py
```

Your browser opens at `http://localhost:8000`. On macOS or Linux the command may be `python3`. If port 8000 is busy, the next free one is used and printed. Visits are kept in `visits.db`; delete that file to start again.

To try it from phones on the same Wi-Fi, run `python server.py --lan` and open `http://<your computer's IP>:8000`. Phones only share their location over https, so visits made this way have none.

**A two-minute tour:** pick **Prakash M**, open **Meenakshi Traders - Branch**, tap **I'm at the counter**. First type `7579`, which is another shop's code, then type the right one, `1588`. Answer the five questions, then open **Office**.

## The problem

About 800 outlets are on the books and 279 billed in July. The owner has a visit log and does not trust it. The supplied files show why:

| In the files | Number |
|---|---|
| Share of billing from the top 100 outlets | 71% |
| Share of visits those 100 outlets got | 11% |
| Share of visits to outlets with no billing in six months | 41% |
| Visits logged in bursts of six or more within 20 minutes | 315 of 5,904 |
| "Shop closed" visits that still have a duration | 395 of 474 |
| Pairs of outlet codes that look like one shop | 23 |

A stricter log would not fix this. BDMs fill it in for someone else, so it gets filled in badly. This tool gives the BDM something first, and the record comes out of using it.

## How it works

1. **Today.** Eight shops. Promises that are due come first. Next come shops ranked by money: how far a shop is below its own three-month average, or 20% of the month for a steady one. Two places are kept for shops that went quiet. Every shop shows its reason.
2. **Before walking in.** July against June, six months of billing, credit terms, and what was promised last time.
3. **At the counter.** The BDM types the four-digit code from a sticker. If it belongs to the shop next door, the app says so and offers to switch. GPS cannot separate shops that share a wall, so location is only a supporting fact.
4. **Five questions.** Expected sales, what is holding the shop back, what we will do and by when, dues, and the next order. The wording changes with the type of outlet. Each needs a real answer, so there is no box to tick.
5. **After.** A note to share with the owner. A false entry is harder to make when the owner gets a copy. Our promise stays open until a BDM marks it done, and it moves the shop to the top when it is due.

"Owner not there" and "Shop shut" take one tap and carry no penalty. If honesty costs more than a made-up visit, people make up visits.

The **Office** view shows visits, how many of the 100 biggest outlets were met in the last 30 days, open promises, what the old log can and cannot tell you, the double codes, and printable stickers. **Open a row** shows any supplied outlet or visit next to what the tool made of it. Try `OA0169` or `V00249`.

```mermaid
flowchart LR
  A[4 CSV files] --> B[build.py cleans] --> C[data.json]
  C --> D[BDM app]
  D --> E[Saved on the phone] -->|when there is signal| F[(SQLite)]
  F --> G[Office view]
  F --> D
```

```text
server.py             starts everything; two API calls and the SQLite store
build.py              cleans the CSV files; never changes them
docs/logic.js         the rules: ranking, promises, code matching, checks
docs/app.js           the BDM screens and offline saving
docs/office.js        the office screens
docs/checklists.json  the five questions for each outlet type
data/                 the four files as supplied
tests/                tests for the cleaning, the rules and the API
```

`docs/` is the web app. It has that name because GitHub Pages can only serve a folder called `docs`.

## What I assumed

- **The checklists.** The brief mentions a checklist per outlet type but does not include one. The five topics come from the brief's own description of the visit. The wording and options are my draft, and they live in `docs/checklists.json`. The app refuses to start if a type has more than five.
- **Dues.** No file says what an outlet owes. The BDM enters what the owner says. I did not estimate dues from billing and credit days, because a wrong figure at the counter costs trust.
- **Double codes.** 23 pairs share a name, owner, town and joining date. I show each pair as one stop, add the billing together, and ask the BDM. Nothing is merged in the outlet list.
- **Status.** 76 outlets marked Dormant or Inactive billed in July, so status does not affect ranking. Hold shows a warning.
- **Territory** comes from the outlet's town, after matching names such as Mdu, Nellai and Madras.
- **Dates** with slashes are day first. **Zero-value billing rows** do not count as billing. **Blank credit days** mean unknown, not zero.
- **"Today"** is the real date, while billing ends in July 2026. "Billing is up to July" is shown on the list.
- **Eight calls a day, 75% as the slipping line, 20% for steady shops, two quiet places.** These are starting guesses, all at the top of `docs/logic.js`.

## What I left out

- **A trust score or ranking of BDMs.** I left this out on purpose. Once a score exists, people work for the score. The office sees facts instead: code matched, distance from the map pin, minutes on the form, what was agreed.
- **Sign-in.** Anyone can pick any name and open the office view. It needs real accounts before real use.
- **A plan for the whole week.** The list covers today. A shop that was met rests for seven days, so the week fills itself in, but a BDM cannot arrange it in advance.
- **Route planning.** 108 outlets have no coordinates and I could not check the rest, so a route would look more exact than it is.
- **Orders by model, stock, and sending messages automatically.** Each is its own project. The BDM shares the note from their own phone.

## Known limits

- Stickers have to be printed and put up. A BDM could also memorise or photograph a code. It proves which shop was meant, and is not strong proof of presence.
- The supplied coordinates show no three outlets sharing a wall in Madurai. The closest pair that is not a double code is about 190 m apart. I took the brief's word over the file.
- Minutes on the form run from the phone's clock. The server also records when each visit arrived.
- It has not been used by a real BDM yet.

## What I would do next

1. Spend a day on the road with one BDM and cut whatever they skip.
2. Get the real checklists and a dues export, and put the amount owed on the shop page.
3. Add sign-in, so each BDM sees their own shops and only the office sees the office view.
4. Load billing every month, and compare what owners expected to sell with what they billed.
5. Add Tamil.

## Tests

```bash
python -m unittest discover tests
node --test tests/logic.test.mjs     # needs Node 20 or newer
```

They cover the cleaning rules against the supplied files, the ranking, promises, code matching, answer checks and the API. CI runs them on Windows and Linux, with Python 3.9 and 3.13.

How AI was used is in [AI-USAGE.md](AI-USAGE.md).

## License

[MIT](LICENSE). Made by [Jafer Sathik B](https://github.com/jafersathikb48). The data in `data/` is the made-up set supplied with the task.
