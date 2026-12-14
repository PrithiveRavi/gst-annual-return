"""Accounting registers (Tally / Busy / ERP columnar exports) -> IN_Books_Sales / IN_Books_ITC rows.
Same logic as the web tool (gst-web/src/engine/registers.ts): each ledger column is classified from its name
(tax head + rate + input/output, value ledger, or ignored), each voucher becomes one row per value ledger with
its share of the tax, debit / credit notes go to the sales or purchase side per voucher, Tally Educational-mode
dates are filled only where certain, blank GSTINs are filled from the same party's other vouchers."""
import io
import re
from datetime import date, datetime

LABEL = {"sales": "Sales register", "purchase": "Purchase register", "debit_note": "Debit note register", "credit_note": "Credit note register",
         "sales_return": "Sales return register", "purchase_return": "Purchase return register", "journal": "Journal register (GST)", "advance": "Advance receipt register"}
STD = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40]
GSTIN = re.compile(r"^[0-9]{2}[A-Z0-9]{13}$")


def reg_type(title, filename=""):
    t = f"{title} {filename}".lower()
    for rx, k in ((r"debit ?note", "debit_note"), (r"credit ?note", "credit_note"), (r"sales? ?return", "sales_return"), (r"purchase ?return", "purchase_return"),
                  (r"advance", "advance"), (r"journal", "journal"), (r"purchase", "purchase"), (r"sales?\b|sale register", "sales")):
        if re.search(rx, t):
            return k
    return None


def rate_in(s):
    m = re.search(r"@\s*([\d.]+)|([\d.]+)\s*%", s)
    try:
        return float(m[1] or m[2]) if m else None
    except ValueError:
        return None


def clean(x):
    return re.sub(r"\s+", " ", re.sub(r"_x000D_|[\t\r\n]+", " ", str(x if x is not None else ""))).strip()


def classify(name, j):
    n = clean(name)
    l = n.lower()
    if not l or re.match(r"^(gross total|total|round ?off|rounding|grand total|tds|tcs on|less ?:? ?tds|narration)", l) or re.search(r"\btds\b", l):
        return {"j": j, "name": n, "kind": "ignore"}
    hm = re.search(r"\b(igst|cgst|sgst|utgst|cess)\b", l) or re.search(r"(igst|cgst|sgst|utgst)", l)
    is_tax = hm and (re.match(r"^(input|output|in put|out put|rcm|gst|igst|cgst|sgst|utgst|cess)\b", l) or re.search(r"\b(input|output|payable|receivable|rcm|reverse)\b", l) or re.match(r"^(i|c|s|ut)gst", l))
    if hm and is_tax and not re.search(r"\b(sales?|purchases?)\b", l):
        head = "sgst" if hm[1] == "utgst" else hm[1]
        d = "rcm" if re.search("rcm|reverse", l) else "out" if re.search("output|payable", l) else "in" if re.search("input|receivable", l) else None
        return {"j": j, "name": n, "kind": "tax", "head": head, "dir": d, "rate": rate_in(l)}
    if re.match(r"^cess\b", l):
        return {"j": j, "name": n, "kind": "tax", "head": "cess", "dir": None, "rate": rate_in(l)}
    return {"j": j, "name": n, "kind": "value", "rate": rate_in(l),
            "sale": bool(re.search(r"\bsales?\b|\bsale\b|income|export|turnover|service charges? received|revenue", l)) and "promotion" not in l,
            "capital": bool(re.search(r"furniture|fitting|computer|laptop|\btab\b|car\b|cars\b|vehicle|machinery|machine\b|equipment|air ?condition|plant|fixed asset|building|mobile|printer|electrical installation", l)),
            "blocked": bool(re.search(r"\bcars?\b|motor ?vehicle|vehicle|food|beverage|catering|club|gift|staff welfare|health insurance|life insurance|beauty|membership", l)),
            "service": bool(re.search(r"charges|expense|courier|telephone|internet|transport|freight|fright|security|repair|maint|advertis|bank|insurance|forex|travel|hotel|rent|professional|legal|audit|consult|commission|software|service|promotion|printing|hire", l)),
            "exempt": bool(re.search(r"exempt|nil ?rated|non ?gst", l)), "export": bool(re.search(r"export|lut|sez", l))}


def num(x):
    if isinstance(x, (int, float)):
        return float(x)
    s = str(x or "").replace(",", "").replace("₹", "").strip()
    m = re.match(r"^\((.*)\)$", s)
    try:
        return -float(m[1]) if m else float(s or 0)
    except ValueError:
        return 0.0


