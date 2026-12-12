#!/usr/bin/env python3
"""
Export the figures of a RECALCULATED recon workbook into the official GSTN
offline tools (GSTR-9 Offline Tool .xlsm and GSTR-9C Offline Utility .xlsm).

The utilities carry macros, buttons, sheet protection and extended data
validations that openpyxl would drop on save, so this script edits the sheet
XML inside the .xlsm directly and changes nothing but the target cells.

Usage:
    python export_to_utility.py <recalculated_recon.xlsx> <map.json>
        --gstr9 "<GSTR-9 Offline Tool (v2.2).xlsm>" --gstr9c "<GSTR_9C_Offline_Utility.xlsm>"
        --outdir <folder> [--editable-only] [--audit-act "Companies Act, 2013"]

--editable-only : skip cells the utility locks (6A, 6A2, 8A, 8B, 8H, Table 9
                  cash/ITC, 14 payable...). Use it when the utility file you pass
                  already has the portal's system-computed JSON imported, so the
                  portal values in locked cells are kept.
Writes <outdir>/GSTR9_<GSTIN>_<FY>.xlsm, GSTR9C_<GSTIN>_<FY>.xlsm and an
export_log.json listing every cell written or skipped.
"""
import argparse
import json
import re
import shutil
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from openpyxl import load_workbook

UQC = {"BAG": "BAGS", "BAL": "BALE", "BDL": "BUNDLES", "BKL": "BUCKLES", "BOU": "BILLION OF UNITS", "BOX": "BOX",
       "BTL": "BOTTLES", "BUN": "BUNCHES", "CAN": "CANS", "CBM": "CUBIC METERS", "CCM": "CUBIC CENTIMETERS",
       "CMS": "CENTIMETERS", "CTN": "CARTONS", "DOZ": "DOZENS", "DRM": "DRUMS", "GGK": "GREAT GROSS", "GMS": "GRAMMES",
       "GRS": "GROSS", "GYD": "GROSS YARDS", "KGS": "KILOGRAMS", "KLR": "KILOLITRE", "KME": "KILOMETRE", "LTR": "LITRE",
       "MLT": "MILILITRE", "MTR": "METERS", "MTS": "METRIC TON", "NOS": "NUMBERS", "PAC": "PACKS", "PCS": "PIECES",
       "PRS": "PAIRS", "QTL": "QUINTAL", "ROL": "ROLLS", "SET": "SETS", "SQF": "SQUARE FEET", "SQM": "SQUARE METERS",
       "SQY": "SQUARE YARDS", "TGM": "TEN GROSS", "THD": "THOUSANDS", "TON": "TONNES", "TUB": "TUBES",
       "UGS": "US GALLONS", "UNT": "UNITS", "YDS": "YARDS", "OTH": "OTHERS", "TBS": "TABLETS"}


# ------------------------------------------------------------- XML writer
def col_num(col):
    n = 0
    for ch in col:
        n = n * 26 + ord(ch) - 64
    return n


CELL_RE = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)
ROW_RE = re.compile(r'<row ([^>]*?)r="(\d+)"([^>]*?)(?:/>|>(.*?)</row>)', re.S)


def cell_xml(ref, attrs, value):
    s = re.search(r'\ss="\d+"', attrs or "")
    s = s.group(0) if s else ""
    if isinstance(value, (int, float)):
        v = round(float(value), 2)
        txt = str(int(v)) if v == int(v) else repr(v)
        return f'<c r="{ref}"{s}><v>{txt}</v></c>'
    return f'<c r="{ref}"{s} t="inlineStr"><is><t xml:space="preserve">{escape(str(value))}</t></is></c>'


def update_row(content, rownum, upd):
    cells = []
    for m in CELL_RE.finditer(content or ""):
        cells.append([m.group(1), m.group(3), m.group(0)])
    have = {c[0]: c for c in cells}
    for col, val in upd.items():
        ref = f"{col}{rownum}"
        if col in have:
            have[col][2] = cell_xml(ref, have[col][1], val)
        else:
            c = [col, "", cell_xml(ref, "", val)]
            cells.append(c)
            have[col] = c
    cells.sort(key=lambda c: col_num(c[0]))
    return "".join(c[2] for c in cells)


