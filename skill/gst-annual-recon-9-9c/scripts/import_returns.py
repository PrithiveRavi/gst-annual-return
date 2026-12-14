#!/usr/bin/env python3
"""
Read GST portal downloads and working files into client_data.json (merging with what is there).

Usage:
    python import_returns.py <client_data.json> --fy 2025-26 FILE_OR_ZIP [FILE_OR_ZIP ...] [--dry-run]

Recognised (each file is identified from its content, ZIPs are opened, nested folders allowed):
  - GSTR-1 summary PDF            -> IN_GSTR1 rows for the month (replaces earlier GSTR-1 PDF/JSON rows of that month)
  - GSTR-3B PDF                   -> IN_GSTR3B[month] incl. 6.1 payment split and ARN date
  - GSTR-9 PDF (system drafted or filed) -> _portal9 (compared row by row in IN_Portal_GSTR9)
  - GSTR-1 / GSTR-3B portal JSON  -> as above
  - GSTR-2B portal Excel (monthly), or a consolidated 2B workbook (month-wise summary sheet and/or invoice list)
                                  -> IN_GSTR2B (+ invoices in _twoB for matching)
  - GSTR-7 TDS workbook           -> IN_EInv_EWB tds_* by month
  - Portal GSTR-9 Table 8A file (R9_8A_<GSTIN>.xlsx / .zip) -> _8a (8A_ovr in the template) + invoices
  - Tally / ERP registers (sales, purchase, debit / credit note, sales / purchase return, journal, advance receipt;
    .xlsx or .xls with ledger-wise columns) -> IN_Books_Sales / IN_Books_ITC (rows of the same register type replaced)
Prints one line per file (what was read, warnings). Same logic as the web tool (gst-web/src/engine/smart.ts, pdfparse.ts).
"""
import argparse
import io
import json
import re
import sys
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path

MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"]
MNAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
NUM = re.compile(r"^\(?-?[\d,]*\d(\.\d+)?\)?$")
STD = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40]


def fy_month(m0):
    return MONTHS[(m0 + 9) % 12]


def to_n(s):
    if isinstance(s, (int, float)):
        return float(s)
    s = str(s or "").strip()
    neg = (s.startswith("(") and s.endswith(")")) or s.startswith("-")
    try:
        v = float(re.sub(r"[(),\s₹-]", "", s) or 0)
    except ValueError:
        return 0.0
    return -v if neg else v


