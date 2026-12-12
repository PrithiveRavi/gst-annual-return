# Excel skill: gst-annual-recon-9-9c

The Claude skill version of this tool (same calculations as the web app):

- `gst-annual-recon-9-9c/SKILL.md`: workflow and rules
- `scripts/import_returns.py`: reads portal PDFs (GSTR-1, GSTR-3B, GSTR-9), JSON, GSTR-2B / Table 8A Excel, GSTR-7 and ZIPs into client_data.json
- `scripts/build_template.py`: builds `assets/GST_Annual_Recon_Template.xlsx` (+ `_map.json`); the web app uses the same template (`/assets`, `src/engine/map.json`)
- `scripts/fill_workbook.py`, `read_results.py`, `export_to_utility.py`: fill, read back, and fill the GSTN offline tools
- `references/law.json`: law / Council alerts and officer's view, exported from `src/engine/law.ts` by `npx tsx test/export-law.ts skill/gst-annual-recon-9-9c/references/law.json`

To install in Claude: zip the `gst-annual-recon-9-9c` folder (or use the packaged `.skill` file) and add it under Settings → Capabilities → Skills.
After changing `build_template.py`, rebuild the template and copy it and its map to `assets/` and `src/engine/map.json`.
