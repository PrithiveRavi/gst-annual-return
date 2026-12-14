---
name: gst-annual-recon-9-9c
description: Year-end GST reconciliation for a client (books vs GSTR-1 vs GSTR-3B vs GSTR-2B / Table 8A, e-invoice/EWB, GSTR-7 TDS, interest and late fee) that produces a filled GSTR-9 and GSTR-9C working file, a portal-vs-working comparison, law/GST Council change alerts with the proper officer's likely scrutiny per table, a DRC-03 working and the official GSTN GSTR-9 / 9C offline-tool .xlsm files. Reads portal PDFs (GSTR-1, GSTR-3B, GSTR-9), portal JSON, GSTR-2B and Table 8A Excel and ZIPs of them. Use whenever the user asks for a GST annual return, GSTR-9, GSTR-9C, annual GST reconciliation, year-end GST recon or "9 and 9C" for a client and FY (2024-25 format onwards).
---

# GST year-end reconciliation + GSTR-9 / GSTR-9C

Outputs for each client and FY:
1. `<Client>_<FY>_GST_Annual_Recon.xlsx`: the working file, with input sheets, recons (R1–R3), GSTR9, GSTR9C and Review_DRC03.
2. `GSTR9_<GSTIN>_<FY>.xlsm` and `GSTR9C_<GSTIN>_<FY>.xlsm`: the official GSTN offline tools, pre-filled.
3. A short review memo: the REVIEW items, the DRC-03 amount, open questions for the client.

Format basis: GSTR-9 / 9C as amended for FY 2024-25 (56th GST Council, Agenda 6(h), Annex C & D). That amendment added Table 6A1/6A2 and 7A1/7A2. Table 8B now equals 6B only, and it added 8H1, 4G1/5C1, the 9C Table 9 "payable" basis and the 9C late-fee table. FY 2025-26 is assumed to use the same structure plus the 40% slab. Check this against the notified form and the GSTN tool's release notes.

## Files in this skill
- `assets/GST_Annual_Recon_Template.xlsx` + `_map.json`: the blank working template. Regenerate it with `scripts/build_template.py` after any change.
- `assets/utilities/`: bundled GSTN tools (GSTR-9 Offline Tool v2.2, GSTR-9C Utility v2.9).
  - **Use the user's latest copies first.** They live in the Google Drive folder **"GST Annual return tool"**. Search Drive for that folder and download `GSTR_9_Offline_Utility.zip` and `GSTR_9C_Offline_Utility.zip`. If the ReleaseNotes show a newer version than the bundled one, use the newer one.
  - The folder also holds the 56th GSTC agenda, notifications such as 20/2025-CT, and GSTN's Matching Offline Tool (Windows desktop tool for invoice-level 2B matching).
- `scripts/import_returns.py`: reads portal downloads into the client JSON (merging): GSTR-1 summary PDF / JSON, GSTR-3B PDF / JSON (incl. 6.1 payment split and ARN date), GSTR-9 PDF (system drafted or filed → `_portal9`), GSTR-2B portal Excel or a consolidated 2B workbook (month-wise summary + invoice list), GSTR-7 TDS workbook, the portal Table 8A file R9_8A (→ `_8a`, used as 8A), Tally / ERP registers (sales, purchase, debit / credit note, returns, journal, advance receipt; ledger-wise columns read by `scripts/registers.py`) and ZIPs of any of these. Same logic as the web tool (gst.taxchennai.org).
- `scripts/fill_workbook.py`: normalized client JSON → template.
- `scripts/read_results.py`: reads the recalculated workbook → checks, GSTR-9/9C headline figures, DRC-03 (JSON).
- `scripts/export_to_utility.py`: recalculated workbook → the official .xlsm tools. It edits the sheet XML directly, so macros, buttons, protection and validations stay intact.
- `scripts/make_sample_data.py`: dummy client with planted differences, for testing.
- `references/data_schema.md`: the client JSON layout. **Read before building the JSON.**
- `references/law.json` / `references/law_alerts.md`: law and GST Council changes by FY with sources, and the proper officer's view of each table. The template's Alerts_Officer sheet is built from law.json; keep it in step with the web tool (`gst-web/test/export-law.ts` writes it).
- `references/source_mapping.md`: how to read each client source (Tally/ERP, GSTR-1/3B/2B downloads, IRN/EWB, AFS) and which code or field it maps to, plus the FY 2024-25 rules. **Read before mapping data.**