def period_of(v):
    """(month key, 'YYYY-YY') from a date-like value, or None."""
    if v in (None, ""):
        return None
    y, m0 = 0, -1
    if isinstance(v, (datetime, date)):
        y, m0 = v.year, v.month - 1
    elif isinstance(v, (int, float)):
        if not 20000 < v < 80000:
            return None
        d = datetime(1899, 12, 30) + timedelta(days=float(v))
        y, m0 = d.year, d.month - 1
    else:
        s = str(v).strip()
        m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
        if m:
            y, m0 = int(m[1]), int(m[2]) - 1
        elif (m := re.match(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$", s)):
            y, m0 = int(m[3]), int(m[2]) - 1
        elif (m := re.match(r"^(\d{1,2})[-\s]([A-Za-z]{3,})[-\s,]*(\d{2,4})$", s)):
            y, m0 = int(m[3]), next((i for i, x in enumerate(MNAMES) if x.startswith(m[2].lower()[:3])), -1)
        elif (m := re.match(r"^([A-Za-z]{3,})\.?\s*['’\-\s,]\s*(\d{2,4})$", s)):
            y, m0 = int(m[2]), next((i for i, x in enumerate(MNAMES) if x.startswith(m[1].lower()[:3])), -1)
        elif (m := re.match(r"^(\d{2})(\d{4})$", s)):
            m0, y = int(m[1]) - 1, int(m[2])
        else:
            return None
    if m0 < 0 or m0 > 11 or not y:
        return None
    if y < 100:
        y += 2000
    fs = y if m0 >= 3 else y - 1
    return fy_month(m0), f"{fs}-{(fs + 1) % 100:02d}"


# ---------------------------------------------------------------- PDF text with positions
class Line:
    def __init__(self, page, y):
        self.page, self.y, self.items, self.text = page, y, [], ""


def pdf_lines(data):
    import pdfplumber
    out = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for pi, page in enumerate(pdf.pages):
            # drop rotated watermark characters ("FILED", "SYSTEM COMPUTED") before forming words
            page = page.filter(lambda o: o.get("object_type") != "char" or (o.get("upright", True) and abs(o["matrix"][1]) < 0.01 and abs(o["matrix"][2]) < 0.01))
            words = [w for w in page.extract_words(keep_blank_chars=False, use_text_flow=False) if w["text"].strip()]
            words.sort(key=lambda w: (round(w["top"], 1), w["x0"]))
            cur = None
            for w in words:
                if cur is None or abs(cur.y - w["top"]) > 2.5:
                    cur = Line(pi + 1, w["top"])
                    out.append(cur)
                cur.items.append({"x": w["x0"], "r": w["x1"], "s": w["text"].strip()})
    for l in out:
        l.items.sort(key=lambda i: i["x"])
        l.text = re.sub(r"\s+", " ", " ".join(i["s"] for i in l.items))
    return out


def period_hdr(lines):
    fy, month, arn, gstin = "", None, "", ""
    for l in lines[:40]:
        t = l.text
        if (m := re.search(r"(?:Financial )?Year\s+(20\d{2}-\d{2})", t, re.I)):
            fy = m[1]
        if (m := re.search(r"(?:Tax )?Period\s+([A-Za-z]+)", t, re.I)) and m[1].lower() in MNAMES:
            month = fy_month(MNAMES.index(m[1].lower()))
        if (m := re.search(r"(?:ARN date|Date of ARN)\s+(\d{2})/(\d{2})/(\d{4})", t, re.I)):
            arn = f"{m[3]}-{m[2]}-{m[1]}"
        if (m := re.search(r"\b(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9])\b", t)) and not gstin:
            gstin = m[1]
    return fy, month, arn, gstin


def tokens(l):
    return [None if i["s"] == "-" else to_n(i["s"]) for i in l.items if NUM.match(i["s"]) or i["s"] == "-"]


def parse_gstr3b_pdf(lines):
    fy, month, arn, gstin = period_hdr(lines)
    v, warn, seen = {}, [], set()
    sec = sub = pay = ""

    def put(pre, keys, t):
        for k, x in zip(keys, t):
            if k and x is not None:
                v[f"{pre}_{k}"] = v.get(f"{pre}_{k}", 0) + x
    for l in lines:
        t = l.text
        if re.match(r"^3\.1 Details of Outward", t, re.I): sec = "31"; continue
        if re.match(r"^3\.1\.1 Details", t, re.I): sec = "311"; continue
        if re.match(r"^3\.2 ", t): sec = "32"; continue
        if re.match(r"^4\.? Eligible ITC", t, re.I): sec, sub = "4", ""; continue
        if re.match(r"^5 Values of exempt", t, re.I): sec = "5"; continue
        if re.match(r"^5\.1 Interest", t, re.I): sec = "51"; continue
        if re.match(r"^6\.1 Payment of tax", t, re.I): sec = "61"; continue
        if re.match(r"^Breakup of tax liability", t, re.I): sec = "brk"; continue
        tk = tokens(l)
        if sec == "31" and (m := re.match(r"^\((a|b|c ?|d|e)\)", t)) and tk:
            r = m[1].strip()
            mp = {"a": ("31a", ["taxable", "igst", "cgst", "sgst", "cess"]), "b": ("31b", ["taxable", "igst", "", "", "cess"]), "c": ("31c", ["taxable"]),
                  "d": ("31d", ["taxable", "igst", "cgst", "sgst", "cess"]), "e": ("31e", ["taxable"])}[r]
            put(mp[0], mp[1], tk); seen.add("31" + r)
        elif sec == "311" and tk:
            if re.match(r"^\(i\)", t): put("311i", ["taxable", "igst", "cgst", "sgst", "cess"], tk)
            elif re.match(r"^\(ii\)", t): put("311ii", ["taxable"], tk)
        elif sec == "4":
            if re.match(r"^A\. ITC Available", t, re.I): sub = "A"; continue
            if re.match(r"^B\. ITC Reversed", t, re.I): sub = "B"; continue
            if re.match(r"^C\. Net ITC", t, re.I): sub = "C"; continue
            if re.match(r"^\(?D\)? Other Details", t, re.I) or re.match(r"^D\. Ineligible", t, re.I): sub = "D"; continue
            if (m := re.match(r"^\((\d)\)", t)) and len(tk) >= 4:
                n, h = m[1], ["igst", "cgst", "sgst", "cess"]
                if sub == "A": put(f"4a{n}", ["igst", "", "", "cess"] if n in "12" else h, tk[-4:]); seen.add("4A" + n)
                elif sub == "B": put(f"4b{n}", h, tk[-4:])
                elif sub == "D": put(f"4d{n}", h, tk[-4:])
        elif sec == "61":
            if re.match(r"^\(A\) Other than reverse charge", t, re.I): pay = "A"; continue
            if re.match(r"^\(B\) Reverse charge", t, re.I): pay = "B"; continue
            if (m := re.match(r"^(Integrated|Central|State/ ?UT|Cess)\b", t)) and len(tk) >= 8 and pay:
                p0 = {"Integrated": "pigst", "Central": "pcgst", "State/UT": "psgst", "Cess": "pcess"}[m[1].replace(" ", "")]
                tk = tk + [None] * (10 - len(tk))
                _, adj, net, iI, iC, iS, iX, cash, intr, lf = tk[:10]

                def add(k, x):
                    if x:
                        v[f"{p0}_{k}"] = v.get(f"{p0}_{k}", 0) + x
                add("payable", net)
                if pay == "A":
                    if p0 == "pigst": add("itc_igst", iI); add("itc_cgst", iC); add("itc_sgst", iS)
                    if p0 == "pcgst": add("itc_igst", iI); add("itc_cgst", iC)
                    if p0 == "psgst": add("itc_igst", iI); add("itc_sgst", iS)
                    if p0 == "pcess": add("itc_cess", iX)
                add("cash", cash)
                if intr: v["oth_interest"] = v.get("oth_interest", 0) + intr
                if lf: v["oth_latefee"] = v.get("oth_latefee", 0) + lf
                seen.add("61" + pay + p0)
                if adj: warn.append(f"6.1 {m[1]} tax: negative liability {adj} adjusted; net payable used.")
    if arn:
        v["oth_filed_on"] = arn
    for k in ("31a", "4A5", "61Apigst"):
        if k not in seen:
            warn.append(f"Section {k} not found - check the layout and figures.")
    return {"kind": "gstr3b", "fy": fy, "month": month, "gstin": gstin, "vals": v, "warnings": warn}


def header_cols(l):
    items = l.items
    if not any(i["s"] == "Value" for i in items) or not any(i["s"] == "Integrated" for i in items):
        return None

    def group_end(rx):
        i0 = next(k for k, i in enumerate(items) if re.match(rx, i["s"]))
        j = i0
        while j + 1 < len(items) and not re.match(r"^(Value|Integrated|Central|State/.*|Cess.*|Description|No\.|Document)$", items[j + 1]["s"]):
            j += 1
        return items[j]["r"]
    try:
        return [("value", group_end(r"^Value$")), ("igst", group_end(r"^Integrated$")), ("cgst", group_end(r"^Central$")), ("sgst", group_end(r"^State/")), ("cess", group_end(r"^Cess"))]
    except StopIteration:
        return None


def row_vals(l, cols, maxd=45):
    o = {}
    for it in l.items:
        if not NUM.match(it["s"]) or it["x"] < cols[0][1] - 120:
            continue
        best = min(cols, key=lambda c: abs(c[1] - it["r"]))
        if abs(best[1] - it["r"]) < maxd:
            o[best[0]] = to_n(it["s"])
    return o


def rate_of(v):
    if not v.get("value"):
        return None
    r = (v.get("igst", 0) + v.get("cgst", 0) + v.get("sgst", 0)) / v["value"] * 100
    return next((x for x in STD if abs(x - r) < 0.05), None)


def parse_gstr1_pdf(lines):
    fy, month, _, gstin = period_hdr(lines)
    rows, warn = [], []
    cols, sec, sub, total = None, "", "", None

    def push(code, v, sign=1, note=""):
        if not any(v.get(k) for k in ("value", "igst", "cgst", "sgst", "cess")):
            return
        f = (lambda x: x or 0) if sign == 0 else (lambda x: sign * abs(x or 0))
        rows.append({"month": month or "Apr", "code": code, "rate": rate_of(v), "ref": f"GSTR-1 PDF {sec} {note}".strip(),
                     "taxable": f(v.get("value")), "igst": f(v.get("igst")), "cgst": f(v.get("cgst")), "sgst": f(v.get("sgst")), "cess": f(v.get("cess"))})

    def net(v, up, dn):
        s = v.get("value", 0) + v.get("igst", 0) + v.get("cgst", 0) + v.get("sgst", 0)
        if s > 0: push(up, v)
        elif s < 0: push(dn, v)
    for l in lines:
        t = l.text
        h = header_cols(l)
        if h:
            cols = h
            continue
        if (m := re.match(r"^(4A|4B|5|6A|6B|6C|7|8|9A|9B|9C|10|11A\(1\)|11B\(1\)|11A|11B|12|13|14A|14|15A \((I|II)\)|15)\s*[-–]", t)):
            sec, sub = m[1], t
            continue
        if re.match(r"^Total Liability", t, re.I) and cols:
            v = row_vals(l, cols)
            total = [v.get(k, 0) for k in ("value", "igst", "cgst", "sgst", "cess")]
            continue
        if not cols:
            continue
        v = row_vals(l, cols)
        is_total = re.match(r"^Total\b", t) and "Net off" not in t
        has = lambda rx: re.search(rx, t)
        if sec == "4A" and is_total: push("B2B", v)
        elif sec == "4B" and is_total: push("RCM_OUT", v)
        elif sec == "5" and is_total: push("B2C", v)
        elif sec == "6A":
            if has(r"^- EXPWP"): push("EXP_WP", v)
            elif has(r"^- EXPWOP"): push("EXP_WOP", v)
        elif sec == "6B":
            if has(r"^- SEZWP"): push("SEZ_WP", v)
            elif has(r"^- SEZWOP"): push("SEZ_WOP", v)
        elif sec == "6C" and is_total: push("DEEMED", v)
        elif sec == "7" and is_total: push("B2C", v)
        elif sec == "8":
            if has(r"^- Nil"): push("NIL", v)
            elif has(r"^- Exempted"): push("EXEMPT", v)
            elif has(r"^- Non-GST"): push("NONGST", v)
        elif sec == "9A":
            if re.search("Export|SEZ", sub):
                if has(r"^- (EXPWP|SEZWP)"): net(v, "AMD_TAX_UP", "AMD_TAX_DN")
                elif has(r"^- (EXPWOP|SEZWOP)"): net(v, "AMD_NT_UP", "AMD_NT_DN")
            elif has(r"^Net differential"):
                rc = "Reverse charge" in sub
                net(v, "AMD_NT_UP" if rc else "AMD_TAX_UP", "AMD_NT_DN" if rc else "AMD_TAX_DN")
        elif sec == "9B":
            if has(r"Credit / Debit notes issued .*B2B Reverse charge"): sub = "RC"
            elif has(r"Credit / Debit notes issued .*SEZWP/SEZWOP"): sub = "SEZ"
            elif has(r"Credit / Debit notes issued"): sub = "TAX"
            if has(r"Net Total \(Debit notes"):
                tax = v.get("igst", 0) + v.get("cgst", 0) + v.get("sgst", 0)
                nt = sub == "RC" or (sub == "SEZ" and not tax)
                net(v, "DN_NT" if nt else "DN_TAX", "CN_NT" if nt else "CN_TAX")
            if has(r"^- (B2CL|EXPWP)"): net(v, "DN_TAX", "CN_TAX")
            elif has(r"^- EXPWOP"): net(v, "DN_NT", "CN_NT")
        elif sec == "9C" and has(r"^Net Differential amount"):
            tax = v.get("igst", 0) + v.get("cgst", 0) + v.get("sgst", 0)
            net(v, "AMD_TAX_UP" if tax else "AMD_NT_UP", "AMD_TAX_DN" if tax else "AMD_NT_DN")
        elif sec == "10" and has(r"^Net differential"): net(v, "AMD_TAX_UP", "AMD_TAX_DN")
        elif sec == "11A(1)" and is_total: push("ADV", v)
        elif sec == "11B(1)" and is_total: push("ADV", v, -1, "(adjusted)")
        elif sec == "11A" and is_total and "Amended" not in t: push("ADV", v, 0, "(amendment)")
        elif sec == "11B" and is_total and "Amended" not in t: push("ADV", {k: -x for k, x in v.items()}, 0, "(amendment)")
        elif sec == "14" and has(r"^\(b\) Liable to pay tax u/s 9\(5\)"): push("ECO95_SUP", v)
        elif sec == "15" and is_total: push("ECO95_OP", v)
    if not cols:
        warn.append("Column headings not found - not a GSTR-1 summary PDF?")
    if total:
        neg = {"CN_TAX", "AMD_TAX_DN"}
        zero = {"RCM_OUT", "EXP_WOP", "SEZ_WOP", "NIL", "EXEMPT", "NONGST", "CN_NT", "DN_NT", "ECO95_SUP", "AMD_NT_UP", "AMD_NT_DN"}
        tax = sum((0 if r["code"] in zero else -1 if r["code"] in neg else 1) * (r["igst"] + r["cgst"] + r["sgst"] + r["cess"]) for r in rows)
        if abs(tax - sum(total[1:])) > 1:
            warn.append(f"Tax read {tax:.2f} differs from the PDF Total Liability {sum(total[1:]):.2f}.")
    warn.append("GSTR-1 PDF has no HSN detail; use GSTR-1 JSON or books for Table 17.")
    return {"kind": "gstr1", "fy": fy, "month": month, "gstin": gstin, "rows": rows, "warnings": warn}


def parse_gstr9_pdf(lines):
    fy, _, _, gstin = period_hdr(lines)
    for l in lines[:20]:
        if (m := re.search(r"Financial Year\s+(20\d{2}-\d{2})", l.text, re.I)):
            fy = m[1]
    draft = any(re.search(r"System Drafted|For Reference only", l.text, re.I) for l in lines[:12])
    rows, t9, warn = {}, {}, []
    table, cols, last = "", [], ""
    T9 = {"A": "9_igst", "B": "9_cgst", "C": "9_sgst", "D": "9_cess", "E": "9_int", "F": "9_lf", "G": "9_pen", "H": "9_oth"}

    def anchor(l, rx, after=None):
        for i, it in enumerate(l.items):
            if re.match(rx, it["s"]):
                if after:
                    nxt = next((x for x in l.items[i + 1:] if re.match(after, x["s"])), None)
                    return nxt["r"] if nxt else it["r"]
                return it["r"]
        return None
    for li, l in enumerate(lines):
        t = l.text
        if (m := re.match(r"^(4|5|6|7|8|10|11|12|13|14|15|16|17|18|19)\s+(Details|Other|Supplies|Reversal|ITC|Differential|Particulars|Information|HSN|Late)", t)):
            table = m[1]
            continue
        if re.match(r"^9\s+Description", t) or re.match(r"^Pt\.?\s*IV", t):
            table = "9"
        if re.search(r"\bCentral", t) and "Integrated" in t:
            if table != "9":
                prev = lines[li - 1].items if li else []
                pool = prev + l.items
                val = next((x for x in pool if x["s"].startswith("Value")), None) or next((x for x in pool if x["s"] == "Taxable"), None)
                cols = ([("taxable", val["r"])] if val else []) + [(n, r) for n, r in [("cgst", anchor(l, r"^Central")), ("sgst", anchor(l, r"^State", r"UT") or anchor(l, r"^State")), ("igst", anchor(l, r"^Integrated")), ("cess", anchor(l, r"^Cess"))] if r]
            else:
                block = [x for ln in lines[max(0, li - 4): li + 1] for x in ln.items]
                pay = next((x for x in block if x["s"].startswith("Payable") and x["x"] < 300), None)
                cash = next((x for x in block if x["s"].startswith("Cash") or x["s"].endswith("Cash(₹)")), None)
                paid = sorted([x for x in block if x["s"].startswith("Paid") and x["x"] > 550], key=lambda x: x["x"])
                cols = [("payable", pay["r"] if pay else 226), ("cash", cash["r"] if cash else 316), ("c", anchor(l, r"^Central", r"^Tax") or 389),
                        ("s", anchor(l, r"^State", r"UT") or 478), ("i", anchor(l, r"^Integrated") or 550), ("x", anchor(l, r"^Cess") or 594),
                        ("total", paid[0]["r"] if paid else 684), ("diff", paid[-1]["r"] if paid else 797)]
            continue
        if not table or not cols:
            continue
        first = l.items[0] if l.items else None
        key_m = first and first["x"] < 75 and re.match(r"^([A-O]\d?)$", first["s"])
        type_it = next((x for x in l.items if x["s"] in ("Inputs", "Capital", "Input") and 380 < x["x"] < 480), None)
        if not key_m and not type_it:
            continue
        vals = {}
        for it in l.items:
            if it is first or not NUM.match(it["s"]):
                continue
            best = min(cols, key=lambda c: abs(c[1] - it["r"]))
            if abs(best[1] - it["r"]) < 40:
                vals[best[0]] = to_n(it["s"])
        if key_m:
            last = key_m[1]
        if not vals:
            continue
        if table == "9":
            if last in T9:
                t9[T9[last]] = {k: vals.get(k, 0) for k in ("payable", "cash", "c", "s", "i", "x")}
            continue
        typ = {"Inputs": "Inputs", "Capital": "Capital Goods", "Input": "Input Services"}.get(type_it["s"]) if type_it else ""
        rows[f"{table}{last}" + (f"_{typ}" if typ else "")] = vals
    if not rows:
        warn.append("No GSTR-9 rows read.")
    if draft:
        warn.append("System-drafted GSTR-9: Part II from GSTR-1, 6A from 3B, Table 9 from 3B 6.1.")
    return {"kind": "gstr9", "draft": draft, "fy": fy, "gstin": gstin, "rows": rows, "t9": t9, "warnings": warn}


# ---------------------------------------------------------------- JSON
def parse_gstr1_json(j):
    p = period_of(j.get("fp") or j.get("ret_period") or "")
    month = p[0] if p else None
    acc, warn = {}, []

    def put(code, it, sign=1):
        rate = to_n(it.get("rt", 0))
        r = acc.setdefault((code, rate), {"month": month or "Apr", "code": code, "rate": rate, "ref": "GSTR-1 JSON", "taxable": 0, "igst": 0, "cgst": 0, "sgst": 0, "cess": 0})
        r["taxable"] += sign * to_n(it.get("txval", it.get("ad_amt", 0)))
        for k, f in (("igst", "iamt"), ("cgst", "camt"), ("sgst", "samt"), ("cess", "csamt")):
            r[k] += sign * to_n(it.get(f, 0))
    items = lambda inv: [x.get("itm_det", x) for x in inv.get("itms", [])]
    for p_ in j.get("b2b", []):
        for inv in p_.get("inv", []):
            t = inv.get("inv_typ", "R")
            code = "RCM_OUT" if inv.get("rchrg") == "Y" else {"SEWP": "SEZ_WP", "SEWOP": "SEZ_WOP", "DE": "DEEMED"}.get(t, "B2B")
            for it in items(inv): put(code, it)
    for p_ in j.get("b2cl", []):
        for inv in p_.get("inv", []):
            for it in items(inv): put("B2C", it)
    for it in j.get("b2cs", []): put("B2C", it)
    for e in j.get("exp", []):
        for inv in e.get("inv", []):
            for it in inv.get("itms", []): put("EXP_WOP" if e.get("exp_typ") == "WOPAY" else "EXP_WP", it)
    for p_ in j.get("cdnr", []):
        for nt in p_.get("nt", []):
            for it in items(nt): put("DN_TAX" if nt.get("ntty") == "D" else "CN_TAX", it)
    for nt in j.get("cdnur", []):
        for it in items(nt): put("DN_TAX" if nt.get("ntty") == "D" else "CN_TAX", it)
    for a in j.get("at", []):
        for it in a.get("itms", []): put("ADV", it)
    for a in j.get("txpd", []):
        for it in a.get("itms", []): put("ADV", it, -1)
    for n in (j.get("nil") or {}).get("inv", []):
        if to_n(n.get("expt_amt")): put("EXEMPT", {"txval": n["expt_amt"], "rt": 0})
        if to_n(n.get("nil_amt")): put("NIL", {"txval": n["nil_amt"], "rt": 0})
        if to_n(n.get("ngsup_amt")): put("NONGST", {"txval": n["ngsup_amt"], "rt": 0})
    amd = [k for k in ("b2ba", "b2cla", "b2csa", "cdnra", "cdnura", "expa", "ata", "txpda") if j.get(k)]
    if amd:
        warn.append(f"Amendment sections present ({', '.join(amd)}) - enter their net effect as AMD_* rows.")
    hsn = []
    hd = (j.get("hsn") or {}).get("data") or ((j.get("hsn") or {}).get("hsn_b2b", []) + (j.get("hsn") or {}).get("hsn_b2c", []))
    for h in hd:
        hsn.append({"hsn": str(h.get("hsn_sc", "")), "desc": h.get("desc", ""), "uqc": h.get("uqc", "OTH"), "qty": to_n(h.get("qty")), "taxable": to_n(h.get("txval")), "rate": to_n(h.get("rt")),
                    "igst": to_n(h.get("iamt")), "cgst": to_n(h.get("camt")), "sgst": to_n(h.get("samt")), "cess": to_n(h.get("csamt")), "conc": "No"})
    return {"kind": "gstr1", "fy": p[1] if p else "", "month": month, "rows": list(acc.values()), "hsn": hsn, "warnings": warn}


def parse_gstr3b_json(j):
    p = period_of(j.get("ret_period") or j.get("fp") or "")
    v, warn = {}, []

    def put(pre, o, keys):
        m = {"taxable": "txval", "igst": "iamt", "cgst": "camt", "sgst": "samt", "cess": "csamt"}
        for k in keys:
            if o and m[k] in o:
                v[f"{pre}_{k}"] = to_n(o[m[k]])
    s = j.get("sup_details", {})
    put("31a", s.get("osup_det"), ["taxable", "igst", "cgst", "sgst", "cess"])
    put("31b", s.get("osup_zero"), ["taxable", "igst", "cess"])
    put("31c", s.get("osup_nil_exmp"), ["taxable"])
    put("31d", s.get("isup_rev"), ["taxable", "igst", "cgst", "sgst", "cess"])
    put("31e", s.get("osup_nongst"), ["taxable"])
    eco = j.get("eco_dtls", {})
    put("311i", eco.get("eco_sup"), ["taxable", "igst", "cgst", "sgst", "cess"])
    put("311ii", eco.get("eco_reg_sup"), ["taxable"])
    avl = {"IMPG": "4a1", "IMPS": "4a2", "ISRC": "4a3", "ISD": "4a4", "OTH": "4a5"}
    itc = j.get("itc_elg", {})
    for r in itc.get("itc_avl", []):
        if r.get("ty") in avl:
            put(avl[r["ty"]], r, ["igst", "cess"] if r["ty"] in ("IMPG", "IMPS") else ["igst", "cgst", "sgst", "cess"])
    for r in itc.get("itc_rev", []):
        put("4b1" if r.get("ty") == "RUL" else "4b2", r, ["igst", "cgst", "sgst", "cess"])
    for i, r in enumerate(itc.get("itc_inelg", [])):
        put("4d1" if i == 0 else "4d2", r, ["igst", "cgst", "sgst", "cess"])
    tp = j.get("tx_pmt")
    if tp:
        cash = (tp.get("pdcash") or [{}])[0]
        it = tp.get("pditc") or {}
        for h, k in (("igst", "pigst"), ("cgst", "pcgst"), ("sgst", "psgst"), ("cess", "pcess")):
            v[f"{k}_payable"] = sum(to_n((r.get(h) or {}).get("tx")) for r in tp.get("tx_py", []))
        v.update({"pigst_itc_igst": to_n(it.get("i_pdi")), "pigst_itc_cgst": to_n(it.get("i_pdc")), "pigst_itc_sgst": to_n(it.get("i_pds")), "pigst_cash": to_n(cash.get("ipd")),
                  "pcgst_itc_igst": to_n(it.get("c_pdi")), "pcgst_itc_cgst": to_n(it.get("c_pdc")), "pcgst_cash": to_n(cash.get("cpd")),
                  "psgst_itc_igst": to_n(it.get("s_pdi")), "psgst_itc_sgst": to_n(it.get("s_pds")), "psgst_cash": to_n(cash.get("spd")),
                  "pcess_itc_cess": to_n(it.get("cs_pdcs")), "pcess_cash": to_n(cash.get("cspd")),
                  "oth_interest": sum(to_n(cash.get(k)) for k in ("i_intrpd", "c_intrpd", "s_intrpd", "cs_intrpd")),
                  "oth_latefee": to_n(cash.get("c_lfeepd")) + to_n(cash.get("s_lfeepd"))})
    else:
        warn.append("No payment block (tx_pmt) - enter Table 6.1 and filing date.")
    return {"kind": "gstr3b", "fy": p[1] if p else "", "month": p[0] if p else None, "vals": v, "warnings": warn}


# ---------------------------------------------------------------- Excel helpers
def sheet_rows(ws):
    return [list(r) for r in ws.iter_rows(values_only=True)]


def table_of(rows):
    """Header row = row with most text cells in the first 30; merged with the row above when that is also a header."""
    txt = lambda c: re.sub(r"\s+", " ", c).strip() if isinstance(c, str) and c.strip() and not re.match(r"^-?[\d.,]+$", c.strip()) else ""
    best, score = 0, -1
    for i, r in enumerate(rows[:30]):
        n = sum(1 for c in r if txt(c))
        if n > score:
            best, score = i, n
    cur = rows[best] if rows else []
    prev = rows[best - 1] if best > 0 else []
    use_prev = sum(1 for c in prev if txt(c)) >= 2
    heads, carry = [], ""
    for j, h in enumerate(cur):
        p = txt(prev[j]) if use_prev and j < len(prev) else ""
        if p:
            carry = p
        elif not txt(h):
            carry = ""
        own = txt(h)
        full = (f"{p} {own}" if p and own else own if not use_prev else (f"{carry} {own}" if own and carry else own or p))
        heads.append((full or f"col{j}").lower())
    return heads, [r for r in rows[best + 1:] if any(c not in (None, "") for c in r)]


def col(heads, *rxs):
    for rx in rxs:
        for j, h in enumerate(heads):
            if re.search(rx, h):
                return j
    return -1


def g(r, j):
    return r[j] if 0 <= j < len(r) else None


def consolidated_2b(wb, fy):
    grid, inv, warn = {}, {}, []
    other, summary, details = 0, "", []
    add = lambda m, k, v: grid.setdefault(m, {}).__setitem__(k, grid.get(m, {}).get(k, 0) + v)
    tables = [(ws.title, *table_of(sheet_rows(ws))) for ws in wb.worksheets]
    for name, h, rows in tables:
        cM, cT, cI, cC, cS, cX = col(h, r"^months?\b", r"^period", r"tax period", r"return period"), col(h, "taxable"), col(h, r"^igst", "integrated"), col(h, r"^cgst", "central"), col(h, r"^s/?ut ?gst", r"^sgst", "state"), col(h, "cess")
        if cM < 0 or cI < 0 or col(h, "gstin") >= 0:
            continue
        used = 0
        for r in rows:
            p = period_of(g(r, cM))
            if not p:
                continue
            if p[1] != fy:
                other += 1
                continue
            used += 1
            for k, c in (("taxable", cT), ("igst", cI), ("cgst", cC), ("sgst", cS), ("cess", cX)):
                if c >= 0:
                    add(p[0], f"b2b_{k}", to_n(g(r, c)))
        if used:
            summary = name
            break
    for name, h, rows in tables:
        cG, cTx = col(h, "gstin of supplier", "supplier gstin", r"^gstin$"), col(h, "taxable")
        if cG < 0 or cTx < 0:
            continue
        cN, cNo, cD = col(h, "trade", "legal name", "supplier name"), col(h, "invoice number", "invoice no", "note number", "note no", "document number"), col(h, "invoice date", "note date", "document date", r"^date")
        cP, cI, cC, cS, cX = col(h, r"gstr-1.*period", "filing period", r"^period", "tax period"), col(h, "integrated tax", r"^igst"), col(h, "central tax", r"^cgst"), col(h, r"state/ut tax", "state tax", r"^sgst"), col(h, r"^cess")
        cR, cA, cNT = col(h, "reverse charge"), col(h, "itc availability", "eligibility"), col(h, "note type")
        is_note = cNT >= 0 or re.search("credit|cdn|note", name, re.I)
        n = 0
        for r in rows:
            gst = str(g(r, cG) or "").strip().upper()
            if not re.match(r"^[0-9]{2}[A-Z0-9]{13}$", gst):
                continue
            p = period_of(g(r, cP)) or period_of(g(r, cD))
            if not p:
                continue
            sign = -1 if is_note and not re.search("debit", str(g(r, cNT) or "credit"), re.I) else 1
            doc = {"gstin": gst, "name": str(g(r, cN) or ""), "inv_no": str(g(r, cNo) or ""), "date": str(g(r, cD) or ""), "taxable": sign * to_n(g(r, cTx)),
                   "igst": sign * to_n(g(r, cI)), "cgst": sign * to_n(g(r, cC)), "sgst": sign * to_n(g(r, cS)), "cess": sign * to_n(g(r, cX)),
                   "section": "B2B-CDNR" if is_note else "B2B", "rcm": bool(re.match("^y", str(g(r, cR) or ""), re.I)), "available": not re.match("^no", str(g(r, cA) or "yes"), re.I)}
            if p[1] != fy:
                other += 1
                continue
            inv.setdefault(p[0], []).append(doc)
            n += 1
            if not summary:
                k = "na" if not doc["available"] else "rcm" if doc["rcm"] else "cdnr" if is_note else "b2b"
                if k != "na":
                    add(p[0], f"{k}_taxable", doc["taxable"])
                for hh in ("igst", "cgst", "sgst", "cess"):
                    add(p[0], f"{k}_{hh}", doc[hh])
        if n:
            details.append(f"{name} ({n})")
    if other:
        warn.append(f"{other} rows of another FY left out.")
    return grid, inv, summary, details, warn


def portal_2b(wb):
    month, warn = None, []
    for ws in wb.worksheets[:3]:
        for row in ws.iter_rows(values_only=True):
            for c in row:
                if month or not isinstance(c, str):
                    continue
                if (m := re.search(r"(january|february|march|april|may|june|july|august|september|october|november|december)\s*[-,]?\s*(\d{4})", c, re.I)):
                    month = fy_month(MNAMES.index(m[1].lower()))
            if month:
                break
    grid, inv = {}, []
    add = lambda k, v: grid.__setitem__(k, grid.get(k, 0) + v)
    kinds = {"B2B": "b2b", "B2B-CDNR": "cdnr", "ISD": "isd", "IMPG": "impg", "IMPGSEZ": "impgsez", "ECO": "b2b"}
    for ws in wb.worksheets:
        kind = kinds.get(ws.title.upper().replace(" ", ""))
        if not kind:
            continue
        rows = sheet_rows(ws)
        hr = next((i for i, r in enumerate(rows[:15]) if any(isinstance(c, str) and re.search("gstin of|taxable value|reference date|port code", c, re.I) for c in r)), None)
        if hr is None:
            warn.append(f"{ws.title}: header not found")
            continue
        head = [f"{a or ''} {b if isinstance(b, str) else ''}".lower() for a, b in zip(rows[hr] + [None] * 40, (rows[hr + 1] if hr + 1 < len(rows) else []) + [None] * 40)][:40]
        sub = any(isinstance(c, str) and re.search("integrated|central", c, re.I) for c in (rows[hr + 1] if hr + 1 < len(rows) else []))
        f = lambda rx: next((j for j, x in enumerate(head) if re.search(rx, x)), -1)
        cT, cI, cC, cS, cX, cR, cA, cNT = f("taxable value"), f("integrated tax"), f("central tax"), f("state/ut tax|state tax"), f("cess"), f("reverse charge"), f("itc availability|eligibility of itc"), f("note type")
        for r in rows[hr + (2 if sub else 1):]:
            vals = [to_n(g(r, c)) for c in (cT, cI, cC, cS, cX)]
            if not any(vals[:4]):
                continue
            avail = not re.match("^no", str(g(r, cA) or "yes"), re.I)
            rcm = bool(re.match("^y", str(g(r, cR) or ""), re.I))
            sign = -1 if kind == "cdnr" and not re.search("debit", str(g(r, cNT) or "credit"), re.I) else 1
            t, i_, c_, s_, x_ = [sign * v for v in vals]
            if kind in ("impg", "impgsez"):
                add(f"{kind}_taxable", t); add(f"{kind}_igst", i_); add(f"{kind}_cess", x_)
                continue
            k = "na" if not avail else ("isd" if kind == "isd" else "rcm" if rcm else kind)
            if k not in ("na", "isd"):
                add(f"{k}_taxable", t)
            for hh, v in (("igst", i_), ("cgst", c_), ("sgst", s_), ("cess", x_)):
                add(f"{k}_{hh}", v)
    if not month:
        warn.append("Tax period not found - give the month.")
    return month, grid, warn


def gstr7(wb, fy):
    agg, warn, other, pending = {}, [], 0, 0
    for ws in wb.worksheets:
        h, rows = table_of(sheet_rows(ws))
        cM, cV, cI, cC, cS, cSt, cG = col(h, r"^month", "period"), col(h, "taxable", "amount paid", "value"), col(h, "igst", "integrated"), col(h, "cgst", "central"), col(h, "sgst", "state"), col(h, "status", "action"), col(h, "gstin")
        if cM < 0 or cV < 0:
            continue
        for r in rows:
            p = period_of(g(r, cM))
            if not p or (cG >= 0 and not g(r, cG)):
                continue
            if p[1] != fy:
                other += 1
                continue
            a = agg.setdefault(p[0], {"value": 0, "igst": 0, "cgst": 0, "sgst": 0, "n": 0})
            a["value"] += to_n(g(r, cV)); a["igst"] += to_n(g(r, cI)); a["cgst"] += to_n(g(r, cC)); a["sgst"] += to_n(g(r, cS)); a["n"] += 1
            if cSt >= 0 and not re.search("accept", str(g(r, cSt) or ""), re.I):
                pending += 1
    if other:
        warn.append(f"{other} rows of another FY left out.")
    if pending:
        warn.append(f"{pending} deductions not yet accepted on the portal.")
    return agg, warn


def table_8a(wb, fy):
    warn, gen = [], ""
    if "Read me" in wb.sheetnames:
        for row in wb["Read me"].iter_rows(values_only=True):
            row = [c for c in row if c not in (None, "")]
            if len(row) >= 2 and row[0] == "Financial Year":
                fy = str(row[1])
            if len(row) >= 2 and row[0] == "Date of generation":
                gen = str(row[1])
    tot = {"igst": 0, "cgst": 0, "sgst": 0, "cess": 0}
    parts, excluded, inv = {}, {}, {}
    docs = next_docs = 0
    next_itc = 0.0
    for sheet in ("B2B", "B2BA", "B2B-CDNR", "B2B-CDNRA", "ECO", "ECOA"):
        if sheet not in wb.sheetnames:
            continue
        ws = wb[sheet]
        rows = sheet_rows(ws)
        hr = next((i for i, r in enumerate(rows[:10]) if any(isinstance(c, str) and re.match(r"^gstin of (supplier|eco)", c.strip(), re.I) for c in r[:8])), None)
        if hr is None:
            continue
        top, sub = rows[hr], rows[hr + 1] if hr + 1 < len(rows) else []
        head, carry = [], ""
        for j in range(max(len(top), len(sub))):
            a, b = g(top, j), g(sub, j)
            if isinstance(a, str) and a.strip():
                carry = a.strip()
            elif not b:
                carry = ""
            head.append((carry + (" | " + b.strip() if isinstance(b, str) and b.strip() else "")).lower())
        idx = lambda rx: next((j for j, x in enumerate(head) if re.search(rx, x)), -1)
        actual = [next((j for j, x in enumerate(head) if x.startswith("actual itc") and t in x), -1) for t in ("integrated", "central", "state", "cess")]
        taxc = [next((j for j, x in enumerate(head) if re.match(r"^tax amount", x) and t in x), -1) for t in ("integrated", "central", "state", "cess")]
        cG, cN, cT, cA, cR, cP, cRC = idx(r"gstin of (supplier|eco)"), idx(r"trade/legal"), idx(r"^taxable value"), idx(r"^itc avail"), idx(r"^reason"), idx(r"^gstr-2b period"), idx(r"reverse charge")
        cNo = next((j for j, x in enumerate(head) if re.search(r"(invoice|note|document) (details|number)", x) and "number" in x), -1)
        cD = next((j for j, x in enumerate(head) if re.search(r"(invoice|note|document) (details|date)", x) and "date" in x), -1)
        cNT = next((j for j, x in enumerate(head) if "note type" in x and "|" in x), -1)
        if cNT < 0:
            cNT = idx(r"^note type")
        is_note = "CDNR" in sheet
        for r in rows[hr + 2:]:
            gst = str(g(r, cG) or "").strip()
            if not re.match(r"^[0-9]{2}[A-Z0-9]{13}$", gst):
                continue
            docs += 1
            sign = -1 if is_note and re.match("^C", str(g(r, cNT) or ""), re.I) else 1
            a = [to_n(g(r, c)) for c in actual]
            signed = [sign * v if sheet == "B2B-CDNR" else v for v in a]
            for k, v in zip(("igst", "cgst", "sgst", "cess"), signed):
                tot[k] += v
            parts[sheet] = parts.get(sheet, 0) + sum(signed)
            full = [to_n(g(r, c)) for c in taxc]
            if re.match("^no", str(g(r, cA) or ""), re.I):
                rs = str(g(r, cR) or "Not available").strip()
                e = excluded.setdefault(rs, {"count": 0, "tax": 0})
                e["count"] += 1
                e["tax"] += sum(full)
            p = period_of(g(r, cP))
            if not p:
                continue
            if p[1] != fy:
                next_itc += sum(signed)
                next_docs += 1
                continue
            sg = sign if is_note else 1
            inv.setdefault(p[0], []).append({"gstin": gst, "name": str(g(r, cN) or ""), "inv_no": str(g(r, cNo) or ""), "date": str(g(r, cD) or ""), "taxable": sg * to_n(g(r, cT)),
                                             "igst": sg * full[0], "cgst": sg * full[1], "sgst": sg * full[2], "cess": sg * full[3], "section": sheet,
                                             "rcm": bool(re.match("^y", str(g(r, cRC) or ""), re.I)), "available": not re.match("^no", str(g(r, cA) or "yes"), re.I)})
    ex = [{"reason": k, **v} for k, v in excluded.items()]
    if ex:
        warn.append("Not counted in 8A: " + "; ".join(f"{e['reason']} {e['count']} docs (tax {e['tax']:,.0f})" for e in ex))
    if next_docs:
        warn.append(f"{next_docs} documents reached GSTR-2B only in the next FY (ITC {next_itc:,.0f}) - 8C / Table 13 if availed then.")
    warn.append("Compare the total with the 8A figure on the portal's GSTR-9 screen.")
    return {**tot, "docs": docs, "excluded": ex, "nextFyPeriods": next_itc, "generated": gen}, inv, parts, warn, fy


# ---------------------------------------------------------------- dispatcher
def expand(name, data, depth=0):
    if not (name.lower().endswith(".zip") and data[:2] == b"PK") or depth > 1:
        return [(name, data)]
    out = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for n in z.namelist():
            if n.endswith("/") or re.search(r"(^|/)(__MACOSX|\.)", n) or re.search(r"\.(txt|html?|md|ini|log)$", n, re.I):
                continue
            for nn, dd in expand(n.split("/")[-1], z.read(n), depth + 1):
                out.append((f"{name} › {n}", dd))
    return out


def detect_apply(name, data, fy, d, log):
    def say(kind, msg, warns=()):
        log.append({"file": name, "kind": kind, "result": msg, "warnings": list(warns)})
    if data[:4] == b"%PDF":
        lines = pdf_lines(data)
        head = " ".join(l.text for l in lines[:15])
        if re.search(r"GSTR-3B", head, re.I):
            r = parse_gstr3b_pdf(lines)
            if r["fy"] and r["fy"] != fy:
                return say("gstr3b", f"skipped: FY {r['fy']}")
            if not r["month"]:
                return say("gstr3b", "month not found", r["warnings"])
            d["IN_GSTR3B"][r["month"]] = r["vals"]
            return say("gstr3b", f"{r['month']}: {len(r['vals'])} fields", r["warnings"])
        if re.search(r"Form GSTR-9\b", head, re.I) and not re.search("GSTR-9C", head, re.I):
            r = parse_gstr9_pdf(lines)
            if r["fy"] and r["fy"] != fy:
                return say("gstr9", f"skipped: FY {r['fy']}")
            d["_portal9"] = {"kind": "system drafted" if r["draft"] else "filed", "fy": r["fy"], "rows": r["rows"], "t9": r["t9"]}
            return say("gstr9", f"portal GSTR-9 ({d['_portal9']['kind']}): {len(r['rows'])} rows + Table 9", r["warnings"])
        if re.search(r"FORM GSTR-1\b", head, re.I) or re.search("Details of outward supplies", head, re.I):
            r = parse_gstr1_pdf(lines)
            if r["fy"] and r["fy"] != fy:
                return say("gstr1", f"skipped: FY {r['fy']}")
            if not r["month"]:
                return say("gstr1", "month not found", r["warnings"])
            d["IN_GSTR1"] = [x for x in d["IN_GSTR1"] if not (x.get("month") == r["month"] and re.match(r"^GSTR-1 (PDF|JSON)", x.get("ref", "")))] + r["rows"]
            return say("gstr1", f"{r['month']}: {len(r['rows'])} rows", r["warnings"])
        return say("unsupported", "PDF not recognised (supported: GSTR-1 summary, GSTR-3B, GSTR-9)")
    low = name.lower()
    if low.endswith(".json"):
        j = json.loads(data.decode("utf-8"))
        if "sup_details" in j or "itc_elg" in j:
            r = parse_gstr3b_json(j)
            if r["fy"] and r["fy"] != fy:
                return say("gstr3b", f"skipped: FY {r['fy']}")
            d["IN_GSTR3B"][r["month"]] = {**d["IN_GSTR3B"].get(r["month"], {}), **r["vals"]}
            return say("gstr3b", f"{r['month']}: {len(r['vals'])} fields (JSON)", r["warnings"])
        if any(k in j for k in ("b2b", "b2cs", "hsn", "fp")):
            r = parse_gstr1_json(j)
            if r["fy"] and r["fy"] != fy:
                return say("gstr1", f"skipped: FY {r['fy']}")
            d["IN_GSTR1"] = [x for x in d["IN_GSTR1"] if not (x.get("month") == r["month"] and re.match(r"^GSTR-1 (PDF|JSON)", x.get("ref", "")))] + r["rows"]
            if r["hsn"]:
                d["IN_HSN_Out"] = d.get("IN_HSN_Out", []) + r["hsn"]
            return say("gstr1", f"{r['month']}: {len(r['rows'])} rows, {len(r['hsn'])} HSN (JSON)", r["warnings"])
        return say("unsupported", "JSON not recognised")
    if low.endswith(".xls"):
        if data[:2] != b"PK":
            return say("unsupported", "old binary .xls - open in Excel and Save As .xlsx (Tally: export as Excel 2007+)")
        low = low[:-4] + ".xlsx"  # modern workbook saved with an .xls name (common for Tally exports)
    if low.endswith((".xlsx", ".xlsm")):
        if low.endswith(".xlsm"):
            return say("unsupported", "GSTN offline tool - use it with export_to_utility.py, not as an input")
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), data_only=True, read_only=False)
        names = [n.upper().replace(" ", "") for n in wb.sheetnames]
        notes = " ".join(str(c) for row in wb["Notes"].iter_rows(values_only=True) for c in row if c) if "Notes" in wb.sheetnames else ""
        if re.search("table 8A of GSTR-9", notes, re.I) or "R9_8A" in name:
            a8, inv, parts, warns, f8 = table_8a(wb, fy)
            if f8 != fy:
                return say("gstr8a", f"skipped: FY {f8}")
            d["_8a"] = a8
            d.setdefault("_twoB", {}).update(inv)
            tot = a8["igst"] + a8["cgst"] + a8["sgst"] + a8["cess"]
            return say("gstr8a", f"8A ITC {tot:,.2f} (IGST {a8['igst']:,.2f} CGST {a8['cgst']:,.2f} SGST {a8['sgst']:,.2f}) from {a8['docs']} docs; " + ", ".join(f"{k} {v:,.0f}" for k, v in parts.items()), warns)
        if "B2B" in names and (any(re.search("READ ?ME", n) for n in names) or "B2B-CDNR" in names) and not "PURCHASE" in names:
            month, grid, warns = portal_2b(wb)
            if not month:
                return say("gstr2b", "month not found", warns)
            d["IN_GSTR2B"][month] = grid
            return say("gstr2b", f"{month}: portal 2B", warns)
        from registers import LABEL, parse_register
        reg = parse_register(data, name, fy, period_of)
        if reg and (reg["sales"] or reg["itc"]):
            tag = LABEL[reg["type"]] + " |"
            d["IN_Books_Sales"] = [x for x in d["IN_Books_Sales"] if not str(x.get("remarks", "")).startswith(tag)] + reg["sales"]
            d["IN_Books_ITC"] = [x for x in d["IN_Books_ITC"] if not str(x.get("remarks", "")).startswith(tag)] + reg["itc"]
            sv = sum((-1 if re.match(r"^(CN_|AMD_.*_DN)", x["code"]) else 1) * x["taxable"] for x in reg["sales"])
            iv = sum(x["igst"] + x["cgst"] + x["sgst"] + x["cess"] for x in reg["itc"])
            return say("register", f"{LABEL[reg['type']]} ({reg['vouchers']} vouchers): turnover rows {len(reg['sales'])} value {sv:,.2f}; ITC rows {len(reg['itc'])} ITC {iv:,.2f}", reg["warnings"])
        heads = " || ".join(" | ".join(table_of(sheet_rows(ws))[0]) for ws in wb.worksheets)
        if re.search("deduct|tds", heads) or re.search(r"gstr[\s_-]?7", low):
            agg, warns = gstr7(wb, fy)
            for m, a in agg.items():
                d["IN_EInv_EWB"].setdefault(m, {}).update({"tds_value": a["value"], "tds_igst": a["igst"], "tds_cgst": a["cgst"], "tds_sgst": a["sgst"]})
            return say("gstr7", f"TDS for {len(agg)} months, value {sum(a['value'] for a in agg.values()):,.0f}", warns)
        if re.search("gstin of supplier|supplier gstin", heads) or re.search(r"2b|gstr[\s_-]?2", low):
            grid, inv, summary, details, warns = consolidated_2b(wb, fy)
            for m, gg in grid.items():
                keep = {k: v for k, v in d["IN_GSTR2B"].get(m, {}).items() if not re.match(r"^(b2b|cdnr)_", k)}
                d["IN_GSTR2B"][m] = {**keep, **gg}
            d.setdefault("_twoB", {}).update(inv)
            return say("gstr2b", f"{len(grid)} months" + (f" from summary sheet '{summary}'" if summary else " from invoice list") + (f"; invoices {', '.join(details)}" if details else ""), warns)
        return say("register", "register layout not recognised (needs Date, Particulars/Party, Voucher/Invoice No columns) - map it into IN_Books_Sales / IN_Books_ITC (see references/source_mapping.md)")
    return say("unsupported", "file type not supported")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("files", nargs="+")
    ap.add_argument("--fy", required=True)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    p = Path(a.data)
    d = json.loads(p.read_text()) if p.exists() else {}
    for k, v in {"cover": {"fy": a.fy}, "IN_Books_Sales": [], "IN_GSTR1": [], "IN_Books_ITC": [], "IN_HSN_Out": [], "IN_HSN_In": [], "IN_GSTR3B": {}, "IN_GSTR2B": {},
                 "IN_EInv_EWB": {}, "IN_Adjustments": {}, "IN_Financials": {}}.items():
        d.setdefault(k, v)
    log = []
    for f in a.files:
        for name, data in expand(Path(f).name, Path(f).read_bytes()):
            try:
                detect_apply(name, data, a.fy, d, log)
            except Exception as e:  # report and continue with the next file
                log.append({"file": name, "kind": "error", "result": str(e), "warnings": []})
    if not a.dry_run:
        p.write_text(json.dumps(d, indent=1, default=str))
    print(json.dumps(log, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    sys.exit(main())
