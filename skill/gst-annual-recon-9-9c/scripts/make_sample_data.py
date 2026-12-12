#!/usr/bin/env python3
"""
Generate a DUMMY client data JSON (fictional business) to test / demonstrate the
template. Known differences are planted so every check has something to show:
  - Nov: one B2B invoice (80,000 @18%) in books but missing from GSTR-1
  - Jan: 3B 3.1(a) under-declared by 1,00,000 taxable (tax 18,000)
  - Jan: 3B filed 5 days late, no interest paid
  - May: a supplier's invoice (ITC 18,000) availed in 3B but not in 2B
  - Aug: blocked credit (s.17(5)) 9,000 availed and reversed in 4B(1) -> 7E
  - Mar: invoice ITC 18,000 availed in next FY (8C / Table 13)
Usage: python make_sample_data.py <out.json>
"""
import json
import sys

M = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"]
FYY = 2024


def due(i):
    y = FYY + (1 if i >= 9 else 0)
    m = (i + 3) % 12 + 1 + 1
    if m == 13:
        y, m = y + 1, 1
    return f"{y}-{m:02d}-20"


def build():
    books, g1, itc, g3b, g2b, ewb = [], [], [], {}, {}, {}
    for i, m in enumerate(M):
        b2b = 2000000 + i * 50000
        rows = [
            {"month": m, "code": "B2B", "rate": 18, "taxable": b2b, "cgst": b2b * 0.09, "sgst": b2b * 0.09, "ref": "Summary"},
            {"month": m, "code": "B2B", "rate": 18, "taxable": 400000, "igst": 72000, "ref": "Inter-state"},
            {"month": m, "code": "B2C", "rate": 12, "taxable": 300000, "cgst": 18000, "sgst": 18000, "ref": "B2CS"},
            {"month": m, "code": "EXEMPT", "rate": 0, "taxable": 50000, "ref": "Exempt"},
        ]
        if m in ("Jun", "Dec"):
            rows.append({"month": m, "code": "EXP_WOP", "rate": 0, "taxable": 500000, "ref": "LUT"})
        if m == "Sep":
            rows.append({"month": m, "code": "CN_TAX", "rate": 18, "taxable": 100000, "cgst": 9000, "sgst": 9000, "ref": "CN-07"})
        books += [dict(r) for r in rows]
        g1 += [dict(r, ref="GSTR-1") for r in rows]
        if m == "Nov":
            books.append({"month": m, "code": "B2B", "rate": 18, "taxable": 80000, "cgst": 7200, "sgst": 7200, "ref": "INV-NOV-88",
                          "remarks": "Missed in GSTR-1"})
        dom_tax = b2b + 400000 + 300000 - (100000 if m == "Sep" else 0)
        cg = b2b * 0.09 + 18000 - (9000 if m == "Sep" else 0)
        ig = 72000.0
        if m == "Jan":
            dom_tax -= 100000
            cg -= 9000
        zr = 500000 if m in ("Jun", "Dec") else 0
        # ITC in books
        inp = {"month": m, "nature": "DOM", "type": "Inputs", "rate": 18, "elig": "ELIGIBLE", "claim": m,
               "gstin": "33AAAPZ1111Q1Z1", "name": "Alpha Metals (dummy)", "inv_no": f"AM/{i + 1}",
               "taxable": 1200000, "cgst": 108000, "sgst": 108000, "in_2b": "Y"}
        svc = {"month": m, "nature": "DOM", "type": "Input Services", "rate": 18, "elig": "ELIGIBLE", "claim": m,
               "gstin": "29AABCS2222R1Z2", "name": "Beta Logistics (dummy)", "inv_no": f"BL/{i + 1}",
               "taxable": 200000, "igst": 36000, "in_2b": "Y"}
        rcm = {"month": m, "nature": "RCM_REG", "type": "Input Services", "rate": 18, "elig": "ELIGIBLE", "claim": m,
               "gstin": "33AAAFL3333S1Z3", "name": "Legal Associates (dummy)", "inv_no": f"LA/{i + 1}",
               "taxable": 30000, "cgst": 2700, "sgst": 2700, "in_2b": "N"}
        itc += [inp, svc, rcm]
        cg_itc, ig_itc = 108000.0, 36000.0
        b2b_c, b2b_i = 108000.0, 36000.0
        if m == "May":
            itc.append({"month": m, "nature": "DOM", "type": "Inputs", "rate": 18, "elig": "ELIGIBLE", "claim": m,
                        "gstin": "33AAAPG4444T1Z4", "name": "Gamma Traders (dummy)", "inv_no": "GT/55", "taxable": 100000,
                        "cgst": 9000, "sgst": 9000, "in_2b": "N", "remarks": "Supplier has not filed GSTR-1"})
            cg_itc += 9000
        if m == "Jul":
            itc.append({"month": m, "nature": "DOM", "type": "Capital Goods", "rate": 18, "elig": "ELIGIBLE", "claim": m,
                        "gstin": "27AAACM5555U1Z5", "name": "Machine Works (dummy)", "inv_no": "MW/9", "taxable": 500000,
                        "igst": 90000, "in_2b": "Y"})
            ig_itc += 90000
            b2b_i += 90000
        blocked = 0
        if m == "Aug":
            itc.append({"month": m, "nature": "DOM", "type": "Input Services", "rate": 18, "elig": "BLK_17_5", "claim": m,
                        "gstin": "33AAAPM6666V1Z6", "name": "Motor Service (dummy)", "inv_no": "MS/3", "taxable": 50000,
                        "cgst": 4500, "sgst": 4500, "in_2b": "Y", "remarks": "Car repair - s.17(5)"})
            cg_itc += 4500
            b2b_c += 4500
            blocked = 4500
        if m == "Mar":
            itc.append({"month": m, "nature": "DOM", "type": "Inputs", "rate": 18, "elig": "ELIGIBLE", "claim": "NEXTFY",
                        "gstin": "33AAAPZ1111Q1Z1", "name": "Alpha Metals (dummy)", "inv_no": "AM/13", "taxable": 100000,
                        "cgst": 9000, "sgst": 9000, "in_2b": "N", "remarks": "Received 30-Mar, availed in Apr 3B"})
        imp = 0
        if m == "Oct":
            itc.append({"month": m, "nature": "IMP_G", "type": "Inputs", "rate": 18, "elig": "ELIGIBLE", "claim": m,
                        "name": "Overseas supplier (dummy)", "inv_no": "BoE 1234567", "taxable": 400000, "igst": 72000, "in_2b": "Y"})
            imp = 72000
        # 3B
        out_c = cg
        rc_c = 2700.0
        cg_pay = out_c + rc_c
        ig_pay = ig
        net_c_itc = cg_itc + rc_c - blocked        # CGST ITC (incl. RCM) less 4B(1)
        net_i_itc = ig_itc + imp
        # utilisation: IGST ITC -> IGST liability, then CGST/SGST equally; CGST ITC -> CGST
        i_for_i = min(net_i_itc, ig_pay)
        rem_i = net_i_itc - i_for_i
        i_for_c = rem_i / 2
        c_for_c = min(net_c_itc, cg_pay - rc_c - i_for_c)
        cash_c = cg_pay - i_for_c - c_for_c
        filed = due(i) if m != "Jan" else f"{FYY + 1}-02-25"
        g3b[m] = {
            "31a_taxable": dom_tax, "31a_igst": ig, "31a_cgst": cg, "31a_sgst": cg,
            "31b_taxable": zr, "31c_taxable": 50000,
            "31d_taxable": 30000, "31d_cgst": 2700, "31d_sgst": 2700,
            "4a1_igst": imp, "4a3_cgst": 2700, "4a3_sgst": 2700,
            "4a5_igst": ig_itc, "4a5_cgst": cg_itc, "4a5_sgst": cg_itc,
            "4b1_cgst": blocked, "4b1_sgst": blocked,
            "pigst_payable": ig_pay, "pigst_itc_igst": i_for_i, "pigst_cash": ig_pay - i_for_i,
            "pcgst_payable": cg_pay, "pcgst_itc_igst": i_for_c, "pcgst_itc_cgst": c_for_c, "pcgst_cash": cash_c,
            "psgst_payable": cg_pay, "psgst_itc_igst": i_for_c, "psgst_itc_sgst": c_for_c, "psgst_cash": cash_c,
            "oth_filed_on": filed,
        }
        g2b[m] = {"b2b_taxable": 1400000, "b2b_igst": b2b_i, "b2b_cgst": b2b_c, "b2b_sgst": b2b_c,
                  "rcm_taxable": 0, "impg_taxable": 400000 if imp else 0, "impg_igst": imp}
        einv = b2b + 400000 + zr - (100000 if m == "Sep" else 0)
        ewb[m] = {"einv_taxable": einv - (50000 if m == "Apr" else 0), "einv_cgst": b2b * 0.09, "einv_sgst": b2b * 0.09,
                  "einv_igst": 72000, "ewb_out_value": round((b2b + 700000) * 1.15, 0)}
    agg = {}
    for r in books:
        k = (r["code"], r["rate"])
        sg = -1 if r["code"].startswith("CN") else 1
        a = agg.setdefault(k, {"taxable": 0, "igst": 0, "cgst": 0, "sgst": 0})
        for f in a:
            a[f] += sg * r.get(f, 0)
    def hsn_row(hsn, desc, uqc, qty, keys, rate):
        t = {f: sum(agg.get(k, {}).get(f, 0) for k in keys) for f in ("taxable", "igst", "cgst", "sgst")}
        return dict(hsn=hsn, desc=desc, uqc=uqc, qty=qty, rate=rate, conc="No", **t)
    hsn_out = [hsn_row("7308", "Structural steel fabrications", "KGS", 850000, [("B2B", 18), ("CN_TAX", 18)], 18),
               hsn_row("8481", "Valves", "NOS", 12000, [("B2C", 12)], 12),
               hsn_row("9983", "Exempt testing services", "OTH", 0, [("EXEMPT", 0)], 0),
               hsn_row("7308", "Exports under LUT", "KGS", 30000, [("EXP_WOP", 0)], 0)]
    tot_books = sum(r["taxable"] * (-1 if r["code"] == "CN_TAX" else 1) for r in books)
    data = {
        "cover": {"client_name": "Demo Engineering Traders (DUMMY DATA)", "gstin": "33AAAAA0000A1Z5",
                  "legal_name": "Demo Engineering Traders", "trade_name": "DET", "state": "Tamil Nadu", "fy": "2024-25",
                  "aato": 360000000, "freq": "Monthly", "basis": "Books", "itc_src": "Books", "tol": 100, "audit": "Yes",
                  "prepared_by": "Preparer", "prep_date": "2025-11-15"},
        "IN_Books_Sales": books, "IN_GSTR1": g1, "IN_Books_ITC": itc,
        "IN_GSTR3B": g3b, "IN_GSTR2B": g2b, "IN_EInv_EWB": ewb,
        "IN_HSN_Out": hsn_out,
        "IN_Adjustments": {
            "7E": {"cgst": 4500, "sgst": 4500},
            "13": {"cgst": 9000, "sgst": 9000},
            "19A": {"payable": 0, "paid": 0},
        },
        "IN_Financials": {
            "rev_ops": tot_books + 250000, "add_supply": 120000, "less_nonsupply": 0,
            "5B": 0, "5H": 250000, "5O": -120000,
            "12A": 0, "r6a": "Unbilled revenue at year end (5H) and scrap sales booked as other income",
            "r8a": "Nov invoice INV-NOV-88 omitted from GSTR-1 and 3B; tax paid via DRC-03",
            "r10a": "Short payment in Jan 3B and Nov omission - paid via DRC-03",
        },
        "Review_DRC03": {"payment_date": "2025-11-28", "include": {"1": "Y", "2": "Y", "3": "Y"}},
    }
    # 12A: ITC as per books = eligible availed + RCM (net of blocked)
    return data


if __name__ == "__main__":
    d = build()
    # books ITC total (eligible, availed in FY) for 12A
    tot = 0
    for r in d["IN_Books_ITC"]:
        if r["elig"] == "ELIGIBLE" and r["claim"] in M:
            tot += sum(r.get(h, 0) for h in ("igst", "cgst", "sgst", "cess"))
    d["IN_Financials"]["12A"] = tot + 18000  # includes Mar invoice booked in books (availed next FY)
    d["IN_Financials"]["12C"] = 18000
    Path = __import__("pathlib").Path
    Path(sys.argv[1] if len(sys.argv) > 1 else "sample_client.json").write_text(json.dumps(d, indent=1))
    print("ok")