## Workflow

1. **Scope.** Confirm GSTIN, FY and AATO with the user, or read them from the client folder.
   - GSTR-9 is optional when AATO ≤ ₹2 crore. GSTR-9C (self-certified) applies when AATO > ₹5 crore. The due date is 31 December after the FY.
   - Ask which basis to use for Part II: Books (default) or GSTR-1.
   - Ask whether the client has a GSTR-9 already downloaded from the portal (system-computed JSON imported into the tool).
2. **Inventory the client folder.** List every file and classify it: sales register, purchase/ITC register, GSTR-1 (Excel/JSON/PDF), GSTR-3B (PDF/JSON), GSTR-2B (Excel per month), e-invoice/EWB reports, audited financials, last year's GSTR-9. Tell the user what is missing; the most common gaps are 2B for some months, the 3B filing dates and the rule-wise reversals.
3. **Import the portal files first**:
   ```bash
   python scripts/import_returns.py client_data.json --fy 2025-26 <client folder files or ZIPs ...>
   ```
   Read the printed log: every file is listed with what was read and its warnings (FY mismatch, duplicate month, sections not found, 8A exclusions, register Grand Total tie, undated Tally Educational vouchers, blank customer GSTINs treated as B2C, possible s.17(5) ledgers). Debit / credit notes and returns from the registers are netted into the books figures before the recon. Then **build the rest of `client_data.json`** (books, adjustments, financials)
   - Invoice-level registers are preferred, up to 5,000 rows per sheet. Summarise beyond that by Month × Code × Rate.
   - Map every sales line to an outward code, and every purchase line to a nature, type, eligibility and "availed in 3B" month.
   - Never invent figures. If a value is unknown, leave it blank and add it to the open-questions list.
4. **Fill and recalculate:**
   ```bash
   python scripts/fill_workbook.py assets/GST_Annual_Recon_Template.xlsx client_data.json <out>.xlsx
   python <xlsx-skill>/scripts/recalc.py <out>.xlsx 180
   python scripts/read_results.py <out>.xlsx assets/GST_Annual_Recon_Template_map.json
   ```
   Fix every fill warning, such as an unknown code or month. Recalc must report 0 errors.
5. **Work the REVIEW items** in Review_DRC03, the **EXPLAIN rows in IN_Portal_GSTR9** (the officer sees the portal figures first) and the **HIGH / MEDIUM items in Alerts_Officer**. For each one, find the cause in R1/R2/R3 month-wise and either correct the mapping or record it:
   - the rule-wise reversals (7A–7H), 6A1, 6H, 8E/8F and Part V in `IN_Adjustments`;
   - the 9C adjustments and reasons in `IN_Financials`;
   - the items to pay, marked Y in the DRC-03 block.
   Refill and recalc until every remaining REVIEW item has an explanation. Two checks must be met, not just explained:
   - 6J must be nil.
   - 7I must equal 3B 4B(1)+4B(2).
