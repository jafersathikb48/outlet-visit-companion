# How AI was used

## Tool

Claude Code, running Claude Opus 5.6. No other AI tool was used, and the app itself has no AI in it.

## What it did

AI did most of the hands-on work here.

| Part | What the AI did |
|---|---|
| Data | Wrote throwaway scripts to study the four files: mixed dates, town spellings, double codes, bursts of check-ins |
| Design | Proposed the flow, the counter code and what to leave out |
| Code | Wrote the Python, the JavaScript, the styling and the tests |
| Testing | Ran the tests, and went through a full visit in a browser at phone size |
| Writing | Drafted the README and this file |

The brief, the choice to go ahead with this scope, and the final submission are mine.

## Where the AI was wrong

**It counted ₹0 rows as billing.** `billing-monthly.csv` has 41 rows with zero units and zero value. The first analysis counted any outlet with a July row as an outlet that billed in July, which gave 285. That looked right, because the brief says "roughly 290", so nothing seemed off.

**How it was caught.** A check of how many digits each value has showed 41 values that were a single digit, which makes no sense for iPhones. Those rows were all 0. Counting only rows above zero gives 279.

The same mistake came back later. A draft of the README said 78 outlets marked Dormant or Inactive had billed in July. Running that count again from the cleaned data, before publishing, gave 76. The other two were ₹0 rows.

**What changed.** The ranking only treats a month as billed when the value is above zero, and `test_zero_value_rows_are_not_billing` in `tests/test_app.py` fails if the count goes back to 285.

You can check it from the repo folder:

```bash
python -c "import csv; r=[x for x in csv.DictReader(open('data/billing-monthly.csv')) if x['Month']=='2026-07']; print(len(r), sum(int(x['Value'])>0 for x in r))"
```

It prints `285 279`.

## A second one

The first version of the note to the owner rounded dues, so ₹3,12,450 would have read "₹3.1 lakh". Rounding is fine for a billing trend and wrong for money someone owes. It showed up when a full visit was run in the browser and the note was read. Dues are now always exact, and there is a test for it.
