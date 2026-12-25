"""Clean the four supplied CSV files and write the JSON the app reads.

Nothing in data/ is ever changed. Every guess made here is listed in README.md.
"""
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
OUT = ROOT / "docs"

TOWN_ALIASES = {
    "madras": "Chennai", "mdu": "Madurai", "cbe": "Coimbatore", "tiruppur": "Tirupur",
    "tanjore": "Thanjavur", "nellai": "Tirunelveli", "tiruchirappalli": "Trichy",
}
BURST_SIZE, BURST_MINUTES = 6, 20

FLAGS = {
    "burst": f"One of {BURST_SIZE} or more check-ins by the same BDM inside {BURST_MINUTES} minutes",
    "overlap": "Starts before the same BDM's previous visit had finished",
    "away": "The outlet is outside this BDM's territory",
    "shut": "Remark says shop closed, but a duration was recorded",
    "night": "Check-in between 9 pm and 8 am",
}


def read(name):
    with open(DATA / name, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def clean_town(raw):
    key = raw.strip().lower()
    return TOWN_ALIASES.get(key, key.title())


def clean_phone(raw):
    """Ten digits, or None. '0', blanks and short numbers are not phone numbers."""
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits if len(digits) == 10 else None


def clean_date(raw):
    """The files mix 2026-05-01, 01/05/2026 and 01-May-26. Slashes are day first."""
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%b-%y"):
        try:
            return datetime.strptime(raw.strip(), fmt).date()
        except ValueError:
            pass
    return None


def clean_credit(raw):
    """Blank stays unknown (None). It is not the same as zero days."""
    raw = raw.strip()
    if not raw:
        return None
    if raw.upper() == "COD" or raw == "0":
        return "Cash on delivery" if raw.upper() == "COD" else "0 days"
    return f"{int(re.sub(r'[^0-9]', '', raw))} days"


def clean_name(raw):
    name = " ".join(raw.split())
    return name.title() if name.isupper() else name


def same_shop_key(o):
    """Two codes are probably one shop when all of these agree."""
    name = re.sub(r"\s*-\s*branch$", "", " ".join(o["Outlet Name"].lower().split()))
    return (name, clean_town(o["Town"]), o["Owner Name"].strip().lower(), clean_date(o["Onboarded"]))


def counter_codes(ids):
    """A fixed four-digit code per outlet, for the sticker at the counter."""
    used, out = set(), {}
    for i in sorted(ids):
        n = 0
        while True:
            c = 1000 + int(hashlib.sha256(f"counter:{i}:{n}".encode()).hexdigest(), 16) % 9000
            if c not in used:
                break
            n += 1
        used.add(c)
        out[i] = str(c)
    return out


def minutes(hhmm):
    return int(hhmm[:2]) * 60 + int(hhmm[3:]) if hhmm else None


def flag_visits(visits, outlet_town, territory):
    """Return {visit id: [flag, ...]}. A flag means 'ask about this', not 'this is fake'."""
    flags = defaultdict(set)
    days = defaultdict(list)
    for v in visits:
        vid, at = v["Visit ID"], minutes(v["Check In"])
        if outlet_town[v["Outlet Code"]] != territory[v["BDM Code"]]:
            flags[vid].add("away")
        if v["Remarks"] == "shop closed" and v["Duration (mins)"]:
            flags[vid].add("shut")
        if at is not None:
            if at < 8 * 60 or at >= 21 * 60:
                flags[vid].add("night")
            days[(v["BDM Code"], clean_date(v["Visit Date"]))].append((at, vid, v))
    for day in days.values():
        day.sort(key=lambda x: x[:2])
        for i, (at, vid, _) in enumerate(day):
            run = [x for x in day[i:] if x[0] - at <= BURST_MINUTES]
            if len(run) >= BURST_SIZE:
                for x in run:
                    flags[x[1]].add("burst")
            if i:
                p_at, _, p = day[i - 1]
                if p["Duration (mins)"] and p_at + int(p["Duration (mins)"]) > at:
                    flags[vid].add("overlap")
    return {k: sorted(s) for k, s in flags.items()}


def build():
    outlets, billing = read("outlets.csv"), read("billing-monthly.csv")
    visits, bdms = read("visit-log.csv"), read("bdms.csv")

    months = sorted({b["Month"] for b in billing})
    value = defaultdict(lambda: [0] * len(months))
    units = defaultdict(lambda: [0] * len(months))
    for b in billing:
        value[b["Outlet Code"]][months.index(b["Month"])] += int(b["Value"])
        units[b["Outlet Code"]][months.index(b["Month"])] += int(b["Units"])

    town = {o["Outlet Code"]: clean_town(o["Town"]) for o in outlets}
    territory = {b["BDM Code"]: b["Territory"] for b in bdms}
    flags = flag_visits(visits, town, territory)
    codes = counter_codes(town)

    log = defaultdict(list)
    for v in visits:
        log[v["Outlet Code"]].append(v)

    groups = defaultdict(list)
    for o in outlets:
        groups[same_shop_key(o)].append(o["Outlet Code"])
    twins = {c: g for g in groups.values() if len(g) > 1 for c in g}

    clean = []
    for o in outlets:
        c = o["Outlet Code"]
        last = max(log[c], key=lambda v: clean_date(v["Visit Date"]), default=None)
        clean.append({
            "code": c, "name": clean_name(o["Outlet Name"]), "type": o["Type"], "town": town[c],
            "owner": o["Owner Name"].strip(), "phone": clean_phone(o["Phone"]),
            "credit": clean_credit(o["Credit Days"]), "status": o["Status"].strip().title() or None,
            "lat": float(o["Latitude"]) if o["Latitude"] else None,
            "lng": float(o["Longitude"]) if o["Longitude"] else None,
            "value": value[c], "units": units[c], "sticker": codes[c],
            "twins": twins.get(c, []),
            "log": {"n": len(log[c]), "flagged": sum(v["Visit ID"] in flags for v in log[c]),
                    "last": str(clean_date(last["Visit Date"])) if last else None,
                    "by": last["BDM Name"] if last else None},
        })

    total = {o["code"]: sum(o["value"]) for o in clean}
    top100 = set(sorted(total, key=lambda c: (-total[c], c))[:100])
    never = {c for c, t in total.items() if not t}

    def summary(rows):
        return {
            "visits": len(rows),
            "flagged": sum(v["Visit ID"] in flags for v in rows),
            "top100": sum(v["Outlet Code"] in top100 for v in rows),
            "never": sum(v["Outlet Code"] in never for v in rows),
            "flags": dict(Counter(f for v in rows for f in flags.get(v["Visit ID"], []))),
        }

    audit = {
        "all": summary(visits),
        "byBdm": {b["BDM Code"]: summary([v for v in visits if v["BDM Code"] == b["BDM Code"]]) for b in bdms},
        "top100Share": sum(total[c] for c in top100) / sum(total.values()),
        "neverBilled": len(never),
        "billedLastMonth": sum(o["value"][-1] > 0 for o in clean),
        "flagText": FLAGS,
    }
    app = {"months": months, "logFrom": str(min(clean_date(v["Visit Date"]) for v in visits)),
           "logTo": str(max(clean_date(v["Visit Date"]) for v in visits)),
           "bdms": [{"code": b["BDM Code"], "name": b["Name"], "territory": b["Territory"]} for b in bdms],
           "outlets": clean, "audit": audit}
    rows = {"visits": [{"raw": v, "date": str(clean_date(v["Visit Date"])), "flags": flags.get(v["Visit ID"], [])}
                       for v in visits],
            "outlets": outlets}
    return app, rows


def write():
    app, rows = build()
    for name, obj in (("data.json", app), ("rows.json", rows)):
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        with open(OUT / name, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    return app


if __name__ == "__main__":
    a = write()
    print(f"{len(a['outlets'])} outlets, {a['audit']['all']['visits']} logged visits written to docs/")