def parse_register(data, filename, fy, period_of, forced=None, default_month="Mar"):
    """Returns dict(type, sales, itc, vouchers, warnings, grand) or None if no voucher register is found."""
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(data), data_only=True)
    for ws in wb.worksheets:
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        hr = None
        for i, r in enumerate(rows[:25]):
            low = [clean(c).lower() for c in r]
            if any(re.search(r"^date$|voucher date|invoice date", x) for x in low) and any(re.search("particulars|party|supplier|buyer|customer|ledger", x) for x in low) and any(re.search(r"vo?u?ch(er)? ?no|invoice no|bill no|doc(ument)? no", x) for x in low):
                hr = i
                break
        if hr is None:
            continue
        headers = [clean(c) for c in rows[hr]]
        title = " ".join(clean(r[0]) for r in rows[:hr] if r)
        typ = forced or reg_type(title) or reg_type(ws.title) or reg_type("", filename) or "sales"
        find = lambda rx: next((j for j, h in enumerate(headers) if re.search(rx, h.lower())), -1)
        cD, cP, cVt, cNo, cG = find(r"^date$|voucher date|invoice date"), find("particulars|party|supplier|buyer|customer"), find("voucher type|vch type"), find(r"vo?u?ch(er)? ?no|invoice no|bill no|doc(ument)? no"), find("gstin|gst no")
        fixed = {x for x in (cD, cP, cVt, cNo, cG, find("supplier invoice|ref(erence)? no|original invoice"), find("^narration$"), find("^buyer$|^supplier$|^party name$")) if x >= 0}
        cols = [{"j": j, "name": h, "kind": "ignore"} if j in fixed else classify(h, j) for j, h in enumerate(headers) if h]
        taxc, valc = [c for c in cols if c["kind"] == "tax"], [c for c in cols if c["kind"] == "value"]
        if not taxc and not valc:
            continue
        data_rows = rows[hr + 1:]
        cell = lambda r, j: r[j] if 0 <= j < len(r) else None
        known = [period_of(cell(r, cD)) for r in data_rows]
        educational = any(re.search("educational", str(cell(r, cD) or ""), re.I) for r in data_rows)

        def fill(i):
            if known[i]:
                return known[i][0], True, known[i][1] == fy
            a = i - 1
            while a >= 0 and not known[a]:
                a -= 1
            b = i + 1
            while b < len(known) and not known[b]:
                b += 1
            pa = known[a] if a >= 0 else None
            pb = known[b] if b < len(known) else None
            if pa and pb and pa == pb:
                return pa[0], True, pa[1] == fy
            p = pa or pb
            return (p[0] if p else default_month), False, (not p) or p[1] == fy
        pkey = lambda r: clean(cell(r, cP)).upper().rstrip(".,")
        party_g = {}
        for r in data_rows:
            g = clean(cell(r, cG)).upper()
            if GSTIN.match(g):
                party_g.setdefault(pkey(r), set()).add(g)
        out = {"type": typ, "title": title, "sales": [], "itc": [], "vouchers": 0, "warnings": [], "grand": None}
        missing = uncertain = filled = no_g = 0
        b2c, blocked = {}, {}
        read_total = 0.0
        for i, r in enumerate(data_rows):
            party = clean(cell(r, cP))
            if re.match(r"^(grand )?total$", party, re.I) or re.match(r"^grand total$", clean(cell(r, 0)), re.I):
                gt = next((j for j, h in enumerate(headers) if h.lower() == "gross total"), -1)
                if gt >= 0:
                    out["grand"] = num(cell(r, gt))
                continue
            vals = [(c, num(cell(r, c["j"]))) for c in valc if num(cell(r, c["j"]))]
            taxes = [(c, num(cell(r, c["j"]))) for c in taxc if num(cell(r, c["j"]))]
            if not vals and not taxes:
                continue
            out["vouchers"] += 1
            month, certain, fy_ok = fill(i)
            if not fy_ok:
                continue
            if not known[i]:
                missing += 1
                uncertain += 0 if certain else 1
            m_note = "" if known[i] or certain else " | month uncertain (no date)"
            g = clean(cell(r, cG)).upper()
            g_note = ""
            if not GSTIN.match(g):
                k = party_g.get(pkey(r))
                if k and len(k) == 1:
                    g, g_note = next(iter(k)), " | GSTIN taken from the same party's other vouchers"
                    filled += 1
                elif cG >= 0:
                    no_g += 1
            vno, vt = clean(cell(r, cNo)), clean(cell(r, cVt))
            out_tax = any(c["dir"] == "out" for c, _ in taxes)
            in_tax = any(c["dir"] in ("in", "rcm") for c, _ in taxes)
            sale_val = any(c.get("sale") for c, _ in vals)
            side = "sales" if out_tax or (sale_val and not in_tax) else "purchase" if in_tax or any(not c.get("sale") for c, _ in vals) else ("sales" if typ in ("sales", "credit_note", "sales_return", "advance") else "purchase")
            rcm = any(c["dir"] == "rcm" for c, _ in taxes)
            alloc = [{"c": c, "v": v, "tax": {"igst": 0.0, "cgst": 0.0, "sgst": 0.0, "cess": 0.0}} for c, v in vals]

            def match(t, x):
                if x.get("rate") is None or t.get("rate") is None:
                    return False
                return abs(x["rate"] - t["rate"]) < 0.01 if t["head"] == "igst" else abs(x["rate"] - 2 * t["rate"]) < 0.01
            for t, tv in taxes:
                tg = [a for a in alloc if match(t, a["c"])] or [a for a in alloc if a["c"].get("rate") is None] or alloc
                if not tg:
                    alloc.append({"c": {"j": -1, "name": "Tax only", "kind": "value"}, "v": 0.0, "tax": {"igst": 0.0, "cgst": 0.0, "sgst": 0.0, "cess": 0.0}})
                    alloc[-1]["tax"][t["head"]] += tv
                    continue
                base = sum(abs(a["v"]) for a in tg) or 1
                for a in tg:
                    a["tax"][t["head"]] += tv * abs(a["v"]) / base
            for a in alloc:
                tax = sum(a["tax"].values())
                read_total += a["v"] + tax
                c = a["c"]
                rate = c["rate"] if c.get("rate") is not None else (min(STD, key=lambda s: abs(s - abs(a["tax"]["igst"] + a["tax"]["cgst"] + a["tax"]["sgst"]) / abs(a["v"]) * 100)) if a["v"] else 0)
                av = {"taxable": abs(a["v"]), **{k: abs(v) for k, v in a["tax"].items()}}
                neg = a["v"] < 0 or tax < 0
                tag = f"{LABEL[typ]} | {c['name']}"
                if side == "sales":
                    taxed = tax != 0 or rate > 0
                    if typ in ("credit_note", "sales_return"):
                        code = ("DN_TAX" if taxed else "DN_NT") if neg else ("CN_TAX" if taxed else "CN_NT")
                    elif typ == "debit_note":
                        code = ("CN_TAX" if taxed else "CN_NT") if neg else ("DN_TAX" if taxed else "DN_NT")
                    elif typ == "advance":
                        code = "ADV"
                    elif neg:
                        code = "CN_TAX" if taxed else "CN_NT"
                    elif c.get("export"):
                        code = "EXP_WP" if a["tax"]["igst"] else "EXP_WOP"
                    elif not taxed:
                        code = ("NONGST" if re.search(r"non ?gst", c["name"], re.I) else "EXEMPT") if c.get("exempt") else "NIL"
                    else:
                        code = "B2B" if GSTIN.match(g) else "B2C"
                    if code == "B2C":
                        b2c[party] = b2c.get(party, 0) + av["taxable"]
                    out["sales"].append({"month": month, "code": code, "rate": rate, "ref": vno, **av, "remarks": f"{tag}{' | ' + vt if vt else ''}{' | ' + party if party else ''}{m_note}{g_note}"})
                else:
                    s = (-1 if neg else 1) * (-1 if typ in ("debit_note", "purchase_return") else 1)
                    if c.get("blocked") and tax:
                        blocked[c["name"]] = blocked.get(c["name"], 0) + s * tax
                    nature = ("RCM_REG" if GSTIN.match(g) else "RCM_URD") if rcm else "IMP_G" if re.search(r"import|bill of entry|\bboe\b|customs", c["name"], re.I) else "DOM"
                    out["itc"].append({"month": month, "nature": nature, "type": "Capital Goods" if c.get("capital") else "Input Services" if c.get("service") else "Inputs", "rate": rate,
                                       "elig": "BLK_17_5" if re.search(r"\bcars?\b|motor ?vehicle|vehicle", c["name"], re.I) else "ELIGIBLE", "claim": month,
                                       "gstin": g, "name": party, "inv_no": vno, **{k: s * v for k, v in av.items()},
                                       "remarks": f"{tag}{' | ' + vt if vt else ''}{' | check s.17(5)' if c.get('blocked') else ''}{m_note}{g_note}"})
        w = out["warnings"]
        if missing:
            w.append(f"{'Exported from Tally Educational mode, which hides dates: ' if educational else ''}{missing} vouchers have no date; {missing - uncertain} placed with certainty, {uncertain} put in the previous dated month and marked 'month uncertain'. Annual totals are exact.")
        if filled:
            w.append(f"{filled} vouchers had no GSTIN; taken from the same party's other vouchers.")
        if b2c:
            top = sorted(b2c.items(), key=lambda x: -x[1])[:6]
            w.append("Treated as B2C (customer GSTIN blank): " + ", ".join(f"{p} ({v:,.0f})" for p, v in top) + (f" and {len(b2c) - 6} more" if len(b2c) > 6 else ""))
        if no_g and out["itc"]:
            w.append(f"{no_g} purchase vouchers still have no supplier GSTIN.")
        if blocked:
            w.append("Possible blocked credit u/s 17(5): " + ", ".join(f"{k} (tax {v:,.0f})" for k, v in blocked.items()))
        if out["sales"] and out["itc"]:
            w.append(f"Both sides in this register: {len(out['itc'])} ITC rows, {len(out['sales'])} turnover rows (decided per voucher).")
        if out["grand"] is not None:
            w.append("Ties to Grand Total" if abs(out["grand"] - read_total) <= 1 else f"Grand Total {out['grand']:,.2f} vs read {read_total:,.2f} (round-off / TDS / ignored columns)")
        return out
    return None
