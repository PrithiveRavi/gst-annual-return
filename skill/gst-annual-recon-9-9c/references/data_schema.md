# client_data.json layout

All amounts are in Rupees, as plain numbers ("1,00,000" and "(500)" are accepted). Dates use `YYYY-MM-DD` (`DD-MM-YYYY` and `DD/MM/YYYY` are also accepted). Months are always `Apr` … `Mar` of the FY.
Every key is optional; leave out what you don't have. `fill_workbook.py` warns about unknown keys, months and codes.

```json
{
 "cover": {"client_name": "", "gstin": "", "legal_name": "", "trade_name": "", "state": "",
           "fy": "2024-25", "aato": 0, "freq": "Monthly|QRMP", "basis": "Books|GSTR-1",
           "itc_src": "Books|3B", "tol": 100, "audit": "Yes|No", "prepared_by": "", "prep_date": "2025-11-15"},

 "IN_Books_Sales": [ {"month": "Apr", "code": "B2B", "rate": 18, "hsn": "7308", "ref": "INV-1",
                      "taxable": 0, "igst": 0, "cgst": 0, "sgst": 0, "cess": 0, "remarks": ""} ],
 "IN_GSTR1":       [ same fields as IN_Books_Sales ],

 "IN_Books_ITC": [ {"month": "Apr", "nature": "DOM", "type": "Inputs", "rate": 18, "elig": "ELIGIBLE",
                    "claim": "Apr", "gstin": "", "name": "", "inv_no": "", "inv_date": "2024-04-03",
                    "taxable": 0, "igst": 0, "cgst": 0, "sgst": 0, "cess": 0, "in_2b": "Y", "remarks": ""} ],

 "IN_HSN_Out": [ {"hsn": "7308", "desc": "", "uqc": "KGS", "qty": 0, "taxable": 0, "rate": 18,
                  "igst": 0, "cgst": 0, "sgst": 0, "cess": 0, "conc": "No"} ],
 "IN_HSN_In":  [ same ],

 "IN_GSTR3B":   {"Apr": {"31a_taxable": 0, "...": 0, "oth_filed_on": "2024-05-20"}},
 "IN_GSTR2B":   {"Apr": {"b2b_igst": 0, "...": 0}},
 "IN_EInv_EWB": {"Apr": {"einv_taxable": 0, "ewb_out_value": 0, "...": 0}},

 "IN_Adjustments": {"6A1": {"cgst": 0, "sgst": 0, "igst": 0, "cess": 0}, "7C": {"cgst": 0}, "10": {"taxable": 0, "cgst": 0},
                    "9_pen": {"payable": 0, "paid_cash": 0}, "14_cgst": {"payable": 0, "paid": 0},
                    "15A": {"cgst": 0, "interest": 0}, "19A": {"payable": 0, "paid": 0}, "remarks": {"text": ""}},

 "IN_Financials": {"rev_ops": 0, "add_supply": 0, "less_nonsupply": 0, "less_other_gstin": 0,
                   "5B": 0, "5H": 0, "5O": 0, "12A": 0, "12B": 0, "12C": 0,
                   "14A": {"amount": 0, "total_itc": 0, "eligible_itc": 0},
                   "t11_18": {"taxable": 0, "cgst": 0, "sgst": 0, "igst": 0, "cess": 0},
                   "16_cgst": 0, "pv_demand": {"cgst": 0}, "17B": {"payable": 0, "paid": 0},
                   "r6a": "reason text", "r8a": "", "r10a": "", "r13a": "", "r15a": ""},

 "_portal9": {"kind": "system drafted|filed", "fy": "2025-26",
              "rows": {"4B": {"taxable": 0, "cgst": 0, "sgst": 0, "igst": 0, "cess": 0}, "6B_Inputs": {"cgst": 0}},
              "t9": {"9_igst": {"payable": 0, "cash": 0, "c": 0, "s": 0, "i": 0, "x": 0}}},
 "_8a": {"igst": 0, "cgst": 0, "sgst": 0, "cess": 0, "docs": 0, "excluded": [{"reason": "", "count": 0, "tax": 0}], "nextFyPeriods": 0},
 "_twoB": {"Apr": [{"gstin": "", "inv_no": "", "taxable": 0, "igst": 0, "cgst": 0, "sgst": 0, "cess": 0, "section": "B2B", "rcm": false, "available": true}]},

 "R3_TaxPaid":  {"due_override": {"Jun": "2024-07-22"}},
 "Review_DRC03": {"payment_date": "2025-11-28", "include": {"1": "Y", "2": "N", "3": "Y", "4": "N", "5": "N"},
                  "rcm_excess": {"igst": 0, "cgst": 0, "sgst": 0, "cess": 0}}
}
```
`_portal9`, `_8a` and `_twoB` are written by `import_returns.py` (and by the web tool's JSON download). `_portal9` fills IN_Portal_GSTR9, `_8a` fills IN_Adjustments `8A_ovr`; `_twoB` is invoice-level 2B / 8A data for matching and is not written to the workbook.

A plain number for a keyed item, such as `"rev_ops": 0`, goes into that item's first column.

## Outward codes (IN_Books_Sales / IN_GSTR1 `code`)
| Code | GSTR-9 | Meaning | Sign |
|---|---|---|---|
| B2C | 4A | B2CL + B2CS | + |
| B2B | 4B | registered recipients (forward charge) | + |
| EXP_WP / SEZ_WP | 4C / 4D | exports / SEZ with tax | + |
| DEEMED | 4E | deemed exports | + |
| ADV | 4F | advances (net of adjustments) | + |
| ECO95_OP | 4G1 | you are the ECO paying u/s 9(5) | + |
| CN_TAX / DN_TAX | 4I / 4J | CN / DN on 4B–4E (enter positive) | − / + |
| AMD_TAX_UP / AMD_TAX_DN | 4K / 4L | amendments up / down (enter positive) | + / − |
| EXP_WOP / SEZ_WOP | 5A / 5B | LUT exports / SEZ | + |
| RCM_OUT | 5C | outward supplies where the recipient pays under RCM | + |
| ECO95_SUP | 5C1 | your supplies via an ECO that pays u/s 9(5) | + |
| EXEMPT / NIL / NONGST | 5D / 5E / 5F | | + |
| CN_NT / DN_NT / AMD_NT_UP / AMD_NT_DN | 5H–5K | on 5A–5F (enter positive) | − + + − |

## ITC fields (IN_Books_ITC)
- `nature`: DOM (forward charge incl. SEZ services → 6B), RCM_URD (6C), RCM_REG (6D), IMP_G (6E, incl. SEZ goods), IMP_S (6F), ISD (6G).
- `type`: Inputs, Capital Goods or Input Services.
- `elig`: ELIGIBLE, BLK_17_5 or INELIG_OTHER.
- `claim`: the 3B month the ITC was availed (`Apr`…`Mar`), or NEXTFY (8C/13), NOTAVAILED (8E/8F) or LAPSED.
  - Blocked or ineligible lines with a month in `claim` were availed, so they must be reversed in 4B(1) / 7E.

## GSTR-3B month keys (IN_GSTR3B)
| Key group | Fields |
|---|---|
| `31a_` | taxable, igst, cgst, sgst, cess |
| `31b_` | taxable, igst, cess |
| `31c_` | taxable |
| `31d_` | taxable, igst, cgst, sgst, cess |
| `31e_` | taxable |
| `311i_` | taxable, igst, cgst, sgst, cess |
| `311ii_` | taxable |
| `4a1_`, `4a2_` | igst, cess |
| `4a3_`, `4a4_`, `4a5_`, `4b1_`, `4b2_`, `4d1_`, `4d2_` | igst, cgst, sgst, cess |
| `pigst_` | payable, itc_igst, itc_cgst, itc_sgst, cash |
| `pcgst_` | payable, itc_igst, itc_cgst, cash |
| `psgst_` | payable, itc_igst, itc_sgst, cash |
| `pcess_` | payable, itc_cess, cash |
| `oth_` | interest, latefee, filed_on |

The 6.1 `payable` amounts include reverse-charge tax.

## GSTR-2B month keys (IN_GSTR2B)
| Key group | Fields | Note |
|---|---|---|
| `b2b_` | taxable, igst, cgst, sgst, cess | |
| `cdnr_` | taxable, igst, cgst, sgst, cess | credit notes NEGATIVE |
| `isd_` | igst, cgst, sgst, cess | |
| `impg_`, `impgsez_` | taxable, igst, cess | |
| `rcm_` | taxable, igst, cgst, sgst, cess | info only |
| `na_` | igst, cgst, sgst, cess | ITC not available, info only |

## E-invoice / EWB / TDS / TCS month keys (IN_EInv_EWB)
| Key group | Fields |
|---|---|
| `einv_` | taxable, igst, cgst, sgst, cess |
| `ewb_` | out_value, in_value |
| `tcs_` | net_value, igst, cgst, sgst |
| `tds_` | value, igst, cgst, sgst |

## Keys in IN_Adjustments
| Key | Fields | Notes |
|---|---|---|
| 6A1, 6H, 6K, 6L, 6M, 7A, 7A1, 7A2, 7B, 7C, 7D, 7E, 7F, 7G, 7H, 8E, 8F, 8H1 | cgst, sgst, igst, cess | |
| 8A_ovr, 8C_ovr, 8G_ovr | cgst, sgst, igst, cess | overrides; leave blank to use the computed value (8A_ovr = portal Table 8A) |
| 9_pen, 9_oth | payable, paid_cash | |
| 10, 11, 12, 13 | taxable, cgst, sgst, igst, cess | |
| 14_igst, 14_cgst, 14_sgst, 14_cess, 14_int | payable, paid | |
| 15A–15G | cgst, sgst, igst, cess, interest, penalty, latefee | |
| 16A–16C | taxable, cgst, sgst, igst, cess | |
| 19A, 19B | payable, paid | |
| remarks | text | |

## Keys in IN_Financials
| Key | Fields | Notes |
|---|---|---|
| rev_ops, add_supply, less_nonsupply, less_other_gstin | amount | |
| 5B–5O | amount | enter positive except M, N, O, which take their own sign |
| 12A, 12B, 12C | amount | |
| 14A–14Q | amount, total_itc, eligible_itc | |
| t11_5, t11_6, t11_12, t11_18, t11_28, t11_40, t11_3, t11_025, t11_01, t11_oth, t11_eco, t11_int, t11_lf, t11_pen, t11_others | taxable, cgst, sgst, igst, cess | |
| 16_cgst, 16_sgst, 16_igst, 16_cess, 16_int, 16_pen | amount | |
| pv_other_supp, pv_refund, pv_demand, pv_other | taxable, cgst, sgst, igst, cess | |
| 17A, 17B, 17C | payable, paid | |
| r6a–r6c, r8a–r8c, r10a–r10c, r13a–r13c, r15a–r15c | text | |
