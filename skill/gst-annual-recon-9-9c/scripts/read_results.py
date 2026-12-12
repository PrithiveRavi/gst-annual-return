#!/usr/bin/env python3
"""
Read a RECALCULATED recon workbook and print key results as JSON:
review checks with status, GSTR-9 headline figures, 9C un-reconciled amounts
and the DRC-03 working. Use the output to write the client review memo.

Usage:
    python read_results.py <recalculated.xlsx> [template_map.json]
"""
import json
import sys
from pathlib import Path

from openpyxl import load_workbook


def main(path, map_path=None):
    if map_path is None:
        here = Path(__file__).resolve().parent.parent / "assets" / "GST_Annual_Recon_Template_map.json"
        map_path = here
    mp = json.loads(Path(map_path).read_text())
    wb = load_workbook(path, data_only=True)
    out = {}
    cv = wb["Cover"]
    out["client"] = {"name": cv["C4"].value, "gstin": cv["C5"].value, "fy": cv["C9"].value, "aato": cv["C10"].value,
                     "gstr9": cv["C21"].value, "gstr9c": cv["C22"].value, "due_date": str(cv["C23"].value)}
    rv = wb["Review_DRC03"]
    checks = []
    for r in range(5, 60):
        if rv.cell(r, 1).value is None or rv.cell(r, 7).value not in ("OK", "REVIEW"):
            if checks:
                break
            continue
        checks.append({"no": rv.cell(r, 1).value, "check": rv.cell(r, 2).value, "value1": rv.cell(r, 3).value,
                       "value2": rv.cell(r, 4).value, "difference": rv.cell(r, 5).value, "status": rv.cell(r, 7).value,
                       "action": rv.cell(r, 8).value})
    out["checks"] = checks
    g = wb["GSTR9"]
    rows = mp["gstr9_rows"]
    pick = ["4N", "4G", "5M", "5N", "6A", "6A1", "6A2", "6I", "6J", "6O", "7I", "7J", "8A", "8B", "8C", "8D", "8G", "8H", "8I", "8K"]
    out["gstr9"] = {}
    for k in pick:
        r = rows[k]
        out["gstr9"][k] = {"taxable": g.cell(r, 3).value if k[0] in "45" else None,
                           "cgst": g.cell(r, 4).value, "sgst": g.cell(r, 5).value, "igst": g.cell(r, 6).value, "cess": g.cell(r, 7).value}
    out["gstr9_table9"] = {k: {"payable": g.cell(rows[k], 3).value, "paid": g.cell(rows[k], 9).value, "diff": g.cell(rows[k], 10).value}
                           for k in ["9_igst", "9_cgst", "9_sgst", "9_cess", "9_int", "9_lf"]}
    c = wb["GSTR9C"]
    rc = mp["gstr9c_rows"]
    out["gstr9c"] = {k: c.cell(rc[k], 3).value for k in ["5A", "5P", "5Q", "5R", "7E", "7F", "7G", "12D", "12E", "12F"]}
    out["gstr9c"]["9R"] = {h: c.cell(rc["9R"], j).value for h, j in zip(["cgst", "sgst", "igst", "cess"], range(4, 8))}
    drc = []
    for r in range(5, 120):
        if rv.cell(r, 2).value == "Tax to be paid via DRC-03 (items marked Y)":
            for rr in range(r - 5, r):
                drc.append({"item": rv.cell(rr, 2).value, "igst": rv.cell(rr, 3).value, "cgst": rv.cell(rr, 4).value,
                            "sgst": rv.cell(rr, 5).value, "cess": rv.cell(rr, 6).value, "include": rv.cell(rr, 7).value})
            drc.append({"item": "TOTAL (Y)", "igst": rv.cell(r, 3).value, "cgst": rv.cell(r, 4).value,
                        "sgst": rv.cell(r, 5).value, "cess": rv.cell(r, 6).value})
            break
    out["drc03"] = drc
    if "Alerts_Officer" in wb.sheetnames:
        al = wb["Alerts_Officer"]
        out["law_alerts"], out["officer_view"] = [], []
        table = ""
        for row in al.iter_rows(min_row=6, values_only=True):
            row = list(row) + [None] * 8
            if row[0] == "Yes":
                out["law_alerts"].append({"type": row[1], "change": row[2], "tables": row[3], "detail": row[6], "source": row[5]})
            elif row[0] not in ("Yes", "-", "Table") and row[5] and row[7] in ("OK", "MEDIUM", "HIGH", "EXPLAIN"):
                table = row[0] or table
                out["officer_view"].append({"table": table, "item": row[5], "amount": row[6], "level": row[7]})
    if "IN_Portal_GSTR9" in wb.sheetnames:
        pg = wb["IN_Portal_GSTR9"]
        out["portal_gstr9"] = {"kind": pg["C3"].value, "explain": [{"table": r[0], "description": r[1], "diff_taxable": r[10], "diff_tax": r[11]}
                                                                  for r in pg.iter_rows(min_row=6, values_only=True) if len(r) > 12 and r[12] == "EXPLAIN"]}
    print(json.dumps(out, indent=1, default=str))


if __name__ == "__main__":
    main(*sys.argv[1:])