def set_cells(xml, updates):
    """updates: {row:int -> {col:str -> value}}"""
    m = re.search(r"<sheetData>(.*)</sheetData>|<sheetData/>", xml, re.S)
    body = m.group(1) or ""
    pieces, done, pos = [], set(), 0
    for rm in ROW_RE.finditer(body):
        rnum = int(rm.group(2))
        # insert missing rows that come before this one
        for nr in sorted(k for k in updates if k < rnum and k not in done):
            pieces.append(f'<row r="{nr}">{update_row("", nr, updates[nr])}</row>')
            done.add(nr)
        pieces.append(body[pos:rm.start()])
        if rnum in updates:
            attrs = re.sub(r'\sspans="[^"]*"', "", f" {rm.group(1)}r=\"{rnum}\"{rm.group(3)}").strip()
            pieces.append(f"<row {attrs}>{update_row(rm.group(4), rnum, updates[rnum])}</row>")
            done.add(rnum)
        else:
            pieces.append(rm.group(0))
        pos = rm.end()
    pieces.append(body[pos:])
    for nr in sorted(k for k in updates if k not in done):
        pieces.append(f'<row r="{nr}">{update_row("", nr, updates[nr])}</row>')
    new = "<sheetData>" + "".join(pieces) + "</sheetData>"
    return xml[:m.start()] + new + xml[m.end():]


def sheet_paths(z):
    wbx = z.read("xl/workbook.xml").decode("utf8")
    rels = z.read("xl/_rels/workbook.xml.rels").decode("utf8")
    rid = dict(re.findall(r'Id="(rId\d+)"[^>]*Target="([^"]+)"', rels))
    rid.update({a: b for b, a in re.findall(r'Target="([^"]+)"[^>]*Id="(rId\d+)"', rels)})
    out = {}
    for name, r in re.findall(r'<sheet name="([^"]+)"[^>]*r:id="(rId\d+)"', wbx):
        name = name.replace("&amp;", "&")
        t = rid[r]
        out[name] = "xl/" + t.lstrip("/").replace("xl/", "") if not t.startswith("xl/") else t
    return out


def write_xlsm(src, dst, edits):
    """edits: {sheet_name: {(row, col): value}}"""
    shutil.copy(src, dst)
    with zipfile.ZipFile(src) as zin:
        paths = sheet_paths(zin)
        items = {i.filename: zin.read(i.filename) for i in zin.infolist()}
        infos = {i.filename: i for i in zin.infolist()}
    for sheet, cells in edits.items():
        p = paths[sheet]
        xml = items[p].decode("utf8")
        upd = {}
        for (r, c), v in cells.items():
            upd.setdefault(r, {})[c] = v
        items[p] = set_cells(xml, upd).encode("utf8")
    wbx = items["xl/workbook.xml"].decode("utf8")
    if "<calcPr" in wbx:
        wbx = re.sub(r"<calcPr([^>]*?)/>", lambda m: "<calcPr" + re.sub(r'\sfullCalcOnLoad="[^"]*"', "", m.group(1)) + ' fullCalcOnLoad="1"/>', wbx)
    items["xl/workbook.xml"] = wbx.encode("utf8")
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for name, data in items.items():
            zi = infos[name]
            zout.writestr(zi, data, compress_type=zipfile.ZIP_DEFLATED if zi.compress_type else zipfile.ZIP_STORED)


def locked_cells(path, sheets):
    wb = load_workbook(path, keep_vba=False)
    out = {}
    for s in sheets:
        ws = wb[s]
        out[s] = {c.coordinate for row in ws.iter_rows(max_row=60, max_col=16) for c in row if c.protection.locked}
    return out


