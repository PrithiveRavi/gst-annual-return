# GST Annual Return tool (GSTR-9 / GSTR-9C / year-end recon)

Web tool for office staff to prepare the year-end GST reconciliation, GSTR-9 and GSTR-9C for clients.
It runs on Cloudflare Workers at **gst.taxchennai.org**, keeps data in D1 and R2, and uses username + password logins.

## What it does
- **Clients and returns:** one return per client per FY (2024-25 and 2025-26), each with a status (In progress → Review → Ready to file → Filed). Saves are version-checked, so two users can't silently overwrite each other.
- **Imports:**
  - the filled Excel recon template;
  - GSTR-1 JSON (monthly);
  - GSTR-3B JSON (monthly);
  - GSTR-2B Excel (monthly, kept at invoice level for matching);
  - Tally/ERP sales and purchase registers (.xlsx/.csv) with on-screen column mapping.
- **Edit data:** every input table can be edited on screen, and the adjustments and 9C inputs are forms.
- **Recon:** R1 outward (books vs GSTR-1 vs 3B, zero-rated, exempt, ECO, e-invoice/EWB), R2 ITC (books vs 2B vs 3B, imports, RCM, ISD, reversals, timing), R3 tax paid (interest @18%, late fee).
- **GSTR-9 and GSTR-9C:** every table in the FY 2024-25 format (6A1/6A2, 7A1/7A2, 8B = 6B, 8H1, 4G1/5C1, 9C Table 9 payable, Table 17 late fee).
- **Review & DRC-03:** 23 exception checks with notes, DRC-03 working with indicative interest, and open points.
- **2B matching:** books ITC vs 2B invoices on GSTIN and invoice number (normalised), then GSTIN and taxable value.
- **Downloads:**
  - the recon workbook (.xlsx, with formulas);
  - the official GSTN GSTR-9 Offline Tool and GSTR-9C Utility (.xlsm), pre-filled with macros intact, with an option to fill editable cells only;
  - a review memo (.docx);
  - the data as .json.
- **Admin:** users (temporary passwords, forced change), uploading new GSTN tool versions, activity log.

All calculation runs in the browser. `src/engine/engine.ts` is a line-by-line port of the Excel template's formulas, checked by `npm test` against the LibreOffice-recalculated template (1,050 values, 0 differences).

## Layout
```
src/engine/   calculation engine, xlsx reader/writer, template I/O, GSTN tool export, importers, memo
src/app/      React UI
worker/       Cloudflare Worker API (auth, clients, returns, files, assets) + D1 schema
assets/       recon template + GSTN offline tools (upload these once under Settings)
test/         engine-vs-Excel comparison and importer tests
```

## Cloudflare resources (account: Prithiveandco@gmail.com's Account)
| Resource | Name | Status |
|---|---|---|
| D1 database | `gst-annual-return` (`bfe7bad7-899d-497c-93b2-76928a1073f4`) | created, schema applied |
| R2 bucket | `gst-annual-return-files` | **create after enabling R2 in the dashboard** |
| Worker | `gst-annual-return` | deployed by Workers Builds from this repo |
| Custom domain | `gst.taxchennai.org` | set in `wrangler.jsonc` routes |
| Secret | `SETUP_TOKEN` | one-time token for creating the first admin |

## Deploy with Workers Builds (GitHub)
1. **Enable R2:** Cloudflare dashboard → R2 → enable (the free tier needs a payment method on file). Then create the bucket `gst-annual-return-files`, location hint Asia-Pacific.
2. **Connect the repo:** Workers & Pages → Create → Import a repository → pick this repo.
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Root directory: `/`
3. **Wait for the first build to finish**, then set the secret: Workers & Pages → gst-annual-return → Settings → Variables and Secrets → add secret `SETUP_TOKEN`.
4. **Create the admin:** open https://gst.taxchennai.org, enter the setup token and create the admin account. The setup page closes for good once an admin exists.
5. **Upload the files:** Settings → upload the recon template and the two GSTN tools from `assets/`. When GSTN releases a new tool version, upload it the same way.
6. **Add staff:** Users → add each person with a temporary password.

From then on, every push to the main branch redeploys.

## Local development
```bash
npm install
echo "SETUP_TOKEN=local-test-token" > .dev.vars
npx wrangler d1 execute gst-annual-return --local --file worker/schema.sql
npm run build && npx wrangler dev --local
npm test
```

## Security notes
- **Passwords:** PBKDF2-SHA256 with 100k iterations and a per-user salt. Accounts lock for 15 minutes after 5 failed sign-ins.
- **Sessions:** a random 256-bit token in an HttpOnly, Secure, SameSite=Strict cookie, stored hashed. Sessions last 12 hours, extended while in use, and end on password change.
- **Request forgery:** every state-changing request must carry `X-Requested-With: gst-app`.
- **Headers:** CSP, X-Frame-Options DENY, nosniff and no-referrer across domains (see `public/_headers`). Search engines are told not to index the site.
- **Client data stays private:** GST data is stored in your private R2 bucket and D1. Nothing is sent to third parties, and file parsing happens in the user's browser.
- **Audit:** an activity log records sign-ins, saves, uploads and user changes.

## Limits
- **Portal readers:** the GSTR-1/3B JSON and 2B Excel readers follow the published portal layouts. Check the first import of each kind against portal figures. GSTR-1 amendment sections are reported for manual AMD_* entry.
- **GSTN tool macros:** Validate / Generate JSON need Microsoft Excel on Windows.
- **Interest:** the figure is indicative (net-cash basis, 18%). QRMP due dates are approximate; use the overrides.
