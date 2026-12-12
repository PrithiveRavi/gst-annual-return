# Law / GST Council changes and the proper officer's view

Generated from `law.json` (same content as the web tool's `src/engine/law.ts`). Items marked *confirm* rest on GSTN advisories or amendments whose notification details should be checked before relying on them.

## Changes and time limits

| Type | FY | Change | Tables | What it means | Source |
|---|---|---|---|---|---|
| Law / form change | 2024-25 on | GSTR-9 optional up to Rs. 2 crore AATO | Return | Annual return in GSTR-9 is exempt for taxpayers with aggregate turnover up to Rs. 2 crore, from FY 2024-25 onwards (earlier given year by year). | 56th GST Council, Agenda 6(h), Annexure B |
| Law / form change | 2024-25 on | New Table 6A1 / 6A2 - prior-year ITC shown separately | 6A1, 6J | ITC of the preceding FY availed in this FY's 3B (Apr-Oct, filed by 30-Nov) goes in 6A1, including reclaims of non-rule 37/37A reversals. 6J now = 6I - 6A2 and should be nil. | 56th GSTC Agenda 6(h), Annexure C; GSTR-9 tool v2.1/v2.2 |
| Law / form change | 2024-25 on | Availed-reversed-reclaimed ITC: 6B once, 7 for reversal, 6H only for reclaim | 6B, 6H, 7 | First availment stays in 6B, the reversal in Table 7 and only the reclaimed amount in 6H. Earlier-year rule 37/37A reclaims go in 6H, other earlier-year reclaims in 6A1. | 56th GSTC Agenda 6(h), para 4(1)(b); GSTR-9 instructions 6B/6H |
| Law / form change | 2024-25 on | 8B now equals 6B only | 8B, 8D | 8B is auto-filled from 6B only (no longer 6B + 6H), so reclaimed ITC no longer distorts 8D. | 56th GSTC Agenda 6(h); GSTR-9 instruction 8B |
| Law / form change | 2024-25 on | New 8H1 - import IGST availed in next FY | 8H1, 8I, 8J | Import IGST of this FY taken in the next FY goes in 8H1 so that 8I/8J do not show it as lapsed. | 56th GSTC Agenda 6(h), para 4(1)(c) |
| Law / form change | 2024-25 on | Table 7 break-up is mandatory again | 7 | The option to report all reversals in 7H is withdrawn: report rule 37, 37A, 38, 39, 42, 43 and s.17(5) reversals in their own rows (7A to 7E). | 56th GSTC Agenda 6(h), Annexure A |
| Law / form change | 2024-25 on | Tables 12 and 13 are mandatory | 12, 13 | Reversal of this FY's ITC in the next FY (12) and this FY's ITC availed in the next FY (13) must be reported. | 56th GSTC Agenda 6(h), Annexure A |
| Law / form change | 2024-25 on | 6E import break-up relaxation withdrawn | 6E | Import ITC must be split between inputs and capital goods in 6E. | 56th GSTC Agenda 6(h), Annexure A |
| Law / form change | 2024-25 on | Additional liability may be paid from the credit ledger | 9, 14, 9C:PV | Tax declared as additional liability in GSTR-9 / 9C can be paid through the electronic credit ledger (s.49(4)) as well as cash; earlier instructions allowed cash only. | 56th GSTC Agenda 6(h), para 4(1)(d), 4(2)(b) |
| Law / form change | 2024-25 on | Table 9 payable is net of negative liability | 9 | Tax payable in Table 9 is the net payable after the negative-liability ledger adjustment shown in 3B Table 6.1. | GSTR-9 Offline Tool v2.2, Table 9 note |
| Law / form change | 2024-25 on | Late fee runs until both GSTR-9 and GSTR-9C are filed | 9C:17, 19 | Late fee is computed from the GSTR-9 due date to the date the complete annual return (9 and, where required, 9C) is filed. 9C now has its own late-fee table. | Circular 246/03/2025-GST; 56th GSTC Agenda 6(h), para 4(2)(c) |
| Law / form change | 2023-24 on | ECO supplies u/s 9(5) reported separately | 4G1, 5C1, 9C:9 | 4G1 (ECO pays tax), 5C1 (supplier through ECO) and 9C K-2 rows; 5N excludes 4G1. | GSTR-9 tool v1.9; Notf. 26/2022-CT |
| Note | 2023-24 on | 8A is built from GSTR-2B, not 2A | 8A | 8A takes eligible documents from GSTR-2B of April to October of the next FY whose document date is within the FY. Reverse-charge, POS-in-supplier-state and s.16(4)-barred documents are excluded. | GSTR-9 instruction 8A; portal Table 8A file notes |
| Note | 2024-25 on | Relaxations continued for FY 2024-25 | 5D, 5E, 5H, 15, 16, 18, 9C:5, 9C:14 | 5D/5E may be combined; 5A-5F may be net of CN/DN/amendments; Tables 15, 16, 18 optional; 9C 5B-5N may be reported through 5O; 9C Table 14 optional. | 56th GSTC Agenda 6(h), Annexure A |
| Law / form change | 2025-26 on (to 2025-26) | Rate rationalisation from 22-Sep-2025 (5% / 18% / 40%) | 17, 9C:9 | Many HSNs changed rate mid-year. Table 17 and 9C Table 9 need HSN x rate rows split at 22-Sep-2025; check books rates for both periods. | 56th GST Council recommendations |
| Note | 2025-26 on | Rule 31D - RSP-based value for pan masala / tobacco from 1-Feb-2026 | 4A, 4B, 17 | Only for goods notified under rule 31D: taxable value is the retail sale price less tax. | Notification 20/2025-Central Tax |
| Time limit | all | ITC time limit - 30 November after the FY | 8C, 13, 6A1 | ITC of the FY can be availed only in returns filed up to 30 November of the next FY (s.16(4)). Later claims are time-barred. | CGST Act s.16(4) |
| Scrutiny risk | all | ITC limited to what appears in GSTR-2B | 8A, 8D, 6B | ITC is available only on documents furnished by suppliers (s.16(2)(aa), rule 36(4)). ITC in 3B above 2B is the first thing compared in scrutiny. | CGST Act s.16(2)(aa); Rule 36(4) |
| Scrutiny risk | all | DRC-01C - ITC in 3B higher than GSTR-2B | 8D, 6A | Where ITC availed exceeds ITC in 2B beyond the notified limit, the system issues DRC-01C; the taxpayer must pay or explain. | Rule 88D |
| Scrutiny risk | all | DRC-01B - liability in GSTR-1 higher than 3B | 4, 9 | Where GSTR-1 liability exceeds 3B beyond the notified limit, DRC-01B is issued and GSTR-1 of the next period is blocked until explained or paid. | Rule 88C |
| Note | all | Interest on ITC only when wrongly availed and utilised | 9, DRC03 | Interest on ineligible ITC is payable only if it was availed and utilised (s.50(3)); on late tax it is on the net cash portion (proviso to s.50(1)). | CGST Act s.50(1), 50(3) |
| Note | 2024-25 on | Invoice Management System (from October 2024) | 8A, 6B | Accept / reject / pending actions in IMS decide what reaches GSTR-2B; credit notes carry 'ITC to be reduced'. Rejected or pending invoices are not in 2B and therefore not in 8A. | GSTN IMS advisory - *confirm* |
| Scrutiny risk | 2025-26 on | E-invoice: 30-day reporting limit for AATO >= Rs. 10 crore | 4B, einv | IRNs cannot be generated for invoices older than 30 days for taxpayers with AATO of Rs. 10 crore or more (from 1-Apr-2025). Unreported B2B invoices show as e-invoice gaps. | GSTN e-invoice advisory - *confirm* |
| Law / form change | 2025-26 on | ISD mandatory for common input services (from 1-Apr-2025) | 6G | Multi-GSTIN entities must distribute common input-service credit through ISD; cross-charge alone may be questioned. | Finance Act 2024: s.2(61), s.20 CGST Act - *confirm* |
| Time limit | 2024-25 on | Demand under s.74A for FY 2024-25 onwards | Return | Single section for demands: show-cause notice within 42 months of the annual-return due date, order within 12 months of the notice (extendable by 6 months). | Finance (No. 2) Act 2024, s.74A CGST Act |
| Time limit | all (to 2023-24) | Demand under s.73 / s.74 | Return | Order within 3 years (s.73) or 5 years (s.74, fraud) of the annual-return due date; the notice at least 3 / 6 months before. | CGST Act s.73(10), 74(10) |
| Time limit | all | Annual return cannot be filed 3 years after its due date | Return | Return filing is barred after three years from the due date (s.44(2) as amended); file well before the bar. | Finance Act 2023, s.44(2) CGST Act; GSTN advisory - *confirm* |
| Note | all | GSTR-9 late fee per day | 19, 9C:17 | AATO up to Rs. 5 crore: Rs. 50/day, max 0.04% of turnover in the State; Rs. 5-20 crore: Rs. 100/day, max 0.04%; above Rs. 20 crore: Rs. 200/day, max 0.5% (CGST + SGST together). | Notification 07/2023-Central Tax - *confirm* |

## Possible assessment by the proper officer, table by table

### Table 4 - taxable outward supplies

Officer examines:
- GSTR-1 vs 3B liability month-wise (DRC-01B, rule 88C)
- E-invoice (IRN) and e-way bill values vs GSTR-1 B2B
- GSTR-7 TDS and GSTR-8 TCS values credited vs turnover declared
- Turnover in ITR / Form 26AS-AIS and audited accounts vs 5N

Likely action: ASMT-10 (s.61) then DRC-01 u/s 73/74 (FY up to 2023-24) or 74A (FY 2024-25 on), tax with interest u/s 50

Keep ready: Month-wise GSTR-1 vs 3B reconciliation; IRN / EWB reports; Reasons for each difference (amendments, CN timing, advances)

### 4G - reverse charge inward supplies

Officer examines:
- RCM tax paid (3.1(d)) vs RCM expense heads in P&L: legal, GTA, security, sponsorship, rent from unregistered, director fees, import of services
- RCM ITC (6C/6D/6F) not exceeding RCM tax paid in cash

Likely action: DRC-01 for unpaid RCM with interest; ITC on it allowed only after payment

Keep ready: Ledger-wise RCM working; Cash challans / 3B 6.1(B)

### Table 5 - exempt, nil, zero-rated, non-GST

Officer examines:
- Exports and SEZ supplies vs shipping bills / LUT / SEZ endorsements
- Exempt supplies vs rule 42/43 reversal in 7C/7D
- Non-GST and 'no supply' items in books treated as supplies

Likely action: DRC-01 on exports without LUT or unsupported exemption; reversal under rule 42/43

Keep ready: LUT, shipping bills, BRC/FIRC; Exemption notification for each exempt item

### Table 6 - ITC availed

Officer examines:
- 6J difference (should be nil)
- 6A1 prior-year ITC within the s.16(4) time limit
- Capital goods vs fixed-asset additions
- ISD credit (6G) vs ISD returns

Likely action: DRC-01 for excess ITC with interest u/s 50(3) if utilised; penalty u/s 73/74/74A

Keep ready: 3B 4A month-wise; Purchase register with GSTR-2B match; Fixed-asset register

### Table 7 - reversals

Officer examines:
- Blocked credits u/s 17(5) in expense ledgers (vehicles, food, works contract, gifts)
- Rule 42/43 annual re-computation
- Rule 37 reversal for suppliers unpaid beyond 180 days; rule 37A where supplier did not file 3B

Likely action: DRC-01 for reversal with interest

Keep ready: Rule 42/43 working; Creditors ageing (rule 37); 17(5) ledger review

### Table 8 - ITC vs GSTR-2B

Officer examines:
- 8D negative: ITC availed above 2B - DRC-01C (rule 88D) and demand
- 8D positive: ITC not taken, explained in 8E/8F (lapses)
- Imports: 8G vs ICEGATE BoE IGST; 8H1 next-FY availment

Likely action: DRC-01C intimation, then DRC-01 for ITC not supported by 2B (s.16(2)(aa))

Keep ready: Invoice-level 2B / 8A reconciliation; Supplier confirmations for 2B gaps; BoE copies

### Table 9 - tax paid

Officer examines:
- Tax payable vs paid in cash and ITC (difference column)
- RCM tax paid in cash only
- Interest u/s 50 on delayed filing (system-computed interest in 3B 5.1)
- Late fee paid

Likely action: DRC-01 / recovery u/s 79 for unpaid tax and interest

Keep ready: 3B 6.1 month-wise; Cash and credit ledger extracts

### Tables 10-14 - next-year declarations

Officer examines:
- Supplies of the FY declared in Apr-Oct of next FY (10/11) with tax paid (14)
- ITC of the FY reversed / availed in next FY (12/13) within 30-Nov limit

Likely action: Interest on tax of Table 14 paid late; disallowance of 13 beyond the time limit

Keep ready: Next-FY GSTR-1 amendments and 3B extracts

### Table 17 - HSN summary

Officer examines:
- Rate applied for each HSN against the rate schedule (classification disputes)
- HSN total vs turnover
- FY 2025-26: rate change on 22-Sep-2025

Likely action: DRC-01 for short rate with interest

Keep ready: Item master with HSN and rate; Rate notifications relied on

### 9C Table 5 - turnover vs audited accounts

Officer examines:
- Audited revenue vs GSTR-9 turnover (AT1)
- Other income that is a supply (scrap, asset sale, rent)
- Unbilled revenue and advances

Likely action: ASMT-10 / audit u/s 65; DRC-01 on unexplained turnover

Keep ready: Audited financials; Reconciliation with reasons (Table 6)

### 9C Table 9 - rate-wise liability

Officer examines:
- Rate-wise tax per books vs tax paid (PT1)
- Mixed-rate items and rate changes

Likely action: Additional liability through DRC-03 / Pt V, else DRC-01

Keep ready: Rate-wise sales summary from books

### 9C Table 12 - ITC per books vs GSTR-9

Officer examines:
- ITC per books (GST input ledgers) vs 7J (ITC1)
- ITC of earlier / later years (12B/12C)

Likely action: Tax on unreconciled ITC in Table 16 / DRC-01

Keep ready: GST input ledgers; Year-wise ITC working