# ------------------------------------------------------------- mapping
def build_edits(rec, mp, audit_act):
    g9 = rec["GSTR9"]
    g9c = rec["GSTR9C"]
    R9 = mp["gstr9_rows"]
    R9C = mp["gstr9c_rows"]
    cv = rec["Cover"]

    def v(ws, ref):
        x = ws[ref].value
        if x is None or x == "":
            return 0
        return x if not isinstance(x, str) else x

    gstin, fy = cv["C5"].value, cv["C9"].value
    E9, E9C, NOTES = {}, {}, []

    def put(book, sheet, row, col, val):
        book.setdefault(sheet, {})[(row, col)] = val

    put(E9, "Home", 7, "B", gstin)
    put(E9, "Home", 7, "D", fy)
    # Table 4 / 5
    for i, k in enumerate(["4A", "4B", "4C", "4D", "4E", "4F", "4G", "4G1"]):
        for src, dst in zip("CDEFG", "FGHIJ"):
            put(E9, "4 Outward", 7 + i, dst, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["4I", "4J", "4K", "4L"]):
        for src, dst in zip("CDEFG", "FGHIJ"):
            put(E9, "4 Outward", 16 + i, dst, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["5A", "5B", "5C", "5C1", "5D", "5E", "5F"]):
        put(E9, "5 Outward", 7 + i, "D", v(g9, f"C{R9[k]}"))
    for i, k in enumerate(["5H", "5I", "5J", "5K"]):
        put(E9, "5 Outward", 15 + i, "D", v(g9, f"C{R9[k]}"))
    # Table 6
    t6 = {7: "6A", 8: "6A1", 9: "6A2", 10: "6B_Inputs", 11: "6B_Capital Goods", 12: "6B_Input Services",
          13: "6C_Inputs", 14: "6C_Capital Goods", 15: "6C_Input Services", 16: "6D_Inputs", 17: "6D_Capital Goods",
          18: "6D_Input Services", 19: "6E_Inputs", 20: "6E_Capital Goods", 21: "6F", 22: "6G", 23: "6H",
          26: "6K", 27: "6L", 28: "6M"}
    for r, k in t6.items():
        for src, dst in zip("DEFG", "EFGH"):
            put(E9, "6 ITC availed", r, dst, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["7A", "7A1", "7A2", "7B", "7C", "7D", "7E", "7F", "7G", "7H", "7I", "7J"]):
        for src, dst in zip("DEFG", "DEFG"):
            put(E9, "7 ITC Rev", 7 + i, dst, v(g9, f"{src}{R9[k]}"))
    for r, k in {7: "8A", 8: "8B", 9: "8C", 11: "8E", 12: "8F", 13: "8G", 14: "8H", 15: "8H1"}.items():
        for src in "DEFG":
            put(E9, "8 Other ITC", r, src, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["9_igst", "9_cgst", "9_sgst", "9_cess", "9_int", "9_lf", "9_pen", "9_oth"]):
        for src, dst in zip("CDEFGH", "DEFGHI"):
            put(E9, "9 Tax Paid", 7 + i, dst, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["10", "11", "12", "13"]):
        for src, dst in zip("CDEFG", "DEFGH"):
            if k in ("12", "13") and src == "C":
                continue
            put(E9, "10 to 13 PY trans in current FY", 6 + i, dst, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["14_igst", "14_cgst", "14_sgst", "14_cess", "14_int"]):
        put(E9, "14 Differential tax", 6 + i, "D", v(g9, f"C{R9[k]}"))
        put(E9, "14 Differential tax", 6 + i, "E", v(g9, f"D{R9[k]}"))
    for i, k in enumerate(["15A", "15B", "15C", "15D", "15E", "15F", "15G"]):
        for src, dst in zip("CDEFGHI", "DEFGHIJ"):
            put(E9, "15 Demand & Refunds", 8 + i, dst, v(g9, f"{src}{R9[k]}"))
    for i, k in enumerate(["16A", "16B", "16C"]):
        for src, dst in zip("CDEFG", "DEFGH"):
            put(E9, "16 Comp DS & Goods sent on appr", 8 + i, dst, v(g9, f"{src}{R9[k]}"))
    # HSN 17 / 18
    for sheet_in, sheet_out in [("IN_HSN_Out", "17 HSN Outward"), ("IN_HSN_In", "18 HSN Inward")]:
        ws = rec[sheet_in]
        out_r = 6
        for r in range(6, 2006):
            hsn = ws[f"A{r}"].value
            if hsn in (None, ""):
                continue
            uqc = str(ws[f"C{r}"].value or "OTH").strip().upper()
            code = uqc.split("-")[0]
            uqc_full = f"{code}-{UQC[code]}" if code in UQC else uqc
            if code not in UQC:
                NOTES.append(f"{sheet_in} row {r}: UQC {uqc!r} not in GSTN list")
            row = {"B": str(hsn), "C": ws[f"B{r}"].value or "", "D": uqc_full, "E": ws[f"D{r}"].value or 0,
                   "F": ws[f"E{r}"].value or 0, "G": ws[f"K{r}"].value or "No", "H": ws[f"F{r}"].value or 0,
                   "I": ws[f"G{r}"].value or 0, "J": ws[f"H{r}"].value or 0, "K": ws[f"I{r}"].value or 0,
                   "L": ws[f"J{r}"].value or 0, "M": "Add"}
            for c, val in row.items():
                put(E9, sheet_out, out_r, c, val)
            out_r += 1

    # ----------------- 9C
    put(E9C, "Home", 9, "D", gstin)
    put(E9C, "Home", 10, "D", fy)
    put(E9C, "Home", 11, "D", cv["C6"].value or "")
    put(E9C, "Home", 12, "D", cv["C7"].value or "")
    if audit_act:
        put(E9C, "Home", 13, "D", audit_act)
    for i, k in enumerate(["5A", "5B", "5C", "5D", "5E", "5F", "5G", "5H", "5I", "5J", "5K", "5L", "5M", "5N", "5O"]):
        val = v(g9c, f"C{R9C[k]}")
        put(E9C, "PT II (5)", 6 + i, "H", abs(val) if k in ("5E", "5G", "5H", "5I", "5K", "5L") else val)
    put(E9C, "PT II (5)", 22, "H", v(g9c, f"C{R9C['5Q']}"))
    for r, k in {7: "7B", 8: "7C", 9: "7D", 10: "7D1", 12: "7F"}.items():
        put(E9C, "PT II (7)", r, "G", v(g9c, f"C{R9C[k]}"))
    for sheet, keys in [("PT II (6)", ["6A", "6B", "6C"]), ("PT II (8)", ["8A", "8B", "8C"]),
                        ("PT III (10)", ["10A", "10B", "10C"]), ("PT IV(13)", ["13A", "13B", "13C"]),
                        ("PT IV (15)", ["15A", "15B", "15C"])]:
        txt = "; ".join(str(g9c[f"C{R9C[k]}"].value) for k in keys if g9c[f"C{R9C[k]}"].value)
        if txt:
            put(E9C, sheet, 5, "C", txt[:500])
    f9 = R9C["9_first"]
    for i in range(16):          # rate rows A..K-2
        r = f9 + i
        for src, dst in zip("CDEFG", "CEFGI"):
            if i == 15 and src == "C":
                continue
            put(E9C, "PT III (9)", 7 + i, dst, v(g9c, f"{src}{r}"))
    for i, k in enumerate(["9L", "9M", "9N", "9O"]):
        put(E9C, "PT III (9)", 23 + i, "E", v(g9c, f"D{R9C[k]}"))
        NOTES.append(f"9C Table 9{k[-1]}: whole amount placed in Central tax column - split by head in the utility")
    for src, dst in zip("DEFG", "EFGI"):
        put(E9C, "PT III (9)", 28, dst, v(g9c, f"{src}{R9C['9Q']}"))
    f11 = R9C["11_first"]
    for i in range(15):
        for src, dst in zip("CDEFG", "CEFGI"):
            if i >= 10 and src == "C":
                continue
            put(E9C, "PT III (11)", 7 + i, dst, v(g9c, f"{src}{f11 + i}"))
    for r, k in {6: "12A", 7: "12B", 8: "12C", 10: "12E"}.items():
        put(E9C, "PT IV (12)", r, "H", v(g9c, f"C{R9C[k]}"))
    f14 = R9C["14_first"]
    if any(v(g9c, f"E{f14 + i}") for i in range(17)):
        for i in range(17):
            for src, dst in zip("CDE", "DFH"):
                put(E9C, "PT IV (14)", 6 + i, dst, v(g9c, f"{src}{f14 + i}"))
        put(E9C, "PT IV (14)", 24, "H", v(g9c, f"E{R9C['14S']}"))
    for i, k in enumerate(["16_cgst", "16_sgst", "16_igst", "16_cess", "16_int", "16_pen"]):
        put(E9C, "PT IV (16)", 6 + i, "C", v(g9c, f"C{R9C[k]}"))
    fpv = R9C["PV_first"]
    for i in range(19):
        for src, dst in zip("CDEFG", "DFGHJ"):
            put(E9C, "PT V", 6 + i, dst, v(g9c, f"{src}{fpv + i}"))
    return gstin, fy, E9, E9C, NOTES


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("recon")
    ap.add_argument("map")
    ap.add_argument("--gstr9")
    ap.add_argument("--gstr9c")
    ap.add_argument("--outdir", default=".")
    ap.add_argument("--editable-only", action="store_true")
    ap.add_argument("--audit-act", default="")
    a = ap.parse_args()
    mp = json.loads(Path(a.map).read_text())
    rec = load_workbook(a.recon, data_only=True)
    if rec["GSTR9"][f"C{mp['gstr9_rows']['4N']}"].value is None:
        raise SystemExit("Recon workbook has no cached values - run recalc.py on it first.")
    gstin, fy, E9, E9C, notes = build_edits(rec, mp, a.audit_act)
    out = Path(a.outdir)
    out.mkdir(parents=True, exist_ok=True)
    log = {"notes": notes, "written": {}, "skipped_locked": {}}
    for src, edits, tag in [(a.gstr9, E9, "GSTR9"), (a.gstr9c, E9C, "GSTR9C")]:
        if not src:
            continue
        if a.editable_only:
            lk = locked_cells(src, edits.keys())
            for sh in list(edits):
                keep = {}
                for (r, c), val in edits[sh].items():
                    if f"{c}{r}" in lk[sh] and not (sh.startswith("17") or sh.startswith("18") or sh == "Home"):
                        log["skipped_locked"].setdefault(f"{tag}:{sh}", []).append(f"{c}{r}")
                    else:
                        keep[(r, c)] = val
                edits[sh] = keep
        dst = out / f"{tag}_{gstin}_{fy}.xlsm"
        write_xlsm(src, dst, edits)
        log["written"][str(dst)] = {sh: len(c) for sh, c in edits.items()}
    (out / "export_log.json").write_text(json.dumps(log, indent=1))
    print(json.dumps(log, indent=1))


if __name__ == "__main__":
    main()
