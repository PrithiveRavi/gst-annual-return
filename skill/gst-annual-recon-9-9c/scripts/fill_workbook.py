#!/usr/bin/env python3
"""
Fill the GST annual recon template from a normalized client JSON.

Usage:
    python fill_workbook.py <template.xlsx> <client_data.json> <output.xlsx>

The template's map (<template>_map.json, written by build_template.py) gives the
cell of every input. See references/data_schema.md for the JSON layout.
Writes only to input cells; never touches formulas. Prints warnings for
unknown codes / months / keys so nothing is dropped silently.
"""
import json
import sys
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook

DATE_FIELDS = {"inv_date", "filed_on", "prep_date", "due_override", "payment_date"}
TEXT_FIELDS = {"month", "code", "hsn", "ref", "remarks", "nature", "type", "elig", "claim", "gstin", "name",
               "inv_no", "in_2b", "desc", "uqc", "text", "conc"}


def to_date(v):
    if v in (None, ""):
        return None
    if isinstance(v, (date, datetime)):
        return v
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(str(v).strip(), fmt)
        except ValueError:
            pass
    raise ValueError(f"unrecognised date: {v!r}")


def num(v):
    if v in (None, ""):
        return None
    if isinstance(v, (int, float)):
        return v
    s = str(v).replace(",", "").replace("₹", "").strip()
    if s.startswith("(") and s.endswith(")"):
        s = "-" + s[1:-1]
    return float(s) if s not in ("", "-") else None


def conv(field, v):
    if field in DATE_FIELDS or field.endswith("filed_on"):
        return to_date(v)
    if field in TEXT_FIELDS:
        return None if v is None else str(v)
    if field == "rate":
        return num(v)
    n = num(v)
    return n