6. **Export to the GSTN tools:**
   ```bash
   python scripts/export_to_utility.py <out>.xlsx assets/GST_Annual_Recon_Template_map.json \
     --gstr9 "<GSTR-9 Offline Tool>.xlsm" --gstr9c "<GSTR_9C_Offline_Utility>.xlsm" \
     --outdir <client folder>/GSTR9_9C_<FY> [--editable-only] [--audit-act "Companies Act, 2013"]
   ```
   - Use `--editable-only` when the .xlsm passed in already has the portal's system-computed GSTR-9 imported. Locked auto-populated cells then keep the portal values: 6A, 6A2, 8A, 8B, 8H, Table 9 cash/ITC and 14 payable.
   - Without that flag every value is written, which suits review before the portal data is in.
   - Read `export_log.json` and pass its notes on. In particular, 9C 9L–9O interest/late fee is placed whole in the Central tax column and must be split by head.
7. **Memo.** Use the docs skill (or docx if the user wants Word). `read_results.py` now also returns `law_alerts`, `officer_view` and `portal_gstr9`. Cover:
   - client and applicability;
   - a table of the REVIEW items with cause and treatment;
   - the DRC-03 by head, with indicative interest;
   - the 9C un-reconciled AT1/AT2/PT1/ITC1 and their reasons;
   - possible assessment by the officer, table by table (Alerts_Officer Part B), and the portal-vs-working differences;
   - the law / Council changes applied for the FY (Alerts_Officer Part A), noting items marked "confirm";
   - open questions;
   - the filing steps: open each .xlsm in Excel on Windows, enable macros, Validate Sheet, Generate JSON, upload on the portal, file 9 before 9C, and pay DRC-03 before filing.

## Template sheets added for scrutiny
- **IN_Portal_GSTR9**: portal GSTR-9 (system drafted or filed) row by row against this working; EXPLAIN where they differ beyond the tolerance.
- **Alerts_Officer**: Part A, the law / Council changes that apply to the FY on the Cover (with computed dates: s.74A notice limit, 3-year filing bar, 30-Nov ITC limit); Part B, what the proper officer examines for each table, the likely notice (ASMT-10, DRC-01B, DRC-01C, DRC-01 u/s 73/74/74A), papers to keep and this working's figure with OK / MEDIUM / HIGH.
- **IN_Adjustments 8A_ovr**: 8A from the portal Table 8A file (filled by import_returns.py); blank = 2B summary.

## Rules that matter (FY 2024-25 onwards)
- **6A1.** Prior-year ITC availed in this FY's 3B (Apr–Oct, filed by 30-Nov) goes here. This includes reclaims of non-r.37/37A reversals of earlier years. Then 6J = 6I − 6A2 should be nil.
- **ITC availed, reversed and reclaimed in the same FY:** first availment in 6B, reversal in Table 7, the reclaim only in 6H. Earlier-year r.37/37A reclaims go to 6H.
- **8B = 6B only** (no longer 6B + 6H). 8A comes from GSTR-2B Table 3 Part A (I).
- **8C / Table 13** is ITC of this FY availed in the next FY up to 30-Nov (s.16(4)). **8H1** is import IGST availed in the next FY.
- **Table 7 break-up is mandatory**: the "all in 7H" relaxation was withdrawn. Tables 12 and 13 are mandatory. Tables 15, 16 and 18 stay optional, and 5D/5E may be combined.
- **Additional liability** in GSTR-9/9C may be paid from the credit ledger (s.49(4)) or in cash.
- **Late fee** for GSTR-9/9C runs from the due date until both returns are filed (Circular 246/03/2025-GST). The 9C late-fee table is new.
- **Table 9 payable from FY 2024-25** is net of the negative-liability ledger (GSTN tool note).
- **FY 2025-26:**
  - The rate changes from 22-Sep-2025 add the 40% slab; the template and tool support it.
  - Rule 31D (RSP-based valuation for pan masala and tobacco, Notf. 20/2025-CT) applies from 1-Feb-2026. Check that it affects the client before relying on it.

## Limits
- The Excel tools' macros (Validate / Generate JSON) need Microsoft Excel on Windows. This skill fills the cells; the user runs the macros.
- Interest in R3 and the DRC-03 block is indicative. Compute it month-wise from each due date before payment.
- QRMP due dates are approximate; use the override column in R3.
