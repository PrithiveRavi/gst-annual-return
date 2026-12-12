#!/usr/bin/env python3
"""
Build the GST Year-End Reconciliation + GSTR-9 / GSTR-9C working template.

Usage:
    python build_template.py <output.xlsx>

Also writes <output>_map.json next to the workbook: the cell address of every
input field, used by fill_workbook.py.

Format basis: FORM GSTR-9 / GSTR-9C as amended for FY 2024-25 (56th GST Council,
Agenda item 6(h), Annexures C & D). FY 2025-26 is assumed to follow the same
structure (flagged on the Cover sheet).
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as CL
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation

# ----------------------------------------------------------------- styles
F_BASE = "Arial"
FONT = Font(name=F_BASE, size=10)
FONT_B = Font(name=F_BASE, size=10, bold=True)
FONT_T = Font(name=F_BASE, size=14, bold=True, color="1F3864")
FONT_H = Font(name=F_BASE, size=10, bold=True, color="FFFFFF")
FONT_IN = Font(name=F_BASE, size=10, color="0000FF")
FONT_LINK = Font(name=F_BASE, size=10, color="008000")
FONT_NOTE = Font(name=F_BASE, size=9, italic=True, color="595959")
FONT_EX = Font(name=F_BASE, size=9, italic=True, color="808080")
FONT_KEY = Font(name=F_BASE, size=8, color="A6A6A6")
FILL_H = PatternFill("solid", fgColor="1F4E78")
FILL_SEC = PatternFill("solid", fgColor="D9E1F2")
FILL_IN = PatternFill("solid", fgColor="FFF2CC")
FILL_TOT = PatternFill("solid", fgColor="EDEDED")
FILL_OK = PatternFill("solid", fgColor="E2EFDA")
THIN = Side(style="thin", color="BFBFBF")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
NUM = '#,##0.00;(#,##0.00);"-"'
NUM0 = '#,##0;(#,##0);"-"'
DATEF = "DD-MMM-YYYY"
WRAP = Alignment(wrap_text=True, vertical="top")
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)

MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"]
M0, M1, MT = 6, 17, 18          # month rows and total row on monthly sheets
L0, L1 = 6, 5005                # long-table data rows
H0, H1 = 6, 2005                # HSN data rows
MAP = {}                         # input map for fill script


def style_range(ws, rng, font=None, fill=None, fmt=None, border=True, align=None):
    for row in ws[rng]:
        for c in row:
            if font: c.font = font
            if fill: c.fill = fill
            if fmt: c.number_format = fmt
            if border: c.border = BOX
            if align: c.alignment = align


def title(ws, text, sub=None):
    ws["A1"] = text
    ws["A1"].font = FONT_T
    if sub:
        ws["A2"] = sub
        ws["A2"].font = FONT_NOTE
    ws.sheet_view.showGridLines = False


def hdr(ws, row, col, text, width=None):
    c = ws.cell(row=row, column=col, value=text)
    c.font = FONT_H
    c.fill = FILL_H
    c.alignment = CENTER
    c.border = BOX
    if width:
        ws.column_dimensions[CL(col)].width = width
    return c


def inp(c, fmt=NUM):
    c.font = FONT_IN
    c.fill = FILL_IN
    c.border = BOX
    if fmt:
        c.number_format = fmt


def fml(c, f, fmt=NUM, bold=False, fill=None, link=False):
    c.value = f
    c.font = FONT_LINK if link else (FONT_B if bold else FONT)
    c.border = BOX
    if fmt:
        c.number_format = fmt
    if fill:
        c.fill = fill


def add_dv(ws, formula, rng, allow_blank=True):
    dv = DataValidation(type="list", formula1=formula, allow_blank=allow_blank, showErrorMessage=True)
    ws.add_data_validation(dv)
    dv.add(rng)


def rng(sheet, col, r0, r1):
    return f"{sheet}!${col}${r0}:${col}${r1}"


# ------------------------------------------------------------- master data
OUT_CODES = [
    # code, description, GSTR-9 row, sign, bucket, e-invoice flag
    ("B2C", "Supplies to unregistered persons (B2CL + B2CS)", "4A", 1, "DOM", "N"),
    ("B2B", "Supplies to registered persons (B2B), incl. RCM-free B2B", "4B", 1, "DOM", "Y"),
    ("EXP_WP", "Exports on payment of tax (other than SEZ)", "4C", 1, "ZR", "Y"),
    ("SEZ_WP", "Supplies to SEZ on payment of tax", "4D", 1, "ZR", "Y"),
    ("DEEMED", "Deemed exports", "4E", 1, "DOM", "Y"),
    ("ADV", "Advances: tax paid, invoice not issued (net of adjustments)", "4F", 1, "DOM", "N"),
    ("ECO95_OP", "You are the ECO and pay tax u/s 9(5) on supplies through you", "4G1", 1, "ECO", "N"),
    ("CN_TAX", "Credit notes on taxable supplies (4B to 4E) - enter as positive", "4I", -1, "DOM", "Y"),
    ("DN_TAX", "Debit notes on taxable supplies (4B to 4E)", "4J", 1, "DOM", "Y"),
    ("AMD_TAX_UP", "Amendments increasing taxable supplies/tax", "4K", 1, "DOM", "N"),
    ("AMD_TAX_DN", "Amendments reducing taxable supplies/tax - enter as positive", "4L", -1, "DOM", "N"),
    ("EXP_WOP", "Exports without payment of tax (LUT/bond)", "5A", 1, "ZR", "Y"),
    ("SEZ_WOP", "Supplies to SEZ without payment of tax", "5B", 1, "ZR", "Y"),
    ("RCM_OUT", "Outward supplies on which recipient pays tax (RCM)", "5C", 1, "RCMOUT", "N"),
    ("ECO95_SUP", "Your supplies through ECO on which ECO pays tax u/s 9(5)", "5C1", 1, "ECOSUP", "N"),
    ("EXEMPT", "Exempted supplies", "5D", 1, "NT", "N"),
    ("NIL", "Nil-rated supplies", "5E", 1, "NT", "N"),
    ("NONGST", "Non-GST supplies (incl. 'no supply')", "5F", 1, "NG", "N"),
    ("CN_NT", "Credit notes on 5A-5F supplies - enter as positive", "5H", -1, "NT", "N"),
    ("DN_NT", "Debit notes on 5A-5F supplies", "5I", 1, "NT", "N"),
    ("AMD_NT_UP", "Amendments increasing non-taxable supplies", "5J", 1, "NT", "N"),
    ("AMD_NT_DN", "Amendments reducing non-taxable supplies - enter as positive", "5K", -1, "NT", "N"),
]
C0, C1 = 5, 5 + len(OUT_CODES) - 1   # Codes!A5:A26
SIGN_COLS = {  # column on Codes sheet -> rule
    "G": ("DOM", "Domestic taxable: 3B 3.1(a)"),
    "H": ("ZR", "Zero rated: 3B 3.1(b)"),
    "I": ("NT", "Nil/exempt: 3B 3.1(c)"),
    "J": ("NG", "Non-GST: 3B 3.1(e)"),
    "K": ("ECO", "ECO pays u/s 9(5): 3B 3.1.1(i)"),
    "L": ("ECOSUP", "Supplier via ECO u/s 9(5): 3B 3.1.1(ii)"),
    "M": ("RCMOUT", "Outward RCM supplies"),
    "N": ("TAXLIAB", "All tax-bearing supplies (DOM+ZR+ECO)"),
    "O": ("TURNOVER", "Total turnover (all except ECO 9(5))"),
    "P": ("EINV", "E-invoice-able documents"),
}
ITC_NATURE = [
    ("DOM", "Domestic inward supplies (forward charge) incl. services from SEZ -> 6B / 4A(5)"),
    ("RCM_URD", "RCM from unregistered persons -> 6C / 4A(3)"),
    ("RCM_REG", "RCM from registered persons -> 6D / 4A(3)"),
    ("IMP_G", "Import of goods incl. goods from SEZ -> 6E / 4A(1)"),
    ("IMP_S", "Import of services -> 6F / 4A(2)"),
    ("ISD", "Credit from Input Service Distributor -> 6G / 4A(4)"),
]
ITC_TYPE = ["Inputs", "Capital Goods", "Input Services"]
ELIG = [("ELIGIBLE", "Eligible ITC"), ("BLK_17_5", "Blocked u/s 17(5)"), ("INELIG_OTHER", "Other ineligible (s.16(4), POS, non-business)")]
CLAIM = MONTHS + ["NEXTFY", "NOTAVAILED", "LAPSED"]
RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40]


# ================================================================== COVER
def build_cover(wb):
    ws = wb.active
    ws.title = "Cover"
    title(ws, "GST Year-End Reconciliation + GSTR-9 / GSTR-9C Working File",
          "Format basis: GSTR-9 / 9C as amended for FY 2024-25 (56th GST Council, Agenda 6(h), Annex C & D)")
    ws.column_dimensions["A"].width = 3
    ws.column_dimensions["B"].width = 44
    ws.column_dimensions["C"].width = 34
    ws.column_dimensions["D"].width = 70
    ws["B3"] = "Client details (fill the yellow cells)"
    ws["B3"].font = FONT_B
    fields = [
        ("client_name", "Client name", None, "Sample: ABC Traders"),
        ("gstin", "GSTIN", None, "33AAAAA0000A1Z5"),
        ("legal_name", "Legal name (as per registration)", None, ""),
        ("trade_name", "Trade name (if any)", None, ""),
        ("state", "State", None, "Tamil Nadu"),
        ("fy", "Financial year", "fy", "Select 2024-25 or 2025-26"),
        ("aato", "Aggregate annual turnover of PAN (Rs.)", "num", "All-India AATO decides GSTR-9 / 9C applicability"),
        ("freq", "GSTR-3B filing frequency", "freq", "Monthly or QRMP (drives due dates in R3_TaxPaid)"),
        ("basis", "Part II (Tables 4 & 5) basis", "basis", "Books = from IN_Books_Sales; GSTR-1 = from IN_GSTR1. The other source is shown alongside."),
        ("itc_src", "Table 6 ITC break-up basis", "itcsrc", "Books = 6B-6D from IN_Books_ITC; 3B = 6B 'Inputs' is the 3B residual (6J forced to nil for 6B)"),
        ("tol", "Tolerance for checks (Rs.)", "num", "Differences up to this amount are marked OK"),
        ("audit", "Liable to audit under any Act? (9C Table 4)", "yn", ""),
        ("prepared_by", "Prepared by", None, ""),
        ("prep_date", "Date of preparation", "date", ""),
    ]
    r = 4
    for key, label, kind, note in fields:
        ws.cell(row=r, column=2, value=label).font = FONT
        c = ws.cell(row=r, column=3)
        inp(c, NUM0 if kind == "num" else (DATEF if kind == "date" else "@"))
        ws.cell(row=r, column=4, value=note).font = FONT_NOTE
        MAP.setdefault("Cover", {})[key] = f"C{r}"
        r += 1
    ws["C9"] = "2024-25"
    ws["C11"] = "Monthly"
    ws["C12"] = "Books"
    ws["C13"] = "Books"
    ws["C14"] = 100
    ws["C15"] = "Yes"
    add_dv(ws, "=Codes!$Y$5:$Y$6", "C9")
    add_dv(ws, '"Monthly,QRMP"', "C11")
    add_dv(ws, '"Books,GSTR-1"', "C12")
    add_dv(ws, '"Books,3B"', "C13")
    add_dv(ws, '"Yes,No"', "C15")
    for nm, ref in [("FY", "$C$9"), ("AATO", "$C$10"), ("FREQ", "$C$11"), ("BASIS", "$C$12"),
                    ("ITCSRC", "$C$13"), ("TOL", "$C$14")]:
        wb.defined_names[nm] = DefinedName(nm, attr_text=f"Cover!{ref}")

    r += 1
    ws.cell(row=r, column=2, value="Derived").font = FONT_B
    r += 1
    derived = [
        ("FY start year", "=VALUE(LEFT(FY,4))", "0"),
        ("GSTR-9 applicability", '=IF(AATO>20000000,"Mandatory (AATO above Rs. 2 crore)","Optional - exempt (AATO up to Rs. 2 crore)")', "@"),
        ("GSTR-9C applicability", '=IF(AATO>50000000,"Mandatory - self-certified (AATO above Rs. 5 crore)","Not required (AATO up to Rs. 5 crore)")', "@"),
        ("Due date of GSTR-9 / 9C", "=DATE(C20+1,12,31)", DATEF),
        ("Next-FY cut-off: s.16(4) ITC / s.34 CN / s.37 amendments", "=DATE(C20+1,11,30)", DATEF),
        ("Format note", '=IF(FY="2024-25","Per notified FY 2024-25 format (56th GSTC: 6A1/6A2, 8H1, 4G1/5C1, 9C Table 17)","FY 2025-26: structure assumed same as FY 2024-25 - verify against the notified form; 40% slab added")', "@"),
    ]
    for label, f, fmt in derived:
        ws.cell(row=r, column=2, value=label).font = FONT
        fml(ws.cell(row=r, column=3), f, fmt)
        r += 1
    ws["C25"].alignment = WRAP
    ws.row_dimensions[25].height = 40
    wb.defined_names["FYSTART"] = DefinedName("FYSTART", attr_text="Cover!$C$20")

    r += 1
    ws.cell(row=r, column=2, value="Legend").font = FONT_B
    r += 1
    c = ws.cell(row=r, column=2, value="Yellow fill, blue text = input / paste area")
    inp(c, None)
    r += 1
    ws.cell(row=r, column=2, value="Black text = formula - do not overwrite").font = FONT
    r += 1
    ws.cell(row=r, column=2, value="Green text = pulled from another sheet").font = FONT_LINK
    r += 1
    ws.cell(row=r, column=2, value="Grey italic row above headers = example of expected format (not counted)").font = FONT_EX
    r += 2
    ws.cell(row=r, column=2, value="Sheet index & order of work").font = FONT_B
    r += 1
    sheets = [
        ("Codes", "Reference lists: outward supply codes -> GSTR-9 rows, ITC nature codes, months, rates"),
        ("IN_Books_Sales", "1. Paste sales register (summary or invoice-wise) with Month + Code + Rate"),
        ("IN_GSTR1", "2. Paste GSTR-1 / IFF / GSTR-1A data in the same layout (incl. amendments, CN/DN)"),
        ("IN_GSTR3B", "3. Monthly GSTR-3B figures incl. Table 6.1 payment and filing date"),
        ("IN_GSTR2B", "4. Monthly GSTR-2B summary (ITC available)"),
        ("IN_Books_ITC", "5. Purchase / ITC register with nature, type, eligibility and month availed in 3B"),
        ("IN_HSN_Out / IN_HSN_In", "6. HSN summaries for Tables 17 / 18"),
        ("IN_EInv_EWB", "7. E-invoice, e-way bill, GSTR-7 TDS and GSTR-8 TCS monthly values"),
        ("IN_Adjustments", "8. ITC reversals by rule (Table 7), 6A1, 6H, 8E/8F, Part V, Tables 15/16/19"),
        ("IN_Financials", "9. Audited turnover and 9C adjustments, ITC per books, reasons"),
        ("R1_Outward", "Recon: Books vs GSTR-1 vs 3B (taxable, zero-rated, exempt, ECO, e-invoice)"),
        ("R2_ITC", "Recon: Books vs GSTR-2B vs 3B ITC, imports, RCM, ISD, reversals"),
        ("R3_TaxPaid", "Recon: liability vs payment, delay interest @18% and late fee"),
        ("GSTR9", "Ready-to-key GSTR-9 (all tables, FY 2024-25 format)"),
        ("GSTR9C", "Ready-to-key GSTR-9C (self-certified reconciliation statement)"),
        ("Review_DRC03", "Exception checks (OK / REVIEW) and DRC-03 additional liability working"),
        ("IN_Portal_GSTR9", "Portal GSTR-9 (system drafted / filed) vs this working, row by row"),
        ("Alerts_Officer", "Law / Council changes for the FY and possible assessment by the officer, table by table"),
    ]
    for s, d in sheets:
        ws.cell(row=r, column=2, value=s).font = FONT_B
        ws.cell(row=r, column=3, value=d).font = FONT
        ws.merge_cells(start_row=r, start_column=3, end_row=r, end_column=4)
        r += 1
    r += 1
    ws.cell(row=r, column=2, value="Sign convention").font = FONT_B
    r += 1
    for t in ["Enter credit notes and 'reducing' amendments as POSITIVE amounts with the CN / AMD_..._DN code; the code applies the minus sign.",
              "In IN_GSTR2B, CDNR (supplier credit notes) is entered as a NEGATIVE amount, as shown on the portal.",
              "All amounts in Rupees. Tax columns in input sheets follow portal order of that return (3B/2B: IGST, CGST, SGST; GSTR-9: CGST, SGST, IGST)."]:
        ws.cell(row=r, column=2, value=t).font = FONT_NOTE
        ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=4)
        r += 1


# ================================================================== CODES
def build_codes(wb):
    ws = wb.create_sheet("Codes")
    title(ws, "Codes & reference lists", "Do not change codes; descriptions may be edited. Sign columns are formulas.")
    heads = ["Code", "Description", "GSTR-9 row", "Sign", "Bucket", "E-inv?"] + [f"Sign_{v[0]}" for v in SIGN_COLS.values()]
    for i, h in enumerate(heads, 1):
        hdr(ws, 4, i, h, 14 if i != 2 else 52)
    for i, (code, desc, row9, sign, bucket, einv) in enumerate(OUT_CODES):
        r = C0 + i
        for j, v in enumerate([code, desc, row9, sign, bucket, einv], 1):
            c = ws.cell(row=r, column=j, value=v)
            c.font = FONT
            c.border = BOX
        for col, (rule, _) in SIGN_COLS.items():
            if rule == "TAXLIAB":
                f = f'=IF(OR($E{r}="DOM",$E{r}="ZR",$E{r}="ECO"),$D{r},0)'
            elif rule == "TURNOVER":
                f = f'=IF($E{r}="ECO",0,$D{r})'
            elif rule == "EINV":
                f = f'=IF($F{r}="Y",$D{r},0)'
            else:
                f = f'=IF($E{r}="{rule}",$D{r},0)'
            fml(ws[f"{col}{r}"], f, "0")
    r = C1 + 2
    for col, (rule, d) in SIGN_COLS.items():
        ws[f"{col}{r}"] = d
        ws[f"{col}{r}"].font = FONT_NOTE
        ws[f"{col}{r}"].alignment = Alignment(text_rotation=90, vertical="bottom")
    ws.row_dimensions[r].height = 150

    lists = [("R", "Months", MONTHS), ("S", "ITC nature", [n for n, _ in ITC_NATURE]),
             ("T", "Nature meaning", [d for _, d in ITC_NATURE]), ("U", "ITC type", ITC_TYPE),
             ("V", "Eligibility", [e for e, _ in ELIG]), ("W", "Claim status", CLAIM),
             ("X", "Rates %", RATES), ("Y", "FY", ["2024-25", "2025-26"])]
    for col, h, vals in lists:
        hdr(ws, 4, ws[f"{col}1"].column, h, 60 if col == "T" else 13)
        for i, v in enumerate(vals):
            c = ws[f"{col}{5 + i}"]
            c.value = v
            c.font = FONT
            c.border = BOX
    ws["W20"] = "Claim status: month in which ITC was availed in GSTR-3B; NEXTFY = availed in next FY by 30-Nov (8C); NOTAVAILED = not availed (8E/8F); LAPSED = time-barred u/s 16(4)."
    ws["W20"].font = FONT_NOTE
    ws.freeze_panes = "A5"


# ======================================================== LONG INPUT TABLES
def build_long(wb, name, ttl, sub, cols, r0, r1, example, dvs):
    """cols: list of (key, header, width, fmt)."""
    ws = wb.create_sheet(name)
    title(ws, ttl, sub)
    ws["A2"] = (sub or "") + "  |  Grey row 3 = example of the expected format (not counted)."
    for j, (key, h, w, fmt) in enumerate(cols, 1):
        hdr(ws, 5, j, h, w)
        k = ws.cell(row=4, column=j, value=key)
        k.font = FONT_KEY
        if example and j <= len(example):
            e = ws.cell(row=3, column=j + 0, value=None)
    # example row (row 3, beside the 'Example:' label we shift by placing in row 3 cols)
    if example:
        for j, v in enumerate(example, 1):
            c = ws.cell(row=3, column=j, value=v)
            c.font = FONT_EX
    ws.row_dimensions[4].hidden = True
    for j, (key, h, w, fmt) in enumerate(cols, 1):
        col = CL(j)
        for r in range(r0, r1 + 1):
            c = ws.cell(row=r, column=j)
            c.fill = FILL_IN
            c.font = FONT_IN
            if fmt:
                c.number_format = fmt
    for col, formula in dvs:
        add_dv(ws, formula, f"{col}{r0}:{col}{r1}")
    ws.freeze_panes = ws.cell(row=r0, column=1)
    MAP[name] = {"first_row": r0, "last_row": r1, "columns": {k: CL(j) for j, (k, *_ ) in enumerate(cols, 1)}}
    return ws


def build_inputs_long(wb):
    sales_cols = [("month", "Month", 8, "@"), ("code", "Supply code (see Codes)", 14, "@"),
                  ("rate", "Rate %", 8, "0.00"), ("hsn", "HSN/SAC (optional)", 12, "@"),
                  ("ref", "Doc no / GSTR-1 section / ref", 22, "@"), ("taxable", "Taxable value", 16, NUM),
                  ("igst", "IGST", 14, NUM), ("cgst", "CGST", 14, NUM), ("sgst", "SGST/UTGST", 14, NUM),
                  ("cess", "Cess", 12, NUM), ("remarks", "Remarks", 30, "@")]
    dvs = [("A", "=Codes!$R$5:$R$16"), ("B", f"=Codes!$A${C0}:$A${C1}"), ("C", "=Codes!$X$5:$X$17")]
    build_long(wb, "IN_Books_Sales", "Input 1 - Sales as per books",
               "One row per invoice, or one summary row per Month x Code x Rate. Codes map to GSTR-9 rows (see Codes). "
               "Credit notes: code CN_TAX / CN_NT with POSITIVE amounts.",
               sales_cols, L0, L1, ["Apr", "B2B", 18, "8471", "Summary", 1000000, 0, 90000, 90000, 0, "Example only"], dvs)
    build_long(wb, "IN_GSTR1", "Input 2 - As per GSTR-1 / IFF / GSTR-1A (portal)",
               "Same layout as IN_Books_Sales. Put amendments of FY months filed in the FY under AMD_* codes in the month of filing. "
               "B2CS / B2CL -> B2C; CDNR / CDNUR -> CN_TAX / DN_TAX; EXPWP -> EXP_WP; AT less ATADJ -> ADV; Table 14/15 -> ECO95_*.",
               sales_cols, L0, L1, ["Apr", "B2B", 18, "", "B2B", 995000, 0, 89550, 89550, 0, "Example only"], dvs)
    itc_cols = [("month", "Month booked", 8, "@"), ("nature", "Nature (see Codes)", 11, "@"),
                ("type", "Type", 14, "@"), ("rate", "Rate %", 7, "0.00"),
                ("elig", "Eligibility", 14, "@"), ("claim", "Availed in 3B (month / status)", 14, "@"),
                ("gstin", "Supplier GSTIN", 17, "@"), ("name", "Supplier name", 24, "@"),
                ("inv_no", "Invoice / BoE no", 14, "@"), ("inv_date", "Invoice date", 12, DATEF),
                ("taxable", "Taxable value", 15, NUM), ("igst", "IGST", 13, NUM), ("cgst", "CGST", 13, NUM),
                ("sgst", "SGST/UTGST", 13, NUM), ("cess", "Cess", 11, NUM), ("in_2b", "In 2B? (Y/N)", 9, "@"),
                ("remarks", "Remarks", 28, "@")]
    dvs = [("A", "=Codes!$R$5:$R$16"), ("B", "=Codes!$S$5:$S$10"), ("C", "=Codes!$U$5:$U$7"),
           ("D", "=Codes!$X$5:$X$17"), ("E", "=Codes!$V$5:$V$7"), ("F", "=Codes!$W$5:$W$19"), ("P", '"Y,N"')]
    build_long(wb, "IN_Books_ITC", "Input 5 - Purchase / ITC register as per books",
               "One row per invoice/BoE (preferred, enables 2B matching) or summary per Month x Nature x Type x Eligibility x Claim status. "
               "'Availed in 3B' = 3B month in which ITC was taken; NEXTFY / NOTAVAILED / LAPSED otherwise.",
               itc_cols, L0, L1, ["Apr", "DOM", "Inputs", 18, "ELIGIBLE", "Apr", "33BBBBB1111B1Z2", "XYZ Suppliers",
                                   "INV/101", None, 500000, 0, 45000, 45000, 0, "Y", "Example only"], dvs)
    hsn_cols = [("hsn", "HSN/SAC", 12, "@"), ("desc", "Description", 30, "@"), ("uqc", "UQC", 8, "@"),
                ("qty", "Total quantity", 14, "#,##0.000"), ("taxable", "Taxable value", 16, NUM),
                ("rate", "Rate %", 8, "0.00"), ("igst", "IGST", 14, NUM), ("cgst", "CGST", 14, NUM),
                ("sgst", "SGST/UTGST", 14, NUM), ("cess", "Cess", 12, NUM), ("conc", "Concessional rate? (Yes/No)", 12, "@")]
    build_long(wb, "IN_HSN_Out", "Input 6a - HSN summary of OUTWARD supplies (GSTR-9 Table 17)",
               "From GSTR-1 Table 12 (annual, net of CN) or books. One row per HSN x UQC x Rate. Column order follows the Table 17 offline-tool layout.",
               hsn_cols, H0, H1, ["8471", "Computers", "NOS", 120, 1000000, 18, 0, 90000, 90000, 0, "No"], [("F", "=Codes!$X$5:$X$17"), ("K", '"Yes,No"')])
    build_long(wb, "IN_HSN_In", "Input 6b - HSN summary of INWARD supplies (GSTR-9 Table 18 - optional for FY 2024-25)",
               "From purchase register. Optional per 56th GSTC Annexure A.",
               hsn_cols, H0, H1, ["8473", "Parts", "NOS", 500, 400000, 18, 0, 36000, 36000, 0, "No"], [("F", "=Codes!$X$5:$X$17"), ("K", '"Yes,No"')])


# ====================================================== MONTHLY INPUT GRIDS
G3B = [
    ("31a", "3.1(a) Outward taxable (other than zero/nil/exempt)", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("31b", "3.1(b) Zero rated (exports & SEZ, with/without tax)", ["taxable", "igst", "cess"]),
    ("31c", "3.1(c) Nil rated & exempted", ["taxable"]),
    ("31d", "3.1(d) Inward supplies liable to RCM", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("31e", "3.1(e) Non-GST outward", ["taxable"]),
    ("311i", "3.1.1(i) ECO pays u/s 9(5) - ECO reports", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("311ii", "3.1.1(ii) Supplied via ECO u/s 9(5)", ["taxable"]),
    ("4a1", "4A(1) Import of goods", ["igst", "cess"]),
    ("4a2", "4A(2) Import of services", ["igst", "cess"]),
    ("4a3", "4A(3) Inward RCM (other than imports)", ["igst", "cgst", "sgst", "cess"]),
    ("4a4", "4A(4) From ISD", ["igst", "cgst", "sgst", "cess"]),
    ("4a5", "4A(5) All other ITC", ["igst", "cgst", "sgst", "cess"]),
    ("4b1", "4B(1) Reversed - r.38/42/43 & s.17(5)", ["igst", "cgst", "sgst", "cess"]),
    ("4b2", "4B(2) Reversed - others", ["igst", "cgst", "sgst", "cess"]),
    ("4d1", "4D(1) ITC reclaimed (reversed earlier in 4B(2))", ["igst", "cgst", "sgst", "cess"]),
    ("4d2", "4D(2) Ineligible - s.16(4) & POS", ["igst", "cgst", "sgst", "cess"]),
    ("pigst", "6.1 IGST (payable incl. RCM)", ["payable", "itc_igst", "itc_cgst", "itc_sgst", "cash"]),
    ("pcgst", "6.1 CGST (payable incl. RCM)", ["payable", "itc_igst", "itc_cgst", "cash"]),
    ("psgst", "6.1 SGST/UTGST (payable incl. RCM)", ["payable", "itc_igst", "itc_sgst", "cash"]),
    ("pcess", "6.1 Cess (payable incl. RCM)", ["payable", "itc_cess", "cash"]),
    ("oth", "Interest, late fee, filing", ["interest", "latefee", "filed_on"]),
]
G2B = [
    ("b2b", "B2B + B2BA + ECO (ITC available, forward charge)", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("cdnr", "B2B-CDNR + CDNRA (credit notes as NEGATIVE)", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("isd", "ISD + ISDA", ["igst", "cgst", "sgst", "cess"]),
    ("impg", "IMPG (imports, BoE)", ["taxable", "igst", "cess"]),
    ("impgsez", "IMPGSEZ (goods from SEZ)", ["taxable", "igst", "cess"]),
    ("rcm", "B2B - reverse charge (info only)", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("na", "ITC not available / rejected (info only)", ["igst", "cgst", "sgst", "cess"]),
]
GEW = [
    ("einv", "E-invoice (IRN) - net of CN, B2B + exports + SEZ", ["taxable", "igst", "cgst", "sgst", "cess"]),
    ("ewb", "E-way bills generated", ["out_value", "in_value"]),
    ("tcs", "GSTR-8 TCS by e-commerce operators", ["net_value", "igst", "cgst", "sgst"]),
    ("tds", "GSTR-7 TDS deducted by Govt. deductors", ["value", "igst", "cgst", "sgst"]),
]
LABEL = {"taxable": "Taxable value", "igst": "IGST", "cgst": "CGST", "sgst": "SGST/UTGST", "cess": "Cess",
         "payable": "Tax payable", "itc_igst": "Paid - IGST ITC", "itc_cgst": "Paid - CGST ITC",
         "itc_sgst": "Paid - SGST ITC", "itc_cess": "Paid - Cess ITC", "cash": "Paid in cash",
         "interest": "Interest paid (cash)", "latefee": "Late fee paid (cash)", "filed_on": "Date filed",
         "out_value": "Outward EWB value", "in_value": "Inward EWB value", "net_value": "Net value of supplies",
         "value": "Value"}

COLS = {}   # sheet -> key -> column letter


def build_monthly(wb, name, ttl, sub, groups, example):
    ws = wb.create_sheet(name)
    title(ws, ttl, sub)
    hdr(ws, 4, 1, "Group ->", 9)
    hdr(ws, 5, 1, "Month", 9)
    col = 2
    COLS[name] = {}
    for g, glabel, fields in groups:
        start = col
        for f in fields:
            hdr(ws, 5, col, LABEL[f], 13 if f != "filed_on" else 13)
            key = f"{g}_{f}"
            COLS[name][key] = CL(col)
            ws.cell(row=3, column=col, value=key).font = FONT_KEY
            col += 1
        ws.merge_cells(start_row=4, start_column=start, end_row=4, end_column=col - 1)
        hdr(ws, 4, start, glabel)
    ws.row_dimensions[4].height = 42
    ws.row_dimensions[5].height = 30
    last = col - 1
    for i, m in enumerate(MONTHS):
        r = M0 + i
        c = ws.cell(row=r, column=1, value=m)
        c.font = FONT_B
        c.border = BOX
        for j in range(2, last + 1):
            key = [k for k, v in COLS[name].items() if v == CL(j)][0]
            inp(ws.cell(row=r, column=j), DATEF if key.endswith("filed_on") else NUM)
    c = ws.cell(row=MT, column=1, value="Total")
    c.font = FONT_B
    c.fill = FILL_TOT
    for j in range(2, last + 1):
        key = [k for k, v in COLS[name].items() if v == CL(j)][0]
        if key.endswith("filed_on"):
            continue
        fml(ws.cell(row=MT, column=j), f"=SUM({CL(j)}{M0}:{CL(j)}{M1})", bold=True, fill=FILL_TOT)
    if example:
        ws.cell(row=MT + 2, column=1, value=example).font = FONT_EX
    ws.freeze_panes = "B6"
    MAP[name] = {"month_rows": {m: M0 + i for i, m in enumerate(MONTHS)}, "columns": dict(COLS[name])}
    return ws


def g3(key, row=MT):
    return f"IN_GSTR3B!${COLS['IN_GSTR3B'][key]}${row}" if row == MT else f"IN_GSTR3B!{COLS['IN_GSTR3B'][key]}{row}"


def g2(key, row=MT):
    return f"IN_GSTR2B!${COLS['IN_GSTR2B'][key]}${row}" if row == MT else f"IN_GSTR2B!{COLS['IN_GSTR2B'][key]}{row}"


def ge(key, row=MT):
    return f"IN_EInv_EWB!{COLS['IN_EInv_EWB'][key]}{row}"


# =================================================== KEYED INPUT SECTIONS
SEC = {}  # sheet -> key -> {field: cell}


def build_sections(ws, sheet, start_row, sections):
    r = start_row
    SEC.setdefault(sheet, {})
    ws.column_dimensions["A"].width = 9
    ws.column_dimensions["B"].width = 62
    for stitle, fields, rows in sections:
        c = ws.cell(row=r, column=1, value=stitle)
        c.font = FONT_B
        c.fill = FILL_SEC
        for j in range(2, 3 + len(fields)):
            ws.cell(row=r, column=j).fill = FILL_SEC
        r += 1
        hdr(ws, r, 1, "Key")
        hdr(ws, r, 2, "Particulars")
        for j, f in enumerate(fields):
            hdr(ws, r, 3 + j, LABEL.get(f, f), 15)
        r += 1
        for key, label in rows:
            ws.cell(row=r, column=1, value=key).font = FONT_KEY
            lc = ws.cell(row=r, column=2, value=label)
            lc.font = FONT
            lc.alignment = WRAP
            SEC[sheet][key] = {}
            for j, f in enumerate(fields):
                c = ws.cell(row=r, column=3 + j)
                inp(c, "@" if f == "text" else NUM)
                SEC[sheet][key][f] = f"{CL(3 + j)}{r}"
            r += 1
        r += 1
    MAP[sheet] = SEC[sheet]
    return r


def adj(key, f):
    return f"IN_Adjustments!${SEC['IN_Adjustments'][key][f][0]}${SEC['IN_Adjustments'][key][f][1:]}"


def fin(key, f="amount"):
    a = SEC["IN_Financials"][key][f]
    return f"IN_Financials!${a[0]}${a[1:]}"


LABEL.update({"text": "Text", "amount": "Amount (Rs.)", "paid": "Paid", "interest": "Interest", "penalty": "Penalty",
              "latefee": "Late fee / others", "total_itc": "Total ITC", "eligible_itc": "Eligible ITC availed",
              "payable": "Payable", "paid_cash": "Paid (cash)"})
H4 = ["cgst", "sgst", "igst", "cess"]


def build_adjustments(wb):
    ws = wb.create_sheet("IN_Adjustments")
    title(ws, "Input 8 - Adjustments & disclosures for GSTR-9",
          "Tax columns follow GSTR-9 order (Central, State/UT, Integrated, Cess). Leave blank if nil.")
    sections = [
        ("Part III - ITC items not derivable from returns", H4, [
            ("6A1", "6A1 ITC of preceding FY availed in this FY's 3B (Apr-Oct, filed by 30-Nov) - incl. reclaims of non-r.37/37A reversals of earlier years"),
            ("6H", "6H ITC reclaimed in the FY (FY 2024-25 onwards: only the reclaimed portion; first availment stays in 6B). Include r.37/37A reclaims of earlier years"),
            ("6K", "6K Transition credit through TRAN-I"), ("6L", "6L Transition credit through TRAN-II"),
            ("6M", "6M ITC availed through ITC-01 / ITC-02 / ITC-02A"),
            ("7A", "7A Reversal - Rule 37 (non-payment within 180 days)"), ("7A1", "7A1 Reversal - Rule 37A (supplier did not file 3B)"),
            ("7A2", "7A2 Reversal - Rule 38 (banking company)"), ("7B", "7B Reversal - Rule 39 (ISD)"),
            ("7C", "7C Reversal - Rule 42 (common inputs/services)"), ("7D", "7D Reversal - Rule 43 (common capital goods)"),
            ("7E", "7E Reversal - Section 17(5) (only if availed in 4A and reversed)"), ("7F", "7F Reversal of TRAN-I credit"),
            ("7G", "7G Reversal of TRAN-II credit"), ("7H", "7H Other reversals (ITC-03 etc.) - specify in remarks"),
            ("8A_ovr", "8A PORTAL - ITC as per portal Table 8A file (blank = IN_GSTR2B B2B + CDNR); use import_returns.py on the R9_8A file"),
            ("8C_ovr", "8C OVERRIDE - ITC of this FY availed in next FY (blank = IN_Books_ITC 'NEXTFY', DOM)"),
            ("8E", "8E ITC available but not availed"), ("8F", "8F ITC available but ineligible"),
            ("8G_ovr", "8G OVERRIDE - IGST paid on imports incl. SEZ (blank = 2B IMPG + IMPGSEZ); use IGST & Cess columns"),
            ("8H1", "8H1 Out of 8G, import IGST availed in NEXT FY (use IGST & Cess columns)"),
        ]),
        ("Table 9 - penalty and other amounts", ["payable", "paid_cash"], [
            ("9_pen", "Penalty"), ("9_oth", "Other")]),
        ("Part V - transactions of the FY declared in next FY (Apr-Oct, filed by 30-Nov)", ["taxable"] + H4, [
            ("10", "10 Supplies / tax declared through invoices, debit notes, amendments (+)"),
            ("11", "11 Supplies / tax reduced through amendments, credit notes (-) - enter positive"),
            ("12", "12 Reversal of ITC of this FY in the next FY"),
            ("13", "13 ITC of this FY availed in the next FY"),
        ]),
        ("Table 14 - differential tax paid on account of 10 & 11", ["payable", "paid"], [
            ("14_igst", "Integrated tax"), ("14_cgst", "Central tax"), ("14_sgst", "State/UT tax"),
            ("14_cess", "Cess"), ("14_int", "Interest")]),
        ("Table 15 - demands and refunds (optional for FY 2024-25)", ["cgst", "sgst", "igst", "cess", "interest", "penalty", "latefee"], [
            ("15A", "15A Total refund claimed"), ("15B", "15B Total refund sanctioned"), ("15C", "15C Total refund rejected"),
            ("15D", "15D Total refund pending"), ("15E", "15E Total demand of taxes"), ("15F", "15F Taxes paid against 15E"),
            ("15G", "15G Demands pending out of 15E")]),
        ("Table 16 - composition, deemed supply, approval basis (optional)", ["taxable"] + H4, [
            ("16A", "16A Supplies received from composition taxpayers"), ("16B", "16B Deemed supply u/s 143 (job work)"),
            ("16C", "16C Goods sent on approval basis but not returned")]),
        ("Table 19 - late fee payable and paid (GSTR-9)", ["payable", "paid"], [
            ("19A", "19A Central tax"), ("19B", "19B State tax")]),
    ]
    end = build_sections(ws, "IN_Adjustments", 4, sections)
    ws.cell(row=end, column=1, value="Remarks / basis for 7H and overrides:").font = FONT_B
    inp(ws.cell(row=end + 1, column=1), "@")
    ws.merge_cells(start_row=end + 1, start_column=1, end_row=end + 4, end_column=6)
    MAP["IN_Adjustments"]["remarks"] = {"text": f"A{end + 1}"}


def build_financials(wb):
    ws = wb.create_sheet("IN_Financials")
    title(ws, "Input 9 - Audited financials & GSTR-9C inputs",
          "Fixed-sign rows (+/-): enter POSITIVE amounts, the form sign is applied. Rows M, N, O: enter with sign.")
    rate_rows = [("t11_5", "5%"), ("t11_6", "6%"), ("t11_12", "12%"), ("t11_18", "18%"), ("t11_28", "28%"),
                 ("t11_40", "40% (FY 2025-26)"), ("t11_3", "3%"), ("t11_025", "0.25%"), ("t11_01", "0.10%"),
                 ("t11_oth", "Others"), ("t11_eco", "Supplies where ECO pays u/s 9(5)"),
                 ("t11_int", "Interest"), ("t11_lf", "Late fee"), ("t11_pen", "Penalty"), ("t11_others", "Others (specify)")]
    sections = [
        ("Turnover per audited financial statements (working for 9C Table 5A)", ["amount"], [
            ("rev_ops", "Revenue from operations (net of GST) as per audited P&L"),
            ("add_supply", "Add: other income that is a supply (scrap, sale of fixed assets, rent, commission etc.)"),
            ("less_nonsupply", "Less: items in revenue that are not supplies (interest, dividend, subsidy, etc.)"),
            ("less_other_gstin", "Less: turnover of other GSTINs / states under the same PAN"),
        ]),
        ("9C Table 5 - adjustments to audited turnover", ["amount"], [
            ("5B", "5B (+) Unbilled revenue at the beginning of FY"), ("5C", "5C (+) Unadjusted advances at the end of FY"),
            ("5D", "5D (+) Deemed supply under Schedule I"), ("5E", "5E (-) Credit notes issued after FY-end but reflected in annual return"),
            ("5F", "5F (+) Trade discounts in AFS not permissible under GST"), ("5G", "5G (-) Turnover Apr-Jun 2017 (NA)"),
            ("5H", "5H (-) Unbilled revenue at the end of FY"), ("5I", "5I (-) Unadjusted advances at the beginning of FY"),
            ("5J", "5J (+) Credit notes in AFS not permissible under GST"), ("5K", "5K (-) Supply of goods by SEZ units to DTA"),
            ("5L", "5L (-) Turnover under composition scheme"), ("5M", "5M (+/-) Adjustments under s.15 and rules"),
            ("5N", "5N (+/-) Foreign exchange fluctuation"), ("5O", "5O (+/-) Other adjustments not listed above"),
        ]),
        ("9C Table 12 - ITC as per books", ["amount"], [
            ("12A", "12A ITC availed as per audited financial statements / books for the State"),
            ("12B", "12B (+) ITC booked in earlier FYs claimed in current FY"),
            ("12C", "12C (-) ITC booked in current FY to be claimed in subsequent FYs"),
        ]),
        ("9C Table 14 - ITC on expenses (optional)", ["amount", "total_itc", "eligible_itc"], [
            ("14A", "Purchases"), ("14B", "Freight / carriage"), ("14C", "Power and fuel"), ("14D", "Imported goods (incl. from SEZ)"),
            ("14E", "Rent and insurance"), ("14F", "Goods lost, stolen, destroyed, written off, gifts, free samples"),
            ("14G", "Royalties"), ("14H", "Employees' cost"), ("14I", "Conveyance charges"), ("14J", "Bank charges"),
            ("14K", "Entertainment charges"), ("14L", "Stationery (incl. postage)"), ("14M", "Repair and maintenance"),
            ("14N", "Other miscellaneous expenses"), ("14O", "Capital goods"), ("14P", "Any other expense 1"), ("14Q", "Any other expense 2"),
        ]),
        ("9C Table 11 - additional amount payable but not paid (reasons in 6, 8, 10)", ["taxable"] + H4, rate_rows),
        ("9C Table 16 - tax payable on un-reconciled ITC (reasons in 13, 15)", ["amount"], [
            ("16_cgst", "Central tax"), ("16_sgst", "State/UT tax"), ("16_igst", "Integrated tax"), ("16_cess", "Cess"),
            ("16_int", "Interest"), ("16_pen", "Penalty")]),
        ("9C Part V - other additional liability", ["taxable"] + H4, [
            ("pv_other_supp", "Any other amount paid for supplies not included in GSTR-9"),
            ("pv_refund", "Erroneous refund to be paid back"), ("pv_demand", "Outstanding demands to be settled"),
            ("pv_other", "Other (specify)")]),
        ("9C Table 17 - late fee payable and paid", ["payable", "paid"], [
            ("17A", "Integrated tax"), ("17B", "Central tax"), ("17C", "State/UT tax")]),
        ("Reasons for un-reconciled differences (text)", ["text"], [
            ("r6a", "6 Turnover - reason 1"), ("r6b", "6 Turnover - reason 2"), ("r6c", "6 Turnover - reason 3"),
            ("r8a", "8 Taxable turnover - reason 1"), ("r8b", "8 Taxable turnover - reason 2"), ("r8c", "8 Taxable turnover - reason 3"),
            ("r10a", "10 Tax paid - reason 1"), ("r10b", "10 Tax paid - reason 2"), ("r10c", "10 Tax paid - reason 3"),
            ("r13a", "13 ITC - reason 1"), ("r13b", "13 ITC - reason 2"), ("r13c", "13 ITC - reason 3"),
            ("r15a", "15 ITC on expenses - reason 1"), ("r15b", "15 ITC on expenses - reason 2"), ("r15c", "15 ITC on expenses - reason 3"),
        ]),
    ]
    build_sections(ws, "IN_Financials", 4, sections)
    for k in ["r6a", "r6b", "r6c", "r8a", "r8b", "r8c", "r10a", "r10b", "r10c", "r13a", "r13b", "r13c", "r15a", "r15b", "r15c"]:
        a = SEC["IN_Financials"][k]["text"]
        ws.merge_cells(f"{a}:{CL(ws[a].column + 3)}{ws[a].row}")
    ws.column_dimensions["C"].width = 18


# ======================================================= SUM HELPERS
SALES = {"IN_Books_Sales": "Books", "IN_GSTR1": "GSTR-1"}
SC = {"taxable": "F", "igst": "G", "cgst": "H", "sgst": "I", "cess": "J"}
IC = {"taxable": "K", "igst": "L", "cgst": "M", "sgst": "N", "cess": "O"}


def s_sum(sh, field, signcol=None, month=None, code=None, rate=None):
    v = rng(sh, SC[field], L0, L1)
    crit = []
    if month:
        crit.append(f"{rng(sh, 'A', L0, L1)},{month}")
    if rate is not None:
        crit.append(f"{rng(sh, 'C', L0, L1)},{rate}")
    if code:
        crit.append(f'{rng(sh, "B", L0, L1)},"{code}"')
        return f"SUMIFS({v},{','.join(crit)})"
    crit.append(f"{rng(sh, 'B', L0, L1)},Codes!$A${C0}:$A${C1}")
    return f"SUMPRODUCT(SUMIFS({v},{','.join(crit)})*Codes!${signcol}${C0}:${signcol}${C1})"


def i_sum(field, nature=None, itype=None, month=None, elig=None, claim=None, claim_months=False, rate=None, natures=None):
    sh = "IN_Books_ITC"
    v = rng(sh, IC[field], L0, L1)
    crit = []
    if month:
        crit.append(f"{rng(sh, 'A', L0, L1)},{month}")
    if nature:
        crit.append(f'{rng(sh, "B", L0, L1)},"{nature}"')
    if itype:
        crit.append(f'{rng(sh, "C", L0, L1)},"{itype}"')
    if rate is not None:
        crit.append(f"{rng(sh, 'D', L0, L1)},{rate}")
    if elig:
        crit.append(f'{rng(sh, "E", L0, L1)},"{elig}"')
    if claim:
        crit.append(f'{rng(sh, "F", L0, L1)},{claim}')
    if natures:
        parts = [f"SUMIFS({v},{','.join(crit + [rng(sh, 'B', L0, L1) + ',' + chr(34) + n + chr(34)])})" for n in natures]
        return "(" + "+".join(parts) + ")"
    if claim_months:
        crit.append(f"{rng(sh, 'F', L0, L1)},Codes!$R$5:$R$16")
        return f"SUMPRODUCT(SUMIFS({v},{','.join(crit)}))"
    return f"SUMIFS({v},{','.join(crit)})"


def monthly_block(ws, r, ttl, cols, note=None):
    """cols: list of (header, fn(row)->formula | None, kind) kind in num/flag/date/int.
    Returns (first_row, last_row, total_row, col_letters)."""
    c = ws.cell(row=r, column=1, value=ttl)
    c.font = FONT_B
    c.fill = FILL_SEC
    for j in range(2, len(cols) + 2):
        ws.cell(row=r, column=j).fill = FILL_SEC
    if note:
        r += 1
        ws.cell(row=r, column=1, value=note).font = FONT_NOTE
    r += 1
    hdr(ws, r, 1, "Month")
    for j, (h, _, _) in enumerate(cols, 2):
        hdr(ws, r, j, h)
    ws.row_dimensions[r].height = 45
    r += 1
    first = r
    for i, m in enumerate(MONTHS):
        rr = first + i
        mc = ws.cell(row=rr, column=1, value=m)
        mc.font = FONT_B
        mc.border = BOX
        for j, (h, fn, kind) in enumerate(cols, 2):
            if fn is None:
                continue
            fmt = {"num": NUM, "flag": "@", "date": DATEF, "int": "0"}[kind]
            fml(ws.cell(row=rr, column=j), "=" + fn(rr, f"$A{rr}", i), fmt)
    last = first + 11
    tot = last + 1
    tc = ws.cell(row=tot, column=1, value="Total")
    tc.font = FONT_B
    tc.fill = FILL_TOT
    letters = []
    for j, (h, fn, kind) in enumerate(cols, 2):
        L = CL(j)
        letters.append(L)
        if kind == "num" and fn is not None:
            fml(ws.cell(row=tot, column=j), f"=SUM({L}{first}:{L}{last})", bold=True, fill=FILL_TOT)
        else:
            ws.cell(row=tot, column=j).fill = FILL_TOT
    return first, last, tot, letters, tot + 2


def flag(expr):
    return f'IF(ABS({expr})<=TOL,"OK","REVIEW")'


# ============================================================ R1 OUTWARD
R = {}  # recon anchors: name -> cell


def build_r1(wb):
    ws = wb.create_sheet("R1_Outward")
    title(ws, "R1 - Outward supplies: Books vs GSTR-1 vs GSTR-3B (month-wise)",
          "Differences: positive = first source higher. Tolerance from Cover. Amendments are counted in the month of the amending return.")
    ws.column_dimensions["A"].width = 9
    for j in range(2, 30):
        ws.column_dimensions[CL(j)].width = 14
    B, G = "IN_Books_Sales", "IN_GSTR1"
    r = 4
    # Block 1: domestic taxable value
    cols = [
        ("Books - taxable value (DOM)", lambda rr, m, i: s_sum(B, "taxable", "G", m), "num"),
        ("GSTR-1 - taxable value (DOM)", lambda rr, m, i: s_sum(G, "taxable", "G", m), "num"),
        ("3B 3.1(a) - taxable value", lambda rr, m, i: g3("31a_taxable", M0 + i), "num"),
        ("Diff Books - GSTR-1", lambda rr, m, i: f"B{rr}-C{rr}", "num"),
        ("Diff GSTR-1 - 3B", lambda rr, m, i: f"C{rr}-D{rr}", "num"),
        ("Diff Books - 3B", lambda rr, m, i: f"B{rr}-D{rr}", "num"),
        ("Status", lambda rr, m, i: f'IF(AND(ABS(E{rr})<=TOL,ABS(F{rr})<=TOL),"OK","REVIEW")', "flag"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "1. Domestic taxable supplies (4A, 4B, 4E, 4F, net of CN/DN/amendments) vs 3B 3.1(a)", cols,
                                    "Credit notes on exports/SEZ are not separable here; tag them CN_TAX and explain any 3.1(b) difference.")
    fml(ws[f"H{t}"], f'=IF(AND(ABS(E{t})<=TOL,ABS(F{t})<=TOL),"OK","REVIEW")', "@", bold=True, fill=FILL_TOT)
    R["r1_dom"] = t
    # Block 2: tax by head
    heads = [("igst", "IGST"), ("cgst", "CGST"), ("sgst", "SGST"), ("cess", "Cess")]
    cols = []
    m3b = {"igst": ["31a_igst", "31b_igst", "311i_igst"], "cgst": ["31a_cgst", "311i_cgst"],
           "sgst": ["31a_sgst", "311i_sgst"], "cess": ["31a_cess", "31b_cess", "311i_cess"]}
    for k, (h, lab) in enumerate(heads):
        base = 2 + k * 5
        cB, cG, c3 = CL(base), CL(base + 1), CL(base + 2)
        cols += [
            (f"{lab} Books", (lambda h: lambda rr, m, i: s_sum(B, h, "N", m))(h), "num"),
            (f"{lab} GSTR-1", (lambda h: lambda rr, m, i: s_sum(G, h, "N", m))(h), "num"),
            (f"{lab} 3B (3.1a+b+3.1.1i)", (lambda h: lambda rr, m, i: "+".join(g3(x, M0 + i) for x in m3b[h]))(h), "num"),
            (f"{lab} GSTR-1 - 3B", (lambda a, b: lambda rr, m, i: f"{a}{rr}-{b}{rr}")(cG, c3), "num"),
            (f"{lab} Books - 3B", (lambda a, b: lambda rr, m, i: f"{a}{rr}-{b}{rr}")(cB, c3), "num"),
        ]
    f0, l0, t, L, r = monthly_block(ws, r, "2. Output tax by head (all tax-bearing supplies: DOM + zero-rated with tax + ECO u/s 9(5))", cols,
                                    "Positive 'GSTR-1 - 3B' or 'Books - 3B' = tax short-declared in 3B (potential DRC-03).")
    R["r1_tax_row"] = t
    R["r1_tax_cols"] = {h: (CL(2 + k * 5 + 3), CL(2 + k * 5 + 4)) for k, (h, _) in enumerate(heads)}
    # Block 3: zero rated
    cols = [
        ("Books - zero rated value", lambda rr, m, i: s_sum(B, "taxable", "H", m), "num"),
        ("GSTR-1 - zero rated value", lambda rr, m, i: s_sum(G, "taxable", "H", m), "num"),
        ("3B 3.1(b) value", lambda rr, m, i: g3("31b_taxable", M0 + i), "num"),
        ("Diff GSTR-1 - 3B", lambda rr, m, i: f"C{rr}-D{rr}", "num"),
        ("Diff Books - GSTR-1", lambda rr, m, i: f"B{rr}-C{rr}", "num"),
        ("GSTR-1 IGST on exports/SEZ WP", lambda rr, m, i: f"{s_sum(G, 'igst', 'H', m)}", "num"),
        ("3B 3.1(b) IGST", lambda rr, m, i: g3("31b_igst", M0 + i), "num"),
        ("IGST diff", lambda rr, m, i: f"G{rr}-H{rr}", "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "3. Zero-rated supplies (exports & SEZ, with and without tax) vs 3B 3.1(b)", cols)
    R["r1_zr"] = t
    # Block 4: nil / exempt / non-GST
    cols = [
        ("Books - nil/exempt", lambda rr, m, i: s_sum(B, "taxable", "I", m), "num"),
        ("GSTR-1 - nil/exempt", lambda rr, m, i: s_sum(G, "taxable", "I", m), "num"),
        ("3B 3.1(c)", lambda rr, m, i: g3("31c_taxable", M0 + i), "num"),
        ("Diff GSTR-1 - 3B", lambda rr, m, i: f"C{rr}-D{rr}", "num"),
        ("Books - non-GST", lambda rr, m, i: s_sum(B, "taxable", "J", m), "num"),
        ("GSTR-1 - non-GST", lambda rr, m, i: s_sum(G, "taxable", "J", m), "num"),
        ("3B 3.1(e)", lambda rr, m, i: g3("31e_taxable", M0 + i), "num"),
        ("Diff GSTR-1 - 3B", lambda rr, m, i: f"G{rr}-H{rr}", "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "4. Nil-rated, exempt and non-GST supplies vs 3B 3.1(c) and 3.1(e)", cols)
    R["r1_nt"] = t
    # Block 5: ECO 9(5) & RCM outward
    cols = [
        ("GSTR-1 - supplied via ECO u/s 9(5)", lambda rr, m, i: s_sum(G, "taxable", "L", m), "num"),
        ("3B 3.1.1(ii)", lambda rr, m, i: g3("311ii_taxable", M0 + i), "num"),
        ("Diff", lambda rr, m, i: f"B{rr}-C{rr}", "num"),
        ("GSTR-1 - ECO pays u/s 9(5) value", lambda rr, m, i: s_sum(G, "taxable", "K", m), "num"),
        ("3B 3.1.1(i) value", lambda rr, m, i: g3("311i_taxable", M0 + i), "num"),
        ("Diff", lambda rr, m, i: f"E{rr}-F{rr}", "num"),
        ("Books - outward RCM supplies", lambda rr, m, i: s_sum(B, "taxable", "M", m), "num"),
        ("GSTR-1 - outward RCM supplies", lambda rr, m, i: s_sum(G, "taxable", "M", m), "num"),
        ("Diff", lambda rr, m, i: f"H{rr}-I{rr}", "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "5. E-commerce u/s 9(5) and outward supplies under RCM", cols)
    R["r1_eco"] = t
    # Block 6: e-invoice, EWB, TCS
    cols = [
        ("GSTR-1 e-invoice-able value (B2B, exp, SEZ, DE, CN/DN)", lambda rr, m, i: s_sum(G, "taxable", "P", m), "num"),
        ("E-invoice (IRN) value", lambda rr, m, i: ge("einv_taxable", M0 + i), "num"),
        ("Diff GSTR-1 - IRN", lambda rr, m, i: f"B{rr}-C{rr}", "num"),
        ("Status", lambda rr, m, i: f'IF(C{rr}=0,"No IRN data",{flag(f"D{rr}")})', "flag"),
        ("Total turnover per GSTR-1", lambda rr, m, i: s_sum(G, "taxable", "O", m), "num"),
        ("Outward e-way bill value (incl. tax)", lambda rr, m, i: ge("ewb_out_value", M0 + i), "num"),
        ("GSTR-8 TCS net value", lambda rr, m, i: ge("tcs_net_value", M0 + i), "num"),
        ("GSTR-7 TDS value", lambda rr, m, i: ge("tds_value", M0 + i), "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "6. E-invoice (IRN), e-way bill, TCS and TDS cross-check", cols,
                                    "EWB value includes tax and non-supply movements - use as an indicator only. TCS value should not exceed ECO sales in books.")
    fml(ws[f"E{t}"], f'=IF(C{t}=0,"No IRN data",{flag(f"D{t}")})', "@", bold=True, fill=FILL_TOT)
    R["r1_einv"] = t
    ws.freeze_panes = "B4"


# ================================================================ R2 ITC
def build_r2(wb):
    ws = wb.create_sheet("R2_ITC")
    title(ws, "R2 - ITC: Books vs GSTR-2B vs GSTR-3B (month-wise)",
          "Books by month booked; 3B by return month. A persistent positive cumulative '3B - 2B' means ITC availed in excess of 2B (risk of DRC-01C / demand).")
    ws.column_dimensions["A"].width = 9
    for j in range(2, 30):
        ws.column_dimensions[CL(j)].width = 13.5
    r = 4
    heads = [("igst", "IGST"), ("cgst", "CGST"), ("sgst", "SGST"), ("cess", "Cess")]
    cols = []
    for k, (h, lab) in enumerate(heads):
        base = 2 + k * 5
        cBk, c2b, c3b, cd = CL(base), CL(base + 1), CL(base + 2), CL(base + 3)
        cols += [
            (f"{lab} Books (eligible, DOM)", (lambda h: lambda rr, m, i: i_sum(h, nature="DOM", month=m, elig="ELIGIBLE"))(h), "num"),
            (f"{lab} 2B (B2B+CDNR)", (lambda h: lambda rr, m, i: f"{g2('b2b_' + h, M0 + i)}+{g2('cdnr_' + h, M0 + i)}")(h), "num"),
            (f"{lab} 3B 4A(5)", (lambda h: lambda rr, m, i: g3("4a5_" + h, M0 + i))(h), "num"),
            (f"{lab} 3B - 2B", (lambda a, b: lambda rr, m, i: f"{a}{rr}-{b}{rr}")(c3b, c2b), "num"),
            (f"{lab} cumulative 3B - 2B", (lambda d: lambda rr, m, i: f"SUM({d}$ROWSTART:{d}{rr})")(cd), "num"),
        ]
    f0, l0, t, L, r2 = monthly_block(ws, r, "1. Domestic forward-charge ITC (6B / 8A): Books vs 2B vs 3B 4A(5)", cols)
    for rr in range(f0, l0 + 1):
        for k in range(4):
            c = ws.cell(row=rr, column=2 + k * 5 + 4)
            c.value = c.value.replace("ROWSTART", str(f0))
        for k in range(4):
            ws.cell(row=t, column=2 + k * 5 + 4).value = None
    R["r2_dom"] = t
    R["r2_dom_cols"] = {h: CL(2 + k * 5 + 3) for k, (h, _) in enumerate(heads)}
    r = r2
    cols = [
        ("Books IGST - import of goods", lambda rr, m, i: i_sum("igst", nature="IMP_G", month=m), "num"),
        ("2B IGST IMPG + IMPGSEZ", lambda rr, m, i: f"{g2('impg_igst', M0 + i)}+{g2('impgsez_igst', M0 + i)}", "num"),
        ("3B 4A(1) IGST", lambda rr, m, i: g3("4a1_igst", M0 + i), "num"),
        ("3B - 2B", lambda rr, m, i: f"D{rr}-C{rr}", "num"),
        ("Books - 3B", lambda rr, m, i: f"B{rr}-D{rr}", "num"),
        ("ISD - 2B (all heads)", lambda rr, m, i: "+".join(g2(f"isd_{h}", M0 + i) for h, _ in heads), "num"),
        ("ISD - 3B 4A(4) (all heads)", lambda rr, m, i: "+".join(g3(f"4a4_{h}", M0 + i) for h, _ in heads), "num"),
        ("ISD 3B - 2B", lambda rr, m, i: f"H{rr}-G{rr}", "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "2. Imports (6E / 8G-8H) and ISD (6G)", cols)
    R["r2_imp"] = t
    cols = [
        ("3B 3.1(d) RCM tax paid (all heads)", lambda rr, m, i: "+".join(g3(f"31d_{h}", M0 + i) for h, _ in heads), "num"),
        ("3B 4A(2)+4A(3) RCM ITC (all heads)", lambda rr, m, i: f"{g3('4a2_igst', M0 + i)}+{g3('4a2_cess', M0 + i)}+" + "+".join(g3(f"4a3_{h}", M0 + i) for h, _ in heads), "num"),
        ("ITC - tax paid (should be <= 0)", lambda rr, m, i: f"C{rr}-B{rr}", "num"),
        ("Books RCM tax (URD+REG+import services)", lambda rr, m, i: "+".join(i_sum(h, month=m, natures=["RCM_URD", "RCM_REG", "IMP_S"]) for h, _ in heads), "num"),
        ("Books - 3B 3.1(d)", lambda rr, m, i: f"E{rr}-B{rr}", "num"),
        ("Status", lambda rr, m, i: f'IF(D{rr}>TOL,"REVIEW - ITC > RCM paid",{flag(f"F{rr}")})', "flag"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "3. Reverse charge: liability paid (3.1(d)) vs ITC taken (4A(2)+4A(3)) vs books", cols,
                                    "RCM ITC can be taken only after the RCM tax is paid in cash.")
    fml(ws[f"G{t}"], f'=IF(D{t}>TOL,"REVIEW - ITC > RCM paid",{flag(f"F{t}")})', "@", bold=True, fill=FILL_TOT)
    R["r2_rcm"] = t
    cols = [
        ("3B 4B(1) reversed (all heads)", lambda rr, m, i: "+".join(g3(f"4b1_{h}", M0 + i) for h, _ in heads), "num"),
        ("3B 4B(2) reversed (all heads)", lambda rr, m, i: "+".join(g3(f"4b2_{h}", M0 + i) for h, _ in heads), "num"),
        ("3B 4D(1) reclaimed (all heads)", lambda rr, m, i: "+".join(g3(f"4d1_{h}", M0 + i) for h, _ in heads), "num"),
        ("Books blocked 17(5) availed in 3B", lambda rr, m, i: "+".join(i_sum(h, elig="BLK_17_5", claim=m) for h, _ in heads), "num"),
        ("Books other-ineligible availed in 3B", lambda rr, m, i: "+".join(i_sum(h, elig="INELIG_OTHER", claim=m) for h, _ in heads), "num"),
        ("Ineligible availed - 4B(1) reversed", lambda rr, m, i: f"E{rr}+F{rr}-B{rr}", "num"),
        ("2B ITC not available (info)", lambda rr, m, i: "+".join(g2(f"na_{h}", M0 + i) for h, _ in heads), "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "4. Reversals (Table 7) and blocked credit", cols,
                                    "Blocked/ineligible ITC in books with a 3B month in 'Availed in 3B' = availed; it must be reversed (4B(1) -> 7E).")
    R["r2_rev"] = t
    cols = [
        ("Books ITC availed next FY (NEXTFY) - DOM", lambda rr, m, i: "+".join(i_sum(h, nature="DOM", month=m, claim='"NEXTFY"') for h, _ in heads), "num"),
        ("Books ITC not availed (NOTAVAILED)", lambda rr, m, i: "+".join(i_sum(h, month=m, claim='"NOTAVAILED"') for h, _ in heads), "num"),
        ("Books ITC lapsed u/s 16(4)", lambda rr, m, i: "+".join(i_sum(h, month=m, claim='"LAPSED"') for h, _ in heads), "num"),
        ("Books rows not marked 'In 2B' = N (count)", lambda rr, m, i: f'COUNTIFS({rng("IN_Books_ITC", "A", L0, L1)},{m},{rng("IN_Books_ITC", "P", L0, L1)},"N")', "int"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "5. Timing: ITC carried to next FY (8C / 13), not availed (8E/8F) and lapsed", cols)
    fml(ws[f"E{t}"], f"=SUM(E{f0}:E{l0})", "0", bold=True, fill=FILL_TOT)
    R["r2_timing"] = t
    ws.freeze_panes = "B4"


# ============================================================ R3 TAX PAID
def build_r3(wb):
    ws = wb.create_sheet("R3_TaxPaid")
    title(ws, "R3 - Tax liability vs payment, interest u/s 50 and late fee (GSTR-3B)",
          "Interest @18% p.a. on tax paid in cash after the due date (net-cash basis, proviso to s.50(1)). "
          "Late fee: Rs.50/day (Rs.20 nil) capped per Notf. 19/2021-CT by AATO. QRMP due dates approximate - use override.")
    ws.column_dimensions["A"].width = 9
    for j in range(2, 24):
        ws.column_dimensions[CL(j)].width = 13.5
    r = 4
    pay = ["pigst", "pcgst", "psgst", "pcess"]
    paid = {"pigst": ["itc_igst", "itc_cgst", "itc_sgst", "cash"], "pcgst": ["itc_igst", "itc_cgst", "cash"],
            "psgst": ["itc_igst", "itc_sgst", "cash"], "pcess": ["itc_cess", "cash"]}
    # build due-date overrides as input column later (col N)
    cols = [
        ("3B tax payable (6.1, all heads)", lambda rr, m, i: "+".join(g3(f"{p}_payable", M0 + i) for p in pay), "num"),
        ("Paid through ITC", lambda rr, m, i: "+".join(g3(f"{p}_{x}", M0 + i) for p in pay for x in paid[p] if x != "cash"), "num"),
        ("Paid in cash", lambda rr, m, i: "+".join(g3(f"{p}_cash", M0 + i) for p in pay), "num"),
        ("Short paid (payable - paid)", lambda rr, m, i: f"B{rr}-C{rr}-D{rr}", "num"),
        ("Liability per GSTR-1 + 3B RCM", lambda rr, m, i: "+".join(s_sum("IN_GSTR1", h, "N", m) for h in ["igst", "cgst", "sgst", "cess"]) + "+" + "+".join(g3(f"31d_{h}", M0 + i) for h in ["igst", "cgst", "sgst", "cess"]), "num"),
        ("GSTR-1 based - 3B payable", lambda rr, m, i: f"F{rr}-B{rr}", "num"),
        ("Default due date", lambda rr, m, i: f"DATE(FYSTART+IF({i}>=9,1,0),{(i + 3) % 12 + 1}+1,IF(FREQ=\"QRMP\",22,20))", "date"),
        ("Due date used", lambda rr, m, i: f'IF(N{rr}<>"",N{rr},H{rr})', "date"),
        ("Date filed", lambda rr, m, i: f'IF({g3("oth_filed_on", M0 + i)}="","",{g3("oth_filed_on", M0 + i)})', "date"),
        ("Days delayed", lambda rr, m, i: f'IF(J{rr}="",0,MAX(0,J{rr}-I{rr}))', "int"),
        ("Interest @18% on cash tax", lambda rr, m, i: f"ROUND(D{rr}*18%*K{rr}/365,0)", "num"),
        ("Late fee computed (CGST+SGST)", lambda rr, m, i: f'IF(K{rr}=0,0,IF(B{rr}=0,MIN(K{rr}*20,500),MIN(K{rr}*50,IF(AATO<=15000000,2000,IF(AATO<=50000000,5000,10000)))))', "num"),
        ("Due date OVERRIDE (input)", None, "date"),
        ("Interest paid in 3B", lambda rr, m, i: g3("oth_interest", M0 + i), "num"),
        ("Interest short", lambda rr, m, i: f"MAX(0,L{rr}-O{rr})", "num"),
        ("Late fee paid in 3B", lambda rr, m, i: g3("oth_latefee", M0 + i), "num"),
        ("Late fee short", lambda rr, m, i: f"MAX(0,M{rr}-Q{rr})", "num"),
    ]
    f0, l0, t, L, r = monthly_block(ws, r, "1. Month-wise liability, payment, interest and late fee", cols)
    for rr in range(f0, l0 + 1):
        inp(ws[f"N{rr}"], DATEF)
    for col in "HIJ":
        ws[f"{col}{t}"].value = None
    fml(ws[f"K{t}"], f"=SUM(K{f0}:K{l0})", "0", bold=True, fill=FILL_TOT)
    MAP["R3_TaxPaid"] = {"due_override": {m: f"N{f0 + i}" for i, m in enumerate(MONTHS)}}
    R["r3"] = t
    ws.freeze_panes = "B4"


# ================================================================= GSTR-9
G9 = {}  # row key -> row number


def build_gstr9(wb):
    ws = wb.create_sheet("GSTR9")
    title(ws, "FORM GSTR-9 - Annual Return (ready-to-key working)",
          "Amounts in Rs. Columns follow the form: Taxable value, Central tax, State/UT tax, Integrated tax, Cess. "
          "Columns I-L show the other source for Part II and the difference.")
    widths = {"A": 7, "B": 62, "C": 16, "D": 15, "E": 15, "F": 15, "G": 14, "H": 44, "I": 15, "J": 15, "K": 15, "L": 15}
    for k, v in widths.items():
        ws.column_dimensions[k].width = v
    r = 4
    info = [("1", "Financial year", "=FY"), ("2", "GSTIN", "=Cover!C5"), ("3A", "Legal name", "=Cover!C6"),
            ("3B", "Trade name (if any)", "=Cover!C7")]
    for a, b, f in info:
        ws.cell(row=r, column=1, value=a).font = FONT_B
        ws.cell(row=r, column=2, value=b).font = FONT
        fml(ws.cell(row=r, column=3), f, "@", link=True)
        r += 1
    r += 1

    def head(r, cols, extra=True):
        hdr(ws, r, 1, "Table")
        hdr(ws, r, 2, "Nature of supplies / description")
        for j, h in enumerate(cols):
            hdr(ws, r, 3 + j, h)
        hdr(ws, r, 8, "Source / note")
        if extra:
            for j, h in enumerate(["Other source - taxable", "Other source - total tax", "Diff - taxable", "Diff - total tax"]):
                hdr(ws, r, 9 + j, h)
        ws.row_dimensions[r].height = 32

    def sec(r, t):
        c = ws.cell(row=r, column=1, value=t)
        c.font = FONT_B
        c.fill = FILL_SEC
        for j in range(2, 13):
            ws.cell(row=r, column=j).fill = FILL_SEC

    def line(r, key, label, vals, note="", bold=False, other=None):
        """vals: list of 5 formulas (taxable, cgst, sgst, igst, cess) or None."""
        G9[key] = r
        ws.cell(row=r, column=1, value=key).font = FONT_B
        lc = ws.cell(row=r, column=2, value=label)
        lc.font = FONT_B if bold else FONT
        lc.alignment = WRAP
        for j, v in enumerate(vals):
            c = ws.cell(row=r, column=3 + j)
            if v is None:
                c.border = BOX
                continue
            fml(c, v if str(v).startswith("=") else "=" + str(v), bold=bold, fill=FILL_TOT if bold else None)
        n = ws.cell(row=r, column=8, value=note)
        n.font = FONT_NOTE
        n.alignment = WRAP
        if other:
            fml(ws.cell(row=r, column=9), "=" + other[0])
            fml(ws.cell(row=r, column=10), "=" + other[1])
            fml(ws.cell(row=r, column=11), f"=C{r}-I{r}")
            fml(ws.cell(row=r, column=12), f"=SUM(D{r}:G{r})-J{r}")

    def pick(code, field):
        b = s_sum("IN_Books_Sales", field, code=code)
        g = s_sum("IN_GSTR1", field, code=code)
        return f'IF(BASIS="Books",{b},{g})', f'IF(BASIS="Books",{g},{b})'

    def code_line(r, key, label, code, note):
        vals, oth = [], []
        for f in ["taxable", "cgst", "sgst", "igst", "cess"]:
            a, b = pick(code, f)
            vals.append(a)
            oth.append(b)
        line(r, key, label, vals, note, other=(oth[0], "+".join(oth[1:])))

    # ---------------- Part II Table 4
    sec(r, "Pt. II - Details of outward and inward supplies made during the financial year"); r += 1
    head(r, ["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"]); r += 1
    sec(r, "4  Advances, inward and outward supplies on which tax is payable"); r += 1
    t4 = [("4A", "Supplies made to un-registered persons (B2C)", "B2C"), ("4B", "Supplies made to registered persons (B2B)", "B2B"),
          ("4C", "Zero rated supply (export) on payment of tax (except SEZ)", "EXP_WP"), ("4D", "Supply to SEZs on payment of tax", "SEZ_WP"),
          ("4E", "Deemed exports", "DEEMED"), ("4F", "Advances on which tax paid but invoice not issued", "ADV")]
    for key, lab, code in t4:
        code_line(r, key, lab, code, f"Code {code}; basis per Cover"); r += 1
    rc = [g3("31d_taxable"), g3("31d_cgst"), g3("31d_sgst"), g3("31d_igst"), g3("31d_cess")]
    bk = [i_sum(f, natures=["RCM_URD", "RCM_REG", "IMP_S"]) for f in ["taxable", "cgst", "sgst", "igst", "cess"]]
    line(r, "4G", "Inward supplies on which tax is to be paid on reverse charge", rc, "3B 3.1(d); other source = books RCM purchases",
         other=(bk[0], "+".join(bk[1:]))); r += 1
    code_line(r, "4G1", "Supplies on which ECO pays tax u/s 9(5) [ECO to report]", "ECO95_OP", "Code ECO95_OP"); r += 1
    keys = ["4A", "4B", "4C", "4D", "4E", "4F", "4G", "4G1"]
    line(r, "4H", "Sub-total (A to G1)", [f"SUM({c}{G9['4A']}:{c}{G9['4G1']})" for c in "CDEFG"], bold=True); r += 1
    for key, lab, code in [("4I", "Credit notes in respect of (B) to (E) (-)", "CN_TAX"), ("4J", "Debit notes in respect of (B) to (E) (+)", "DN_TAX"),
                           ("4K", "Supplies / tax declared through amendments (+)", "AMD_TAX_UP"), ("4L", "Supplies / tax reduced through amendments (-)", "AMD_TAX_DN")]:
        code_line(r, key, lab, code, f"Code {code}; enter as positive"); r += 1
    line(r, "4M", "Sub-total (I to L)  [= -I + J + K - L]", [f"-{c}{G9['4I']}+{c}{G9['4J']}+{c}{G9['4K']}-{c}{G9['4L']}" for c in "CDEFG"], bold=True); r += 1
    line(r, "4N", "Supplies and advances on which tax is to be paid (H + M)", [f"{c}{G9['4H']}+{c}{G9['4M']}" for c in "CDEFG"], bold=True); r += 1
    sec(r, "5  Outward supplies on which tax is not payable"); r += 1
    for key, lab, code in [("5A", "Zero rated supply (export) without payment of tax", "EXP_WOP"), ("5B", "Supply to SEZs without payment of tax", "SEZ_WOP"),
                           ("5C", "Supplies on which tax is paid by recipient (RCM)", "RCM_OUT"),
                           ("5C1", "Supplies on which ECO pays tax u/s 9(5) [supplier to report]", "ECO95_SUP"),
                           ("5D", "Exempted", "EXEMPT"), ("5E", "Nil rated", "NIL"), ("5F", "Non-GST supply (incl. no supply)", "NONGST")]:
        code_line(r, key, lab, code, f"Code {code}"); r += 1
    line(r, "5G", "Sub-total (A to F)", [f"SUM(C{G9['5A']}:C{G9['5F']})", None, None, None, None], bold=True); r += 1
    for key, lab, code in [("5H", "Credit notes in respect of A to F (-)", "CN_NT"), ("5I", "Debit notes in respect of A to F (+)", "DN_NT"),
                           ("5J", "Supplies declared through amendments (+)", "AMD_NT_UP"), ("5K", "Supplies reduced through amendments (-)", "AMD_NT_DN")]:
        code_line(r, key, lab, code, f"Code {code}; enter as positive"); r += 1
    line(r, "5L", "Sub-total (H to K) [= -H + I + J - K]", [f"-C{G9['5H']}+C{G9['5I']}+C{G9['5J']}-C{G9['5K']}", None, None, None, None], bold=True); r += 1
    line(r, "5M", "Turnover on which tax is not to be paid (G + L)", [f"C{G9['5G']}+C{G9['5L']}", None, None, None, None], bold=True); r += 1
    line(r, "5N", "Total turnover incl. advances (4N + 5M - 4G - 4G1)", [f"C{G9['4N']}+C{G9['5M']}-C{G9['4G']}-C{G9['4G1']}", None, None, None, None],
         "Compare with 9C 5Q", bold=True); r += 1
    r += 1

    # ---------------- Part III
    sec(r, "Pt. III - Details of ITC for the financial year"); r += 1
    head(r, ["Type", "Central tax", "State/UT tax", "Integrated tax", "Cess"], extra=False); r += 1
    sec(r, "6  Details of ITC availed during the financial year"); r += 1
    tot4a = {h: "+".join(g3(k) for k in [f"4a1_{h}", f"4a2_{h}", f"4a3_{h}", f"4a4_{h}", f"4a5_{h}"] if k in COLS["IN_GSTR3B"]) for h in ["igst", "cgst", "sgst", "cess"]}
    tot4a["cgst"] = "+".join(g3(k) for k in ["4a3_cgst", "4a4_cgst", "4a5_cgst"])
    tot4a["sgst"] = "+".join(g3(k) for k in ["4a3_sgst", "4a4_sgst", "4a5_sgst"])

    def hv(fn):  # returns [None-type, cgst, sgst, igst, cess]
        return [None] + [fn(h) for h in H4]

    def pline(r, key, label, typ, vals, note="", bold=False):
        line(r, key, label, vals, note, bold)
        if typ:
            c = ws.cell(row=r, column=3, value=typ)
            c.font = FONT
            c.border = BOX
        G9[key + ("_" + typ if typ else "")] = r

    pline(r, "6A", "Total ITC availed through GSTR-3B (sum of Table 4A)", None, hv(lambda h: tot4a[h]), "Auto: 3B 4A(1)-(5)", True); r += 1
    pline(r, "6A1", "ITC of preceding FY availed in this FY (other than r.37/37A reclaims)", None, hv(lambda h: adj("6A1", h)), "IN_Adjustments"); r += 1
    pline(r, "6A2", "Net ITC of the financial year (A - A1)", None, hv(lambda h: f"{CL(H4.index(h) + 4)}{G9['6A']}-{CL(H4.index(h) + 4)}{G9['6A1']}"), "", True); r += 1

    def books_or(h, nature, typ):
        return i_sum(h, nature=nature, itype=typ, claim_months=True)

    # 6B
    for typ in ITC_TYPE:
        if typ == "Inputs":
            f = lambda h: (f'IF(ITCSRC="Books",{books_or(h, "DOM", "Inputs")},'
                           f'{g3("4a5_" + h)}-{adj("6A1", h)}-{adj("6H", h)}-{books_or(h, "DOM", "Capital Goods")}-{books_or(h, "DOM", "Input Services")})')
        else:
            f = (lambda t: lambda h: books_or(h, "DOM", t))(typ)
        pline(r, "6B", "Inward supplies (other than imports & RCM, incl. services from SEZ)" if typ == "Inputs" else "", typ, hv(f),
              "Books: availed in a FY month. 3B basis: Inputs = 4A(5) - 6A1 - 6H - CG - IS" if typ == "Inputs" else ""); r += 1
    for key, nat, lab, src in [("6C", "RCM_URD", "Inward supplies from unregistered persons under RCM (tax paid & ITC availed)", "4a3"),
                               ("6D", "RCM_REG", "Inward supplies from registered persons under RCM (tax paid & ITC availed)", "4a3")]:
        for typ in ITC_TYPE:
            if key == "6D" and typ == "Inputs":
                f = lambda h: (f'IF(ITCSRC="Books",{books_or(h, "RCM_REG", "Inputs")},'
                               f'{g3("4a3_" + h)}-{books_or(h, "RCM_URD", "Inputs")}-{books_or(h, "RCM_URD", "Capital Goods")}-{books_or(h, "RCM_URD", "Input Services")}'
                               f'-{books_or(h, "RCM_REG", "Capital Goods")}-{books_or(h, "RCM_REG", "Input Services")})')
            else:
                f = (lambda n, t: lambda h: books_or(h, n, t))(nat, typ)
            pline(r, key, lab if typ == "Inputs" else "", typ, hv(f),
                  "3B basis: 6D Inputs = 4A(3) residual" if (key == "6D" and typ == "Inputs") else ""); r += 1
    for typ in ["Inputs", "Capital Goods"]:
        if typ == "Inputs":
            f = lambda h: "0" if h in ("cgst", "sgst") else f'{g3("4a1_" + h)}-{books_or(h, "IMP_G", "Capital Goods")}'
        else:
            f = lambda h: "0" if h in ("cgst", "sgst") else books_or(h, "IMP_G", "Capital Goods")
        pline(r, "6E", "Import of goods (including supplies from SEZ)" if typ == "Inputs" else "", typ, hv(f),
              "3B 4A(1); capital goods split from books" if typ == "Inputs" else ""); r += 1
    pline(r, "6F", "Import of services (excluding inward supplies from SEZ)", None,
          hv(lambda h: "0" if h in ("cgst", "sgst") else g3("4a2_" + h)), "3B 4A(2)"); r += 1
    pline(r, "6G", "Input tax credit received from ISD", None, hv(lambda h: g3("4a4_" + h)), "3B 4A(4)"); r += 1
    pline(r, "6H", "ITC reclaimed (other than B above) under the Act", None, hv(lambda h: adj("6H", h)), "IN_Adjustments"); r += 1
    first6 = G9["6B_Inputs"]
    pline(r, "6I", "Sub-total (B to H)", None, [None] + [f"SUM({c}{first6}:{c}{r - 1})" for c in "DEFG"], "", True); r += 1
    pline(r, "6J", "Difference (I - A2) - should be nil", None, [None] + [f"{c}{G9['6I']}-{c}{G9['6A2']}" for c in "DEFG"], "Ideally zero", True); r += 1
    pline(r, "6K", "Transition credit through TRAN-I", None, hv(lambda h: adj("6K", h))); r += 1
    pline(r, "6L", "Transition credit through TRAN-II", None, hv(lambda h: adj("6L", h))); r += 1
    pline(r, "6M", "Other ITC availed through ITC-01, ITC-02, ITC-02A", None, hv(lambda h: adj("6M", h))); r += 1
    pline(r, "6N", "Sub-total (K to M)", None, [None] + [f"SUM({c}{G9['6K']}:{c}{G9['6M']})" for c in "DEFG"], "", True); r += 1
    pline(r, "6O", "Total ITC availed (I + N)", None, [None] + [f"{c}{G9['6I']}+{c}{G9['6N']}" for c in "DEFG"], "", True); r += 1
    sec(r, "7  ITC reversed and ineligible ITC for the financial year"); r += 1
    for key, lab in [("7A", "As per Rule 37"), ("7A1", "As per Rule 37A"), ("7A2", "As per Rule 38"), ("7B", "As per Rule 39"),
                     ("7C", "As per Rule 42"), ("7D", "As per Rule 43"), ("7E", "As per section 17(5)"),
                     ("7F", "Reversal of TRAN-I credit"), ("7G", "Reversal of TRAN-II credit"), ("7H", "Other reversals (specify)")]:
        pline(r, key, lab, None, hv(lambda h, k=key: adj(k, h)), "IN_Adjustments (mandatory break-up from FY 2024-25)" if key == "7A" else ""); r += 1
    pline(r, "7I", "Total ITC reversed (A to H)", None, [None] + [f"SUM({c}{G9['7A']}:{c}{G9['7H']})" for c in "DEFG"], "Compare with 3B 4B(1)+4B(2)", True); r += 1
    pline(r, "7J", "Net ITC available for utilisation (6O - 7I)", None, [None] + [f"{c}{G9['6O']}-{c}{G9['7I']}" for c in "DEFG"], "", True); r += 1
    sec(r, "8  Other ITC related information"); r += 1
    pline(r, "8A", "ITC as per GSTR-2B (Table 3 Part A I)", None,
          hv(lambda h: f'IF({adj("8A_ovr", h)}<>"",{adj("8A_ovr", h)},{g2("b2b_" + h)}+{g2("cdnr_" + h)})'), "Portal 8A file, else IN_GSTR2B B2B + CDNR"); r += 1
    pline(r, "8B", "ITC as per 6(B) above (FY 2024-25 onwards: 6B only)", None,
          [None] + [f"SUM({c}{G9['6B_Inputs']}:{c}{G9['6B_Input Services']})" for c in "DEFG"]); r += 1
    pline(r, "8C", "ITC on inward supplies of the FY availed in next FY (up to 30-Nov)", None,
          hv(lambda h: f'IF({adj("8C_ovr", h)}<>"",{adj("8C_ovr", h)},{i_sum(h, nature="DOM", claim=chr(34) + "NEXTFY" + chr(34))})'), "Books NEXTFY or override"); r += 1
    pline(r, "8D", "Difference [A - (B + C)]", None, [None] + [f"{c}{G9['8A']}-({c}{G9['8B']}+{c}{G9['8C']})" for c in "DEFG"],
          "Negative = ITC availed over 2B", True); r += 1
    pline(r, "8E", "ITC available but not availed", None, hv(lambda h: adj("8E", h))); r += 1
    pline(r, "8F", "ITC available but ineligible", None, hv(lambda h: adj("8F", h))); r += 1
    pline(r, "8G", "IGST paid on import of goods (incl. SEZ)", None,
          hv(lambda h: "0" if h in ("cgst", "sgst") else f'IF({adj("8G_ovr", h)}<>"",{adj("8G_ovr", h)},{g2("impg_" + h)}+{g2("impgsez_" + h)})'), "2B IMPG+IMPGSEZ or override"); r += 1
    pline(r, "8H", "IGST credit availed on import of goods (as per 6E)", None,
          [None] + [f"{c}{G9['6E_Inputs']}+{c}{G9['6E_Capital Goods']}" for c in "DEFG"]); r += 1
    pline(r, "8H1", "IGST credit on import of goods availed in next FY", None, hv(lambda h: adj("8H1", h)), "New in FY 2024-25"); r += 1
    pline(r, "8I", "Difference [G - (H + H1)]", None, [None] + [f"{c}{G9['8G']}-({c}{G9['8H']}+{c}{G9['8H1']})" for c in "DEFG"], "", True); r += 1
    pline(r, "8J", "ITC available but not availed on import of goods (= I)", None, [None] + [f"{c}{G9['8I']}" for c in "DEFG"]); r += 1
    pline(r, "8K", "Total ITC to be lapsed in current FY (E + F + J)", None, [None] + [f"{c}{G9['8E']}+{c}{G9['8F']}+{c}{G9['8J']}" for c in "DEFG"], "", True); r += 1
    r += 1

    # ---------------- Part IV Table 9
    sec(r, "Pt. IV - Details of tax paid as declared in returns filed during the FY (Table 9)"); r += 1
    hdr(ws, r, 1, "Table")
    hdr(ws, r, 2, "Description")
    for j, h in enumerate(["Tax payable", "Paid through cash", "Paid ITC - Central", "Paid ITC - State/UT", "Paid ITC - Integrated",
                           "Paid ITC - Cess", "Total paid", "Difference"]):
        hdr(ws, r, 3 + j, h)
    ws.row_dimensions[r].height = 32
    r += 1
    rows9 = [
        ("9_igst", "Integrated tax", "pigst", {"cash": "cash", "c": "itc_cgst", "s": "itc_sgst", "i": "itc_igst"}),
        ("9_cgst", "Central tax", "pcgst", {"cash": "cash", "c": "itc_cgst", "i": "itc_igst"}),
        ("9_sgst", "State/UT tax", "psgst", {"cash": "cash", "s": "itc_sgst", "i": "itc_igst"}),
        ("9_cess", "Cess", "pcess", {"cash": "cash", "x": "itc_cess"}),
    ]
    for key, lab, p, mp in rows9:
        G9[key] = r
        ws.cell(row=r, column=1, value="9").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        vals = [g3(f"{p}_payable"), g3(f"{p}_cash"),
                g3(f"{p}_{mp['c']}") if "c" in mp else "0", g3(f"{p}_{mp['s']}") if "s" in mp else "0",
                g3(f"{p}_{mp['i']}") if "i" in mp else "0", g3(f"{p}_{mp['x']}") if "x" in mp else "0"]
        for j, v in enumerate(vals):
            fml(ws.cell(row=r, column=3 + j), "=" + v)
        fml(ws.cell(row=r, column=9), f"=SUM(D{r}:H{r})", bold=True)
        fml(ws.cell(row=r, column=10), f"=C{r}-I{r}", bold=True)
        r += 1
    for key, lab, pay, cash in [("9_int", "Interest", g3("oth_interest"), g3("oth_interest")),
                                ("9_lf", "Late fee", g3("oth_latefee"), g3("oth_latefee")),
                                ("9_pen", "Penalty", adj("9_pen", "payable"), adj("9_pen", "paid_cash")),
                                ("9_oth", "Other", adj("9_oth", "payable"), adj("9_oth", "paid_cash"))]:
        G9[key] = r
        ws.cell(row=r, column=1, value="9").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=3), "=" + pay)
        fml(ws.cell(row=r, column=4), "=" + cash)
        for j in range(5, 9):
            fml(ws.cell(row=r, column=j), "=0")
        fml(ws.cell(row=r, column=9), f"=SUM(D{r}:H{r})", bold=True)
        fml(ws.cell(row=r, column=10), f"=C{r}-I{r}", bold=True)
        if key == "9_int":
            n = ws.cell(row=r, column=11, value="Payable = as declared in 3B; computed interest is in R3_TaxPaid")
            n.font = FONT_NOTE
        r += 1
    r += 1

    # ---------------- Part V
    sec(r, "Pt. V - Transactions for the FY declared in returns of the next FY (till 30-Nov)"); r += 1
    head(r, ["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"], extra=False); r += 1
    for key, lab in [("10", "Supplies / tax declared through invoices / DN / amendments (+)"),
                     ("11", "Supplies / tax reduced through amendments / CN (-)"),
                     ("12", "Reversal of ITC availed during the FY (in next FY)"),
                     ("13", "ITC of the FY availed in the next FY")]:
        line(r, key, lab, [adj(key, "taxable") if key in ("10", "11") else None] + [adj(key, h) for h in H4], "IN_Adjustments")
        r += 1
    hdr(ws, r, 1, "Table")
    hdr(ws, r, 2, "14  Differential tax paid on account of 10 & 11")
    hdr(ws, r, 3, "Payable")
    hdr(ws, r, 4, "Paid")
    hdr(ws, r, 5, "Difference")
    r += 1
    for key, lab in [("14_igst", "Integrated tax"), ("14_cgst", "Central tax"), ("14_sgst", "State/UT tax"), ("14_cess", "Cess"), ("14_int", "Interest")]:
        G9[key] = r
        ws.cell(row=r, column=1, value="14").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=3), "=" + adj(key, "payable"))
        fml(ws.cell(row=r, column=4), "=" + adj(key, "paid"))
        fml(ws.cell(row=r, column=5), f"=C{r}-D{r}")
        r += 1
    r += 1

    # ---------------- Part VI
    sec(r, "Pt. VI - Other information"); r += 1
    hdr(ws, r, 1, "Table")
    hdr(ws, r, 2, "15  Demands and refunds (optional)")
    for j, h in enumerate(["Central tax", "State/UT tax", "Integrated tax", "Cess", "Interest", "Penalty", "Late fee / others"]):
        hdr(ws, r, 3 + j, h)
    r += 1
    for key, lab in [("15A", "Total refund claimed"), ("15B", "Total refund sanctioned"), ("15C", "Total refund rejected"),
                     ("15D", "Total refund pending"), ("15E", "Total demand of taxes"), ("15F", "Total taxes paid in respect of E"),
                     ("15G", "Total demands pending out of E")]:
        G9[key] = r
        ws.cell(row=r, column=1, value=key).font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j, f in enumerate(["cgst", "sgst", "igst", "cess", "interest", "penalty", "latefee"]):
            fml(ws.cell(row=r, column=3 + j), "=" + adj(key, f))
        r += 1
    r += 1
    head(r, ["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"], extra=False)
    ws.cell(row=r, column=2, value="16  Composition, deemed supply, approval basis (optional)")
    r += 1
    for key, lab in [("16A", "Supplies received from composition taxpayers"), ("16B", "Deemed supply under section 143"),
                     ("16C", "Goods sent on approval basis but not returned")]:
        line(r, key, lab, [adj(key, "taxable")] + [adj(key, h) for h in H4])
        r += 1
    r += 1
    sec(r, "17 / 18  HSN-wise summary - detail is in IN_HSN_Out / IN_HSN_In (portal column order); totals below"); r += 1
    head(r, ["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"], extra=False); r += 1
    for key, sh, lab in [("17", "IN_HSN_Out", "HSN summary of outward supplies - total"), ("18", "IN_HSN_In", "HSN summary of inward supplies - total (optional)")]:
        cm = {"taxable": "E", "cgst": "H", "sgst": "I", "igst": "G", "cess": "J"}
        line(r, key, lab, [f"SUM({rng(sh, cm[f], H0, H1)})" for f in ["taxable", "cgst", "sgst", "igst", "cess"]],
             f"{sh}: rows used = " + "", bold=True)
        fml(ws.cell(row=r, column=8), f'="{sh}: "&COUNTA({rng(sh, "A", H0, H1)})&" HSN rows"', "@")
        r += 1
    r += 1
    hdr(ws, r, 1, "Table")
    hdr(ws, r, 2, "19  Late fee payable and paid")
    hdr(ws, r, 3, "Payable")
    hdr(ws, r, 4, "Paid")
    r += 1
    for key, lab in [("19A", "Central tax"), ("19B", "State tax")]:
        G9[key] = r
        ws.cell(row=r, column=1, value=key).font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=3), "=" + adj(key, "payable"))
        fml(ws.cell(row=r, column=4), "=" + adj(key, "paid"))
        r += 1
    ws.freeze_panes = "C4"


def g9(key, col):
    return f"GSTR9!${col}${G9[key]}"


def g9r(k1, c1, k2, c2):
    return f"GSTR9!${c1}${G9[k1]}:${c2}${G9[k2]}"


# ================================================================ GSTR-9C
G9C = {}


def build_gstr9c(wb):
    ws = wb.create_sheet("GSTR9C")
    title(ws, "FORM GSTR-9C - Reconciliation Statement (self-certified, ready-to-key working)",
          "Applicable where AATO exceeds Rs. 5 crore. Part A only (no CA certification since FY 2020-21).")
    for k, v in {"A": 7, "B": 66, "C": 18, "D": 16, "E": 16, "F": 16, "G": 16, "H": 46}.items():
        ws.column_dimensions[k].width = v
    r = 4
    for a, b, f in [("1", "Financial year", "=FY"), ("2", "GSTIN", "=Cover!C5"), ("3A", "Legal name", "=Cover!C6"),
                    ("3B", "Trade name", "=Cover!C7"), ("4", "Liable to audit under any Act?", "=Cover!C15"),
                    ("", "Applicability", "=Cover!C22")]:
        ws.cell(row=r, column=1, value=a).font = FONT_B
        ws.cell(row=r, column=2, value=b).font = FONT
        fml(ws.cell(row=r, column=3), f, "@", link=True)
        r += 1
    r += 1

    def sec(r, t):
        c = ws.cell(row=r, column=1, value=t)
        c.font = FONT_B
        c.fill = FILL_SEC
        for j in range(2, 9):
            ws.cell(row=r, column=j).fill = FILL_SEC

    def one(r, key, label, f, note="", bold=False, fmt=NUM):
        G9C[key] = r
        ws.cell(row=r, column=1, value=key).font = FONT_B
        lc = ws.cell(row=r, column=2, value=label)
        lc.font = FONT_B if bold else FONT
        lc.alignment = WRAP
        fml(ws.cell(row=r, column=3), "=" + f, fmt, bold=bold, fill=FILL_TOT if bold else None)
        n = ws.cell(row=r, column=8, value=note)
        n.font = FONT_NOTE

    sec(r, "Pt. II - Reconciliation of turnover in audited financial statements with GSTR-9"); r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "5  Reconciliation of gross turnover"); hdr(ws, r, 3, "Amount (Rs.)"); hdr(ws, r, 8, "Source / note"); r += 1
    one(r, "5A", "Turnover (incl. exports) as per audited financial statements for the State/UT",
        f"{fin('rev_ops')}+{fin('add_supply')}-{fin('less_nonsupply')}-{fin('less_other_gstin')}", "IN_Financials working"); r += 1
    signs = {"5B": 1, "5C": 1, "5D": 1, "5E": -1, "5F": 1, "5G": -1, "5H": -1, "5I": -1, "5J": 1, "5K": -1, "5L": -1, "5M": 0, "5N": 0, "5O": 0}
    labels = {"5B": "Unbilled revenue at the beginning of FY (+)", "5C": "Unadjusted advances at the end of FY (+)",
              "5D": "Deemed supply under Schedule I (+)", "5E": "Credit notes issued after end of FY but reflected in annual return (-)",
              "5F": "Trade discounts in AFS not permissible under GST (+)", "5G": "Turnover from April 2017 to June 2017 (-)",
              "5H": "Unbilled revenue at the end of FY (-)", "5I": "Unadjusted advances at the beginning of FY (-)",
              "5J": "Credit notes in AFS not permissible under GST (+)", "5K": "Adjustments - supply of goods by SEZ units to DTA (-)",
              "5L": "Turnover for the period under composition scheme (-)", "5M": "Adjustments in turnover under s.15 and rules (+/-)",
              "5N": "Adjustments due to foreign exchange fluctuations (+/-)", "5O": "Adjustments due to reasons not listed above (+/-)"}
    for k, s in signs.items():
        f = fin(k) if s == 0 else (f"{fin(k)}" if s == 1 else f"-{fin(k)}")
        one(r, k, labels[k], f, "Optional row-wise; may be consolidated in 5O" if k == "5B" else ""); r += 1
    one(r, "5P", "Annual turnover after adjustments", f"SUM(C{G9C['5A']}:C{G9C['5O']})", "", True); r += 1
    one(r, "5Q", "Turnover as declared in annual return (GSTR-9) [5N + 10 - 11]", f"{g9('5N', 'C')}+{g9('10', 'C')}-{g9('11', 'C')}", "GSTR9", True); r += 1
    one(r, "5R", "Un-reconciled turnover (Q - P)  [AT 1]", f"C{G9C['5Q']}-C{G9C['5P']}", "", True); r += 1
    for k, lab in [("6A", "r6a"), ("6B", "r6b"), ("6C", "r6c")]:
        G9C[k] = r
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=f"Reason {k[-1]} for un-reconciled turnover").font = FONT
        fml(ws.cell(row=r, column=3), f'=IF({fin(lab, "text")}="","",{fin(lab, "text")})', "@", link=True)
        r += 1
    r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "7  Reconciliation of taxable turnover"); hdr(ws, r, 3, "Amount (Rs.)"); hdr(ws, r, 8, "Source / note"); r += 1
    one(r, "7A", "Annual turnover after adjustments (5P)", f"C{G9C['5P']}"); r += 1
    one(r, "7B", "Exempted, nil rated, non-GST, no-supply turnover", f"{g9('5D', 'C')}+{g9('5E', 'C')}+{g9('5F', 'C')}-{g9('5H', 'C')}+{g9('5I', 'C')}+{g9('5J', 'C')}-{g9('5K', 'C')}", "GSTR9 5D-5F net of 5H-5K"); r += 1
    one(r, "7C", "Zero rated supplies without payment of tax", f"{g9('5A', 'C')}+{g9('5B', 'C')}", "GSTR9 5A+5B"); r += 1
    one(r, "7D", "Supplies on which tax is paid by recipient (RCM)", g9("5C", "C"), "GSTR9 5C"); r += 1
    one(r, "7D1", "Supplies on which ECO pays tax u/s 9(5) [supplier to report]", g9("5C1", "C"), "GSTR9 5C1"); r += 1
    one(r, "7E", "Taxable turnover as per adjustments (A - B - C - D - D1)", f"C{G9C['7A']}-C{G9C['7B']}-C{G9C['7C']}-C{G9C['7D']}-C{G9C['7D1']}", "", True); r += 1
    one(r, "7F", "Taxable turnover as per liability declared in GSTR-9", f"{g9('4N', 'C')}-{g9('4G', 'C')}-{g9('4G1', 'C')}+{g9('10', 'C')}-{g9('11', 'C')}", "GSTR9 4N - 4G - 4G1 + 10 - 11", True); r += 1
    one(r, "7G", "Un-reconciled taxable turnover (F - E)  [AT 2]", f"C{G9C['7F']}-C{G9C['7E']}", "", True); r += 1
    for k, lab in [("8A", "r8a"), ("8B", "r8b"), ("8C", "r8c")]:
        G9C[k] = r
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=f"Reason {k[-1]} for un-reconciled taxable turnover").font = FONT
        fml(ws.cell(row=r, column=3), f'=IF({fin(lab, "text")}="","",{fin(lab, "text")})', "@", link=True)
        r += 1
    r += 1

    # Table 9 rate-wise
    sec(r, "Pt. III - Reconciliation of tax paid"); r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "9  Rate-wise liability and amount payable (as per books)")
    for j, h in enumerate(["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"]):
        hdr(ws, r, 3 + j, h)
    hdr(ws, r, 8, "Source / note")
    r += 1
    B = "IN_Books_Sales"
    first9 = r
    G9C["9_first"] = r
    rate_rows = [("9A", "5%", 5, False), ("9B", "5% (RC)", 5, True), ("9B-1", "6%", 6, False), ("9C", "12%", 12, False),
                 ("9D", "12% (RC)", 12, True), ("9E", "18%", 18, False), ("9F", "18% (RC)", 18, True), ("9G", "28%", 28, False),
                 ("9H", "28% (RC)", 28, True), ("9G-40", "40% (FY 2025-26)", 40, False), ("9H-40", "40% (RC) (FY 2025-26)", 40, True),
                 ("9I", "3%", 3, False), ("9J", "0.25%", 0.25, False), ("9K", "0.10%", 0.1, False)]
    flds = ["taxable", "cgst", "sgst", "igst", "cess"]
    for key, lab, rate, rc in rate_rows:
        G9C[key] = r
        ws.cell(row=r, column=1, value=key).font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j, f in enumerate(flds):
            if rc:
                v = i_sum(f, rate=rate, natures=["RCM_URD", "RCM_REG", "IMP_S"])
            else:
                v = s_sum(B, f, "N", rate=rate)
            fml(ws.cell(row=r, column=3 + j), "=" + v)
        ws.cell(row=r, column=8, value="Books RCM purchases at this rate" if rc else "Books tax-bearing sales at this rate (net of CN/DN)").font = FONT_NOTE
        r += 1
    G9C["9K-1"] = r
    ws.cell(row=r, column=1, value="9K-1").font = FONT_B
    ws.cell(row=r, column=2, value="Others (rates not listed above)").font = FONT
    for j, f in enumerate(flds):
        allv = s_sum(B, f, "N") + "+" + i_sum(f, natures=["RCM_URD", "RCM_REG", "IMP_S"])
        fml(ws.cell(row=r, column=3 + j), f"={allv}-SUM({CL(3 + j)}{first9}:{CL(3 + j)}{r - 1})")
    ws.cell(row=r, column=8, value="Residual = total books liability less rows above").font = FONT_NOTE
    r += 1
    G9C["9K-2"] = r
    ws.cell(row=r, column=1, value="9K-2").font = FONT_B
    ws.cell(row=r, column=2, value="Supplies on which ECO pays tax u/s 9(5) [ECO to report]").font = FONT
    ws.cell(row=r, column=3, value="NA").font = FONT
    for j, f in enumerate(flds[1:], 1):
        fml(ws.cell(row=r, column=3 + j), "=" + s_sum(B, f, "K"))
    r += 1
    for key, lab, cols5 in [("9L", "Interest", [None, None, None, None, None]), ("9M", "Late fee", None), ("9N", "Penalty", None), ("9O", "Others", None)]:
        G9C[key] = r
        ws.cell(row=r, column=1, value=key).font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        src = {"9L": g9("9_int", "C"), "9M": g9("9_lf", "C"), "9N": g9("9_pen", "C"), "9O": g9("9_oth", "C")}[key]
        fml(ws.cell(row=r, column=4), "=" + src)
        ws.cell(row=r, column=8, value="Total amount (shown in Central tax column) - split by head on portal").font = FONT_NOTE
        r += 1
    G9C["9P"] = r
    ws.cell(row=r, column=1, value="9P").font = FONT_B
    ws.cell(row=r, column=2, value="Total amount to be paid as per tables above").font = FONT_B
    for j in range(1, 5):
        L = CL(3 + j)
        fml(ws.cell(row=r, column=3 + j), f"=SUM({L}{first9}:{L}{r - 1})", bold=True, fill=FILL_TOT)
    r += 1
    G9C["9Q"] = r
    ws.cell(row=r, column=1, value="9Q").font = FONT_B
    ws.cell(row=r, column=2, value="Total amount payable as declared in GSTR-9 (Table 9 + Table 14 payable)").font = FONT_B
    paidmap = {"D": ("9_cgst", "14_cgst"), "E": ("9_sgst", "14_sgst"), "F": ("9_igst", "14_igst"), "G": ("9_cess", "14_cess")}
    for L, (k9, k14) in paidmap.items():
        extra = f"+{g9('9_int', 'C')}+{g9('9_lf', 'C')}+{g9('9_pen', 'C')}+{g9('9_oth', 'C')}+{g9('14_int', 'C')}" if L == "D" else ""
        fml(ws[f"{L}{r}"], f"={g9(k9, 'C')}+{g9(k14, 'C')}{extra}", bold=True, fill=FILL_TOT)
    r += 1
    G9C["9R"] = r
    ws.cell(row=r, column=1, value="9R").font = FONT_B
    ws.cell(row=r, column=2, value="Un-reconciled payment of amount [PT 1] (Q - P; negative = liability per books exceeds GSTR-9)").font = FONT_B
    for L in "DEFG":
        fml(ws[f"{L}{r}"], f"={L}{G9C['9Q']}-{L}{G9C['9P']}", bold=True, fill=FILL_TOT)
    r += 1
    for k, lab in [("10A", "r10a"), ("10B", "r10b"), ("10C", "r10c")]:
        G9C[k] = r
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=f"Reason {k[-1]} for un-reconciled payment").font = FONT
        fml(ws.cell(row=r, column=3), f'=IF({fin(lab, "text")}="","",{fin(lab, "text")})', "@", link=True)
        r += 1
    r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "11  Additional amount payable but not paid (to be paid through cash / ITC)")
    for j, h in enumerate(["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"]):
        hdr(ws, r, 3 + j, h)
    r += 1
    t11 = ["t11_5", "t11_6", "t11_12", "t11_18", "t11_28", "t11_40", "t11_3", "t11_025", "t11_01", "t11_oth", "t11_eco",
           "t11_int", "t11_lf", "t11_pen", "t11_others"]
    t11lab = ["5%", "6%", "12%", "18%", "28%", "40% (FY 2025-26)", "3%", "0.25%", "0.10%", "Others", "ECO u/s 9(5)",
              "Interest", "Late fee", "Penalty", "Others (specify)"]
    f11 = r
    G9C["11_first"] = r
    for k, lab in zip(t11, t11lab):
        ws.cell(row=r, column=1, value="11").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j, f in enumerate(["taxable"] + H4):
            fml(ws.cell(row=r, column=3 + j), "=" + fin(k, f), link=True)
        r += 1
    G9C["11T"] = r
    ws.cell(row=r, column=2, value="Total of Table 11").font = FONT_B
    for j in range(1, 5):
        L = CL(3 + j)
        fml(ws.cell(row=r, column=3 + j), f"=SUM({L}{f11}:{L}{r - 1})", bold=True, fill=FILL_TOT)
    r += 2

    sec(r, "Pt. IV - Reconciliation of input tax credit"); r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "12  Reconciliation of net ITC"); hdr(ws, r, 3, "Amount (Rs.)"); hdr(ws, r, 8, "Source / note"); r += 1
    one(r, "12A", "ITC availed as per audited financial statements / books for the State/UT", fin("12A"), "IN_Financials"); r += 1
    one(r, "12B", "ITC booked in earlier FYs claimed in current FY (+)", fin("12B")); r += 1
    one(r, "12C", "ITC booked in current FY to be claimed in subsequent FYs (-)", fin("12C")); r += 1
    one(r, "12D", "ITC availed as per AFS or books (A + B - C)", f"C{G9C['12A']}+C{G9C['12B']}-C{G9C['12C']}", "", True); r += 1
    one(r, "12E", "ITC claimed in annual return (GSTR-9 Table 7J)", f"SUM({g9r('7J','D','7J','G')})", "GSTR9 7J all heads", True); r += 1
    one(r, "12F", "Un-reconciled ITC  [ITC 1] (E - D)", f"C{G9C['12E']}-C{G9C['12D']}", "", True); r += 1
    for k, lab in [("13A", "r13a"), ("13B", "r13b"), ("13C", "r13c")]:
        G9C[k] = r
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=f"Reason {k[-1]} for un-reconciled ITC").font = FONT
        fml(ws.cell(row=r, column=3), f'=IF({fin(lab, "text")}="","",{fin(lab, "text")})', "@", link=True)
        r += 1
    r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "14  ITC on expenses as per AFS / books (optional)")
    for j, h in enumerate(["Value", "Amount of total ITC", "Eligible ITC availed"]):
        hdr(ws, r, 3 + j, h)
    r += 1
    labs14 = ["Purchases", "Freight / carriage", "Power and fuel", "Imported goods (incl. from SEZ)", "Rent and insurance",
              "Goods lost, stolen, destroyed, written off, gifts, free samples", "Royalties", "Employees' cost", "Conveyance charges",
              "Bank charges", "Entertainment charges", "Stationery (incl. postage)", "Repair and maintenance",
              "Other miscellaneous expenses", "Capital goods", "Any other expense 1", "Any other expense 2"]
    f14 = r
    G9C["14_first"] = r
    for i, lab in enumerate(labs14):
        k = "14" + chr(ord("A") + i)
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j, f in enumerate(["amount", "total_itc", "eligible_itc"]):
            fml(ws.cell(row=r, column=3 + j), "=" + fin(k, f), link=True)
        r += 1
    G9C["14R"] = r
    ws.cell(row=r, column=1, value="14R").font = FONT_B
    ws.cell(row=r, column=2, value="Total amount of eligible ITC availed").font = FONT_B
    fml(ws.cell(row=r, column=5), f"=SUM(E{f14}:E{r - 1})", bold=True, fill=FILL_TOT)
    r += 1
    G9C["14S"] = r
    ws.cell(row=r, column=1, value="14S").font = FONT_B
    ws.cell(row=r, column=2, value="ITC claimed in annual return (GSTR-9)").font = FONT
    fml(ws.cell(row=r, column=5), f"=C{G9C['12E']}")
    r += 1
    G9C["14T"] = r
    ws.cell(row=r, column=1, value="14T").font = FONT_B
    ws.cell(row=r, column=2, value="Un-reconciled ITC [ITC 2] (only if Table 14 is filled)").font = FONT_B
    fml(ws.cell(row=r, column=5), f'=IF(E{G9C["14R"]}=0,0,E{G9C["14S"]}-E{G9C["14R"]})', bold=True, fill=FILL_TOT)
    r += 1
    for k, lab in [("15A", "r15a"), ("15B", "r15b"), ("15C", "r15c")]:
        G9C[k] = r
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=f"Reason {k[-1]} for un-reconciled ITC on expenses").font = FONT
        fml(ws.cell(row=r, column=3), f'=IF({fin(lab, "text")}="","",{fin(lab, "text")})', "@", link=True)
        r += 1
    r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "16  Tax payable on un-reconciled ITC"); hdr(ws, r, 3, "Amount payable"); r += 1
    f16 = r
    for k, lab in [("16_cgst", "Central tax"), ("16_sgst", "State/UT tax"), ("16_igst", "Integrated tax"), ("16_cess", "Cess"),
                   ("16_int", "Interest"), ("16_pen", "Penalty")]:
        G9C[k] = r
        ws.cell(row=r, column=1, value="16").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=3), "=" + fin(k), link=True)
        r += 1
    r += 1

    sec(r, "Pt. V - Additional liability due to non-reconciliation (to be paid through cash / ITC)"); r += 1
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "Description")
    for j, h in enumerate(["Value", "Central tax", "State/UT tax", "Integrated tax", "Cess"]):
        hdr(ws, r, 3 + j, h)
    r += 1
    fpv = r
    G9C["PV_first"] = r
    for i, (k, lab) in enumerate(zip(t11[:11], t11lab[:11])):
        ws.cell(row=r, column=1, value="PV").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j in range(5):
            fml(ws.cell(row=r, column=3 + j), f"={CL(3 + j)}{f11 + i}")
        r += 1
    ws.cell(row=r, column=1, value="PV").font = FONT_B
    ws.cell(row=r, column=2, value="Input tax credit (Table 16)").font = FONT
    for j, k in enumerate(["16_cgst", "16_sgst", "16_igst", "16_cess"]):
        fml(ws.cell(row=r, column=4 + j), f"=C{G9C[k]}")
    r += 1
    for lab, tk, k16 in [("Interest", "t11_int", "16_int"), ("Late fee", "t11_lf", None), ("Penalty", "t11_pen", "16_pen")]:
        ws.cell(row=r, column=1, value="PV").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=4), f"={fin(tk, 'cgst')}+{fin(tk, 'sgst')}+{fin(tk, 'igst')}+{fin(tk, 'cess')}" + (f"+C{G9C[k16]}" if k16 else ""))
        ws.cell(row=r, column=8, value="Total amount in Central tax column - split by head on portal").font = FONT_NOTE
        r += 1
    for k, lab in [("pv_other_supp", "Any other amount paid for supplies not included in GSTR-9"), ("pv_refund", "Erroneous refund to be paid back"),
                   ("pv_demand", "Outstanding demands to be settled"), ("pv_other", "Other (specify)")]:
        ws.cell(row=r, column=1, value="PV").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j, f in enumerate(["taxable"] + H4):
            fml(ws.cell(row=r, column=3 + j), "=" + fin(k, f), link=True)
        r += 1
    G9C["PVT"] = r
    ws.cell(row=r, column=2, value="Total additional liability (Pt. V)").font = FONT_B
    for j in range(1, 5):
        L = CL(3 + j)
        fml(ws.cell(row=r, column=3 + j), f"=SUM({L}{fpv}:{L}{r - 1})", bold=True, fill=FILL_TOT)
    r += 2
    hdr(ws, r, 1, "Table"); hdr(ws, r, 2, "17  Late fee payable and paid"); hdr(ws, r, 3, "Payable"); hdr(ws, r, 4, "Paid"); r += 1
    for k, lab in [("17A", "Integrated tax"), ("17B", "Central tax"), ("17C", "State/UT tax")]:
        ws.cell(row=r, column=1, value=k).font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=3), "=" + fin(k, "payable"), link=True)
        fml(ws.cell(row=r, column=4), "=" + fin(k, "paid"), link=True)
        r += 1
    ws.cell(row=r + 1, column=2, value="Late fee is computed from the GSTR-9 due date till both GSTR-9 and 9C are filed (Circular 246/03/2025-GST).").font = FONT_NOTE
    ws.freeze_panes = "C4"


# ============================================================ REVIEW / DRC-03
def build_review(wb):
    ws = wb.create_sheet("Review_DRC03")
    title(ws, "Review checks and DRC-03 working",
          "Status OK when |difference| <= tolerance on Cover. Fix REVIEW items, or document reasons in IN_Financials before filing.")
    for k, v in {"A": 5, "B": 64, "C": 16, "D": 16, "E": 16, "F": 16, "G": 12, "H": 60}.items():
        ws.column_dimensions[k].width = v
    r = 4
    for j, h in enumerate(["#", "Check", "Value 1", "Value 2", "Difference", "", "Status", "What to do"], 1):
        if h:
            hdr(ws, r, j, h)
    r += 1
    t1, t2 = R["r1_dom"], R["r1_tax_row"]
    tc = R["r1_tax_cols"]
    checks = [
        ("Domestic taxable value: GSTR-1 vs 3B 3.1(a)", f"R1_Outward!C{t1}", f"R1_Outward!D{t1}", "Explain or report net difference in GSTR-9 4/10/11; pay via DRC-03 if under-declared."),
        ("Domestic taxable value: Books vs GSTR-1", f"R1_Outward!B{t1}", f"R1_Outward!C{t1}", "Missed invoices/CN in GSTR-1 - include via amendments up to 30-Nov or in GSTR-9 Pt V."),
        ("Output tax (all heads): GSTR-1 vs 3B", "+".join(f"R1_Outward!{c[0]}{t2}" for c in tc.values()), "0", "Positive = tax short paid in 3B -> DRC-03 with interest."),
        ("Output tax (all heads): Books vs 3B", "+".join(f"R1_Outward!{c[1]}{t2}" for c in tc.values()), "0", "Positive = tax short paid as per books."),
        ("Zero rated: GSTR-1 vs 3B 3.1(b)", f"R1_Outward!C{R['r1_zr']}", f"R1_Outward!D{R['r1_zr']}", "Check export invoices, shipping bills and LUT."),
        ("Nil/exempt: GSTR-1 vs 3B 3.1(c)", f"R1_Outward!C{R['r1_nt']}", f"R1_Outward!D{R['r1_nt']}", "Reporting difference only; correct in GSTR-9 Table 5."),
        ("E-invoice value vs GSTR-1 (e-invoice-able)", f"R1_Outward!B{R['r1_einv']}", f"R1_Outward!C{R['r1_einv']}", "Missing IRNs or IRNs not in GSTR-1 - verify (ASMT-10 trigger)."),
        ("GSTR-9 6J (I - A2) all heads", f"SUM({g9r('6J','D','6J','G')})", "0", "Should be nil: check 6A1, 6H and 6B-6G split."),
        ("GSTR-9 8D (2B - (6B + 8C)) all heads", f"SUM({g9r('8D','D','8D','G')})", "0", "Negative = ITC over 2B (reverse/pay). Positive = explain in 8E/8F."),
        ("GSTR-9 8E + 8F vs 8D (when 8D positive)", f"MAX(0,SUM({g9r('8D','D','8D','G')}))", f"SUM({g9r('8E','D','8F','G')})", "Ideally 8E + 8F = 8D."),
        ("Imports 8I (G - H - H1)", f"SUM({g9r('8I','D','8I','G')})", "0", "Unavailed import IGST lapses (8J) - check BoE in ICEGATE."),
        ("Table 7I vs 3B 4B(1)+4B(2)", f"SUM({g9r('7I','D','7I','G')})",
         "+".join(g3(f"{p}_{h}") for p in ["4b1", "4b2"] for h in ["igst", "cgst", "sgst", "cess"]), "Rule-wise break-up must add up to 3B reversals."),
        ("Blocked/ineligible ITC availed vs 4B(1) reversed", f"R2_ITC!E{R['r2_rev']}+R2_ITC!F{R['r2_rev']}", f"R2_ITC!B{R['r2_rev']}", "Positive = blocked credit not reversed."),
        ("RCM: ITC taken vs RCM tax paid", f"R2_ITC!C{R['r2_rcm']}", f"R2_ITC!B{R['r2_rcm']}", "ITC cannot exceed RCM tax paid."),
        ("Table 9: tax payable vs paid (all heads)", f"SUM({g9r('9_igst','C','9_cess','C')})", f"SUM({g9r('9_igst','I','9_cess','I')})", "Unpaid liability -> DRC-03."),
        ("Part II tax (4N) vs Table 9 payable (excl. RCM)", f"SUM({g9r('4N','D','4N','G')})-SUM({g9r('4G','D','4G','G')})",
         f"SUM({g9r('9_igst','C','9_cess','C')})-SUM({g9r('4G','D','4G','G')})", "Liability declared vs paid during the year."),
        ("HSN outward total (Table 17) vs total turnover 5N", g9("17", "C"), g9("5N", "C"), "HSN summary should cover all outward supplies."),
        ("Interest short paid (R3)", f"R3_TaxPaid!P{R['r3']}", "0", "Pay via DRC-03 (interest)."),
        ("Late fee short paid (R3)", f"R3_TaxPaid!R{R['r3']}", "0", "Check auto-computed late fee in next 3B."),
        ("9C 5R: un-reconciled gross turnover (AT1)", f"GSTR9C!C{G9C['5R']}", "0", "Give reasons in Table 6."),
        ("9C 7G: un-reconciled taxable turnover (AT2)", f"GSTR9C!C{G9C['7G']}", "0", "Give reasons in Table 8; tax in Table 11 if short."),
        ("9C 9R: un-reconciled payment (PT1)", f"SUM(GSTR9C!D{G9C['9R']}:G{G9C['9R']})", "0", "Negative = books liability exceeds GSTR-9: give reasons in Table 10; pay via Table 11."),
        ("9C 12F: un-reconciled ITC (ITC1)", f"GSTR9C!C{G9C['12F']}", "0", "Give reasons in Table 13; tax in Table 16 if excess."),
    ]
    first = r
    R["check_rows"] = {i: first + i - 1 for i in range(1, len(checks) + 1)}
    for i, (lab, v1, v2, todo) in enumerate(checks, 1):
        ws.cell(row=r, column=1, value=i).font = FONT
        ws.cell(row=r, column=2, value=lab).font = FONT
        fml(ws.cell(row=r, column=3), "=" + v1)
        fml(ws.cell(row=r, column=4), "=" + v2)
        fml(ws.cell(row=r, column=5), f"=C{r}-D{r}")
        fml(ws.cell(row=r, column=7), f'=IF(ABS(E{r})<=TOL,"OK","REVIEW")', "@", bold=True)
        n = ws.cell(row=r, column=8, value=todo)
        n.font = FONT_NOTE
        n.alignment = WRAP
        r += 1
    last = r - 1
    r += 1
    ws.cell(row=r, column=2, value="Checks needing review").font = FONT_B
    fml(ws.cell(row=r, column=3), f'=COUNTIF(G{first}:G{last},"REVIEW")', "0", bold=True)
    R["review_count"] = f"C{r}"
    r += 1
    ws.cell(row=r, column=2, value="GSTR-9 applicability").font = FONT
    fml(ws.cell(row=r, column=3), "=Cover!C21", "@", link=True)
    r += 1
    ws.cell(row=r, column=2, value="GSTR-9C applicability").font = FONT
    fml(ws.cell(row=r, column=3), "=Cover!C22", "@", link=True)
    r += 2

    # DRC-03 working
    c = ws.cell(row=r, column=1, value="DRC-03 working - additional liability (choose Y to include)")
    c.font = FONT_B
    c.fill = FILL_SEC
    for j in range(2, 9):
        ws.cell(row=r, column=j).fill = FILL_SEC
    r += 1
    for j, h in enumerate(["#", "Item", "IGST", "CGST", "SGST/UTGST", "Cess", "Include? (Y/N)", "Basis"], 1):
        hdr(ws, r, j, h)
    r += 1
    d0 = r
    t2 = R["r1_tax_row"]
    dcols = R["r2_dom_cols"]
    items = [
        ("Output tax short in 3B vs GSTR-1 (annual, by head)", [f"MAX(0,R1_Outward!{tc[h][0]}{t2})" for h in ["igst", "cgst", "sgst", "cess"]], "R1 block 2"),
        ("Output tax short in 3B vs books (excess over GSTR-1 short)",
         [f"MAX(0,R1_Outward!{tc[h][1]}{t2}-MAX(0,R1_Outward!{tc[h][0]}{t2}))" for h in ["igst", "cgst", "sgst", "cess"]], "R1 block 2"),
        ("ITC availed in 3B over 2B (domestic, annual)", [f"MAX(0,R2_ITC!{dcols[h]}{R['r2_dom']})" for h in ["igst", "cgst", "sgst", "cess"]], "R2 block 1 - after confirming no 8C / timing items"),
        ("Blocked / ineligible ITC availed and not reversed", [f"MAX(0,{i_sum(h, elig='BLK_17_5', claim_months=True)}+{i_sum(h, elig='INELIG_OTHER', claim_months=True)}-{g3('4b1_' + h)})" for h in ["igst", "cgst", "sgst", "cess"]], "Books vs 3B 4B(1)"),
        ("RCM ITC taken in excess of RCM tax paid", ["0", "0", "0", "0"], "Enter manually if R2 block 3 flags"),
    ]
    for i, (lab, vals, basis) in enumerate(items, 1):
        ws.cell(row=r, column=1, value=i).font = FONT
        ws.cell(row=r, column=2, value=lab).font = FONT
        for j, v in enumerate(vals):
            c = ws.cell(row=r, column=3 + j)
            if v == "0":
                inp(c)
            else:
                fml(c, "=" + v)
        g = ws.cell(row=r, column=7, value="N")
        inp(g, "@")
        n = ws.cell(row=r, column=8, value=basis)
        n.font = FONT_NOTE
        r += 1
    add_dv(ws, '"Y,N"', f"G{d0}:G{r - 1}")
    ws.cell(row=r, column=2, value="Tax to be paid via DRC-03 (items marked Y)").font = FONT_B
    for j in range(4):
        L = CL(3 + j)
        fml(ws.cell(row=r, column=3 + j), f'=SUMIF($G{d0}:$G{r - 1},"Y",{L}{d0}:{L}{r - 1})', bold=True, fill=FILL_TOT)
    tot = r
    r += 1
    ws.cell(row=r, column=2, value="Interest payment date (input)").font = FONT
    inp(ws.cell(row=r, column=3), DATEF)
    pdate = f"C{r}"
    MAP["Review_DRC03"] = {"payment_date": pdate, "include": {str(i): f"G{d0 + i - 1}" for i in range(1, 6)},
                           "rcm_excess": {h: f"{CL(3 + j)}{d0 + 4}" for j, h in enumerate(["igst", "cgst", "sgst", "cess"])}}
    r += 1
    ws.cell(row=r, column=2, value="Indicative interest @18% from mid-point of FY (1-Oct) to payment date").font = FONT
    for j in range(4):
        L = CL(3 + j)
        fml(ws.cell(row=r, column=3 + j), f'=IF({pdate}="",0,ROUND({L}{tot}*18%*MAX(0,{pdate}-DATE(FYSTART,10,1))/365,0))')
    r += 1
    n = ws.cell(row=r, column=2, value="Indicative only: compute exact interest month-wise from each 3B due date for the final DRC-03.")
    n.font = FONT_NOTE
    ws.freeze_panes = "A5"


# =================================================================== MAIN
# ===================================================== PORTAL GSTR-9 vs WORKING
PORTAL_KEYS = ["4A", "4B", "4C", "4D", "4E", "4F", "4G", "4G1", "4I", "4J", "4K", "4L", "4N",
               "5A", "5B", "5C", "5C1", "5D", "5E", "5F", "5H", "5I", "5J", "5K", "5N",
               "6A", "6A1", "6A2", "6B_Inputs", "6B_Capital Goods", "6B_Input Services", "6C_Inputs", "6C_Capital Goods", "6C_Input Services",
               "6D_Inputs", "6D_Capital Goods", "6D_Input Services", "6E_Inputs", "6E_Capital Goods", "6F", "6G", "6H", "6I", "6J", "6K", "6L", "6M", "6O",
               "7A", "7A1", "7A2", "7B", "7C", "7D", "7E", "7F", "7G", "7H", "7I", "7J",
               "8A", "8B", "8C", "8D", "8E", "8F", "8G", "8H", "8H1", "8I", "8J", "8K", "10", "11", "12", "13"]


def build_portal(wb):
    ws = wb.create_sheet("IN_Portal_GSTR9")
    title(ws, "Input 10 - GSTR-9 as on the portal (system drafted or filed) vs this working",
          "Fill from the portal's GSTR-9 PDF (scripts/import_returns.py reads it). The officer sees the portal figures first: explain every difference.")
    ws["A3"] = "Portal GSTR-9 is:"
    ws["A3"].font = FONT_B
    inp(ws["C3"], "@")
    ws["C3"] = ""
    add_dv(ws, '"system drafted,filed"', "C3")
    MAP["IN_Portal_GSTR9"] = {"kind": "C3", "rows": {}, "t9": {}}
    heads = ["Table", "Description", "Portal taxable", "Portal Central", "Portal State/UT", "Portal Integrated", "Portal Cess",
             "Working taxable", "Working tax (all heads)", "Portal tax (all heads)", "Diff taxable", "Diff tax", "Status"]
    for j, h in enumerate(heads, 1):
        hdr(ws, 5, j, h, 46 if j == 2 else 15)
    r = 6
    for k in PORTAL_KEYS:
        row9 = G9.get(k)
        if not row9:
            continue
        ws.cell(row=r, column=1, value=k).font = FONT_B
        fml(ws.cell(row=r, column=2), f'=GSTR9!B{row9}&IF(GSTR9!C{row9}<>"",IF(ISNUMBER(GSTR9!C{row9}),""," - "&GSTR9!C{row9}),"")', "@", link=True)
        for j in range(3, 8):
            inp(ws.cell(row=r, column=j))
        typed = k[0] in "678" or k in ("12", "13")
        fml(ws.cell(row=r, column=8), "=0" if typed else f"=N(GSTR9!C{row9})", link=True)
        fml(ws.cell(row=r, column=9), f"=SUM(GSTR9!D{row9}:G{row9})", link=True)
        fml(ws.cell(row=r, column=10), f"=SUM(D{r}:G{r})")
        fml(ws.cell(row=r, column=11), f'=IF(C{r}="",0,H{r}-C{r})')
        fml(ws.cell(row=r, column=12), f'=IF(COUNT(D{r}:G{r})=0,0,I{r}-J{r})')
        fml(ws.cell(row=r, column=13), f'=IF(AND(COUNT(C{r}:G{r})>0,OR(ABS(K{r})>TOL,ABS(L{r})>TOL)),"EXPLAIN",IF(COUNT(C{r}:G{r})=0,"-","OK"))', "@", bold=True)
        MAP["IN_Portal_GSTR9"]["rows"][k] = {"taxable": f"C{r}", "cgst": f"D{r}", "sgst": f"E{r}", "igst": f"F{r}", "cess": f"G{r}"}
        r += 1
    last = r - 1
    r += 1
    for j, h in enumerate(["Table 9", "Description", "Portal tax payable", "", "", "", "", "Working tax payable", "", "", "", "Difference", "Status"], 1):
        if h:
            hdr(ws, r, j, h)
    r += 1
    t9first = r
    for key, lab in [("9_igst", "Integrated tax"), ("9_cgst", "Central tax"), ("9_sgst", "State/UT tax"), ("9_cess", "Cess"), ("9_int", "Interest"), ("9_lf", "Late fee"), ("9_pen", "Penalty"), ("9_oth", "Other")]:
        ws.cell(row=r, column=1, value="9").font = FONT_B
        ws.cell(row=r, column=2, value=lab).font = FONT
        inp(ws.cell(row=r, column=3))
        fml(ws.cell(row=r, column=8), f"=GSTR9!C{G9[key]}", link=True)
        fml(ws.cell(row=r, column=12), f'=IF(C{r}="",0,H{r}-C{r})')
        fml(ws.cell(row=r, column=13), f'=IF(C{r}="","-",IF(ABS(L{r})>TOL,"EXPLAIN","OK"))', "@", bold=True)
        MAP["IN_Portal_GSTR9"]["t9"][key] = {"payable": f"C{r}"}
        r += 1
    r += 1
    ws.cell(row=r, column=2, value="Rows to explain (portal vs working)").font = FONT_B
    fml(ws.cell(row=r, column=12), f'=COUNTIF(M6:M{last},"EXPLAIN")+COUNTIF(M{t9first}:M{r - 2},"EXPLAIN")', "0", bold=True)
    R["portal_explain"] = f"L{r}"
    R["portal_rows"] = (6, last, t9first, r - 2)
    ws.freeze_panes = "C6"


# ===================================================== ALERTS & OFFICER VIEW
def build_alerts(wb):
    law = json.loads((Path(__file__).resolve().parent.parent / "references" / "law.json").read_text())
    ws = wb.create_sheet("Alerts_Officer")
    title(ws, "Law / GST Council changes and possible assessment by the proper officer",
          "Part A lists the changes that apply to the FY on the Cover. Part B shows, table by table, what the officer examines and this working's figure.")
    for k, v in {"A": 10, "B": 16, "C": 44, "D": 18, "E": 70, "F": 40, "G": 16, "H": 12}.items():
        ws.column_dimensions[k].width = v
    r = 4
    c = ws.cell(row=r, column=1, value="Part A - changes and time limits")
    c.font = FONT_B
    c.fill = FILL_SEC
    r += 1
    for j, h in enumerate(["Applies", "Type", "Change", "Tables", "What it means", "Source", "Date / detail"], 1):
        hdr(ws, r, j, h)
    r += 1
    due = "Cover!$C$23"
    labels = {"change": "Law / form change", "risk": "Scrutiny risk", "deadline": "Time limit", "info": "Note"}
    for a in law["law"]:
        lo, hi = a.get("fyFrom"), a.get("fyTo")
        cond = []
        if lo is not None:
            cond.append(f"FYSTART>={lo}")
        if hi is not None:
            cond.append(f"FYSTART<={hi}")
        if a["id"] == "aato2cr":
            cond.append("AATO<=20000000")
        f = f'=IF(AND({",".join(cond)}),"Yes","-")' if cond else '="Yes"'
        fml(ws.cell(row=r, column=1), f, "@", bold=True)
        ws.cell(row=r, column=2, value=labels[a["sev"]]).font = FONT
        ws.cell(row=r, column=3, value=a["title"]).font = FONT_B
        ws.cell(row=r, column=4, value=", ".join(t for t in a["tables"] if t != "cover") or "Whole return").font = FONT
        ws.cell(row=r, column=5, value=a["text"]).font = FONT
        ws.cell(row=r, column=6, value=a["source"] + (" (confirm the current notification / advisory)" if a.get("verify") else "")).font = FONT_NOTE
        det = {"74a": f'="Notice by "&TEXT(EDATE({due},42),"DD-MMM-YYYY")', "73-74": f'="s.73 order by "&TEXT(EDATE({due},36),"DD-MMM-YYYY")&"; s.74 by "&TEXT(EDATE({due},60),"DD-MMM-YYYY")',
               "3yr": f'="Barred after "&TEXT(EDATE({due},36),"DD-MMM-YYYY")', "16-4": '="30-Nov-"&(FYSTART+1)'}.get(a["id"])
        if det:
            fml(ws.cell(row=r, column=7), det, "@")
        for j in range(1, 8):
            ws.cell(row=r, column=j).alignment = WRAP
            ws.cell(row=r, column=j).border = BOX
        r += 1
    r += 1
    c = ws.cell(row=r, column=1, value="Part B - possible assessment by the proper officer (scrutiny s.61 / audit s.65)")
    c.font = FONT_B
    c.fill = FILL_SEC
    r += 1
    for j, h in enumerate(["Table", "Area", "Officer examines", "Likely action", "Keep ready", "This working", "Amount", "Level"], 1):
        hdr(ws, r, j, h)
    r += 1
    cr = R["check_rows"]
    E = lambda i: f"Review_DRC03!E{cr[i]}"
    tds = f"SUM(IN_EInv_EWB!${COLS['IN_EInv_EWB']['tds_value']}${M0}:${COLS['IN_EInv_EWB']['tds_value']}${M1})"
    expo = {
        "4": [("Output tax: GSTR-1 - 3B", f"MAX(0,{E(3)})"), ("Output tax: books - 3B", f"MAX(0,{E(4)})"), ("E-invoice: GSTR-1 - IRN", E(7)),
              ("GSTR-7 TDS value not covered by 4B", f"MAX(0,{tds}-GSTR9!C{G9['4B']})")],
        "4G": [("RCM ITC above RCM tax paid", f"MAX(0,{E(14)})")],
        "5": [("Nil/exempt: GSTR-1 - 3B", E(6)), ("Zero rated: GSTR-1 - 3B", E(5))],
        "6": [("6J difference", E(8))],
        "7": [("Blocked / ineligible ITC not reversed", f"MAX(0,{E(13)})"), ("7I - 3B 4B reversals", E(12))],
        "8": [("ITC above 2B (8D negative)", f"MAX(0,-{E(9)})"), ("Import IGST not availed (8I)", E(11))],
        "9": [("Table 9 payable not paid", f"MAX(0,{E(15)})"), ("Interest short (R3)", E(18))],
        "10": [("Table 14 differential tax unpaid", f"SUM(GSTR9!E{G9['14_igst']}:E{G9['14_cess']})")],
        "17": [("HSN total - turnover 5N", E(17))],
        "9C:5": [("Unreconciled turnover AT1", E(20))],
        "9C:9": [("Unreconciled payment PT1", f"MIN(0,{E(22)})")],
        "9C:12": [("Unreconciled ITC (ITC1)", f"MAX(0,{E(23)})")],
    }
    first = r
    for sc in law["scrutiny"]:
        items = expo.get(sc["table"], [])
        n = max(1, len(items))
        for k in range(n):
            if k == 0:
                ws.cell(row=r, column=1, value=sc["table"]).font = FONT_B
                ws.cell(row=r, column=2, value=sc["title"]).font = FONT_B
                ws.cell(row=r, column=3, value="\n".join("- " + x for x in sc["examines"])).font = FONT
                ws.cell(row=r, column=4, value=sc["notice"]).font = FONT
                ws.cell(row=r, column=5, value="; ".join(sc["keep"])).font = FONT_NOTE
            if items:
                lab, f = items[k]
                ws.cell(row=r, column=6, value=lab).font = FONT
                fml(ws.cell(row=r, column=7), "=" + f)
                fml(ws.cell(row=r, column=8), f'=IF(ABS(G{r})<=TOL,"OK",IF(ABS(G{r})>=100000,"HIGH","MEDIUM"))', "@", bold=True)
            for j in range(1, 9):
                ws.cell(row=r, column=j).alignment = WRAP
                ws.cell(row=r, column=j).border = BOX
            r += 1
        if n > 1:
            for col in (1, 2, 3, 4, 5):
                ws.merge_cells(start_row=r - n, start_column=col, end_row=r - 1, end_column=col)
    ws.cell(row=r, column=1, value="Portal").font = FONT_B
    ws.cell(row=r, column=2, value="Portal GSTR-9 vs working").font = FONT_B
    ws.cell(row=r, column=4, value="Officer sees the portal figures first; explain each row marked EXPLAIN in IN_Portal_GSTR9").font = FONT
    ws.cell(row=r, column=6, value="Portal GSTR-9 rows to explain").font = FONT
    fml(ws.cell(row=r, column=7), "=IN_Portal_GSTR9!" + R["portal_explain"], "0", link=True)
    fml(ws.cell(row=r, column=8), f'=IF(G{r}=0,"OK","EXPLAIN")', "@", bold=True)
    r += 2
    ws.cell(row=r, column=6, value="High items").font = FONT_B
    fml(ws.cell(row=r, column=7), f'=COUNTIF(H{first}:H{r - 2},"HIGH")', "0", bold=True)
    ws.cell(row=r + 1, column=6, value="Medium items").font = FONT_B
    fml(ws.cell(row=r + 1, column=7), f'=COUNTIF(H{first}:H{r - 2},"MEDIUM")', "0", bold=True)
    R["alerts_rows"] = (first, r - 2)
    ws.freeze_panes = "A6"


def main(out):
    wb = Workbook()
    build_cover(wb)
    build_codes(wb)
    build_inputs_long(wb)
    build_monthly(wb, "IN_GSTR3B", "Input 3 - GSTR-3B month-wise (as filed)",
                  "Enter figures as per filed 3B of each month of the FY. 6.1 payable INCLUDES reverse-charge tax. "
                  "Amounts by head; payment columns show the ledger used.", G3B,
                  "Example: Apr 3.1(a) taxable 9,95,000 | CGST 89,550 | SGST 89,550; 4A(5) CGST 45,000 | 6.1 CGST payable 89,550, CGST ITC 45,000, cash 44,550; filed 20-May")
    build_monthly(wb, "IN_GSTR2B", "Input 4 - GSTR-2B month-wise summary",
                  "From the GSTR-2B summary / Excel of each month (ITC available section). Credit notes as negative.", G2B,
                  "Example: Apr B2B CGST 45,000 | SGST 45,000; CDNR CGST -900")
    build_monthly(wb, "IN_EInv_EWB", "Input 7 - E-invoice, e-way bill, TDS and TCS (month-wise)",
                  "E-invoice: from IRP / GSTR-1 auto-populated e-invoice report. EWB: from EWB portal reports. "
                  "TCS: GSTR-8 (TCS credit received). TDS: GSTR-7 (TDS credit received).", GEW,
                  "Example: Apr IRN taxable 9,95,000 | EWB outward 11,74,100")
    build_adjustments(wb)
    build_financials(wb)
    build_r1(wb)
    build_r2(wb)
    build_r3(wb)
    build_gstr9(wb)
    build_gstr9c(wb)
    build_review(wb)
    build_portal(wb)
    build_alerts(wb)
    wb.move_sheet("IN_Portal_GSTR9", offset=-(wb.sheetnames.index("IN_Portal_GSTR9") - wb.sheetnames.index("IN_Financials") - 1))
    for ws in wb.worksheets:
        ws.sheet_properties.tabColor = ("FFC000" if ws.title.startswith("IN_") else
                                        "5B9BD5" if ws.title.startswith("R") and ws.title[1].isdigit() else
                                        "70AD47" if ws.title.startswith("GSTR") else "7F7F7F")
        for row in ws.iter_rows():
            for c in row:
                if c.font is None or c.font.name != F_BASE:
                    c.font = Font(name=F_BASE, size=10, bold=c.font.b if c.font else False, color=c.font.color if c.font else None)
    wb.save(out)
    meta = {"sheets": MAP, "gstr9_rows": G9, "gstr9c_rows": G9C, "recon_anchors": R,
            "months": MONTHS, "outward_codes": [c[0] for c in OUT_CODES], "itc_natures": [n for n, _ in ITC_NATURE]}
    Path(out).with_name(Path(out).stem + "_map.json").write_text(json.dumps(meta, indent=1))
    print("written", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "GST_Annual_Recon_Template.xlsx")