def main(tpl, data_path, out):
    mp = json.loads(Path(tpl).with_name(Path(tpl).stem + "_map.json").read_text())
    S = mp["sheets"]
    data = json.loads(Path(data_path).read_text())
    wb = load_workbook(tpl)
    warn = []
    months = set(mp["months"])
    codes = set(mp["outward_codes"])
    natures = set(mp["itc_natures"])
    claim_ok = months | {"NEXTFY", "NOTAVAILED", "LAPSED"}

    known = {"cover", "IN_Books_Sales", "IN_GSTR1", "IN_Books_ITC", "IN_HSN_Out", "IN_HSN_In", "IN_GSTR3B", "IN_GSTR2B", "IN_EInv_EWB",
             "IN_Adjustments", "IN_Financials", "R3_TaxPaid", "Review_DRC03", "_portal9", "_8a", "_twoB", "_notes"}
    for k in data:
        if k not in known:
            warn.append(f"top-level key {k} ignored")
    # Cover
    for k, v in data.get("cover", {}).items():
        if k not in S["Cover"]:
            warn.append(f"cover: unknown key {k}")
            continue
        ws = wb["Cover"]
        ws[S["Cover"][k]] = to_date(v) if k == "prep_date" else (num(v) if k in ("aato", "tol") else v)

    # Long tables
    for sheet in ["IN_Books_Sales", "IN_GSTR1", "IN_Books_ITC", "IN_HSN_Out", "IN_HSN_In"]:
        rows = data.get(sheet, [])
        if not rows:
            continue
        m = S[sheet]
        cap = m["last_row"] - m["first_row"] + 1
        if len(rows) > cap:
            warn.append(f"{sheet}: {len(rows)} rows exceed capacity {cap}; summarise by Month x Code x Rate first")
            rows = rows[:cap]
        ws = wb[sheet]
        for i, row in enumerate(rows):
            r = m["first_row"] + i
            for k, v in row.items():
                if k not in m["columns"]:
                    warn.append(f"{sheet} row {i + 1}: unknown field {k}")
                    continue
                ws[f"{m['columns'][k]}{r}"] = conv(k, v)
            if sheet in ("IN_Books_Sales", "IN_GSTR1"):
                if row.get("month") not in months:
                    warn.append(f"{sheet} row {i + 1}: month {row.get('month')!r} not in Apr..Mar")
                if row.get("code") not in codes:
                    warn.append(f"{sheet} row {i + 1}: code {row.get('code')!r} unknown")
            if sheet == "IN_Books_ITC":
                if row.get("nature") not in natures:
                    warn.append(f"IN_Books_ITC row {i + 1}: nature {row.get('nature')!r} unknown")
                if row.get("claim") not in claim_ok:
                    warn.append(f"IN_Books_ITC row {i + 1}: claim status {row.get('claim')!r} invalid")
                if row.get("month") not in months:
                    warn.append(f"IN_Books_ITC row {i + 1}: month {row.get('month')!r} invalid")

    # Monthly grids
    for sheet in ["IN_GSTR3B", "IN_GSTR2B", "IN_EInv_EWB"]:
        block = data.get(sheet, {})
        m = S[sheet]
        ws = wb[sheet]
        for mon, vals in block.items():
            if mon not in m["month_rows"]:
                warn.append(f"{sheet}: month {mon!r} invalid")
                continue
            r = m["month_rows"][mon]
            for k, v in vals.items():
                if k not in m["columns"]:
                    warn.append(f"{sheet} {mon}: unknown field {k}")
                    continue
                ws[f"{m['columns'][k]}{r}"] = conv(k, v)

    # Keyed sections
    for sheet in ["IN_Adjustments", "IN_Financials"]:
        block = data.get(sheet, {})
        ws = wb[sheet]
        for key, vals in block.items():
            if key not in S[sheet]:
                warn.append(f"{sheet}: unknown key {key}")
                continue
            fields = S[sheet][key]
            if not isinstance(vals, dict):
                vals = {list(fields)[0]: vals}
            for f, v in vals.items():
                if f not in fields:
                    warn.append(f"{sheet} {key}: unknown field {f} (allowed {list(fields)})")
                    continue
                ws[fields[f]] = v if f == "text" else num(v)

    # Portal GSTR-9 (system drafted / filed) and portal Table 8A
    p9 = data.get("_portal9")
    if p9 and "IN_Portal_GSTR9" in S:
        m = S["IN_Portal_GSTR9"]
        ws = wb["IN_Portal_GSTR9"]
        ws[m["kind"]] = p9.get("kind", "")
        for key, vals in (p9.get("rows") or {}).items():
            if key not in m["rows"]:
                warn.append(f"_portal9: row {key} not in the template")
                continue
            for f, v in vals.items():
                if f in m["rows"][key] and v is not None:
                    ws[m["rows"][key][f]] = num(v)
        for key, vals in (p9.get("t9") or {}).items():
            if key in m["t9"]:
                ws[m["t9"][key]["payable"]] = num(vals.get("payable"))
    a8 = data.get("_8a")
    if a8 and "8A_ovr" in S.get("IN_Adjustments", {}):
        for f, cell in S["IN_Adjustments"]["8A_ovr"].items():
            wb["IN_Adjustments"][cell] = num(a8.get(f, 0)) or 0

    # Due-date overrides and DRC-03 choices
    for mon, v in data.get("R3_TaxPaid", {}).get("due_override", {}).items():
        wb["R3_TaxPaid"][S["R3_TaxPaid"]["due_override"][mon]] = to_date(v)
    rv = data.get("Review_DRC03", {})
    if rv.get("payment_date"):
        wb["Review_DRC03"][S["Review_DRC03"]["payment_date"]] = to_date(rv["payment_date"])
    for k, v in rv.get("include", {}).items():
        wb["Review_DRC03"][S["Review_DRC03"]["include"][str(k)]] = v
    for h, v in rv.get("rcm_excess", {}).items():
        wb["Review_DRC03"][S["Review_DRC03"]["rcm_excess"][h]] = num(v)

    wb.save(out)
    print(json.dumps({"output": out, "warnings": warn}, indent=1))


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
