// Review memo (.docx) from the engine result.
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { Result } from "./engine";
import { ClientData } from "./types";
import { activeAlerts, exposures, SCRUTINY } from "./law";

const inr = (v: number | null | undefined) => (v === null || v === undefined ? "" : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(v)));
const FONT = "Arial";
const P = (text: string, opts: { bold?: boolean; size?: number; italic?: boolean } = {}) => new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text, font: FONT, size: opts.size ?? 20, bold: opts.bold, italics: opts.italic })] });
const H = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 }, children: [new TextRun({ text, font: FONT, size: 24, bold: true, color: "1F3864" })] });
const border = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
function table(head: string[], rows: (string | number)[][], widths: number[]) {
  const cell = (t: string | number, bold = false, right = false, shade = false) => new TableCell({
    width: { size: widths[0], type: WidthType.DXA }, shading: shade ? { fill: "D9E1F2" } : undefined,
    borders: { top: border, bottom: border, left: border, right: border },
    children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: String(t), font: FONT, size: 18, bold })] })],
  });
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: [new TableRow({ tableHeader: true, children: head.map((h) => cell(h, true, false, true)) }),
      ...rows.map((r) => new TableRow({ children: r.map((v, j) => cell(typeof v === "number" ? inr(v) : v, false, typeof v === "number" && j > 0)) }))],
  });
}

export async function buildMemo(res: Result, d: ClientData, extra: { preparedBy?: string; openQuestions?: string; observations?: Record<number, string> }): Promise<Blob> {
  const cv = d.cover;
  const g = res.idx.g9, c = res.idx.g9c;
  const tax = (k: string) => (g[k] ? ["cgst", "sgst", "igst", "cess"].reduce((a, h) => a + (Number(g[k].v[h as "cgst"]) || 0), 0) : 0);
  const review = res.checks.filter((x) => x.status === "REVIEW");
  const drcY = res.drc.filter((x) => x.include === "Y");
  const children = [
    new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: "GST Annual Return Review", font: FONT, size: 36, bold: true, color: "1F3864" })] }),
    P(`${cv.client_name || ""} | GSTIN ${cv.gstin || ""} | FY ${cv.fy || ""}`, { bold: true, size: 22 }),
    P(`Prepared by ${extra.preparedBy || cv.prepared_by || ""} on ${new Date().toISOString().slice(0, 10)}. Figures in Rupees.`, { italic: true, size: 18 }),
    H("1. Applicability and due date"),
    P(`GSTR-9: ${res.meta.gstr9}. GSTR-9C: ${res.meta.gstr9c}. Due date: ${res.meta.dueDate}. Last date for next-year corrections (s.16(4), s.34, s.37): ${res.meta.cutoff}.`),
    P(res.meta.formatNote, { italic: true, size: 18 }),
    H("2. Key figures (GSTR-9)"),
    table(["Item", "Amount"], [
      ["Total turnover incl. advances (5N)", Number(g["5N"].v.taxable)],
      ["Taxable supplies and advances (4N) - taxable value", Number(g["4N"].v.taxable)],
      ["Output tax on 4N (all heads)", tax("4N")],
      ["ITC availed in 3B (6A, all heads)", tax("6A")],
      ["ITC reversed (7I)", tax("7I")],
      ["Net ITC (7J)", tax("7J")],
      ["ITC as per GSTR-2B (8A)", tax("8A")],
      ["8D: 2B less (6B + 8C)", tax("8D")],
    ], [6400, 2600]),
    H(`3. Exceptions found (${review.length} of ${res.checks.length} checks need review)`),
    review.length ? table(["#", "Check", "Difference", "Treatment"], review.map((x) => [String(x.no), x.check, x.diff, extra.observations?.[x.no] || x.action]), [500, 3700, 1500, 3300]) : P("All checks are within tolerance."),
    H("4. Additional liability (DRC-03)"),
    drcY.length ? table(["Item", "IGST", "CGST", "SGST", "Cess"], [...drcY.map((x) => [x.item, x.igst, x.cgst, x.sgst, x.cess]), ["Total", res.drcTotal.igst, res.drcTotal.cgst, res.drcTotal.sgst, res.drcTotal.cess], ["Indicative interest @18%", res.drcInterest.igst, res.drcInterest.cgst, res.drcInterest.sgst, res.drcInterest.cess]], [4200, 1200, 1200, 1200, 1200]) : P("No item has been selected for payment through DRC-03."),
    P("Interest is indicative; compute it month-wise from each GSTR-3B due date before payment. Additional liability may be paid through the electronic credit ledger or in cash.", { italic: true, size: 18 }),
    H("5. GSTR-9C reconciliation"),
    table(["Item", "Amount"], [
      ["Turnover as per audited financial statements (5A)", Number(c["5A"][0])],
      ["Un-reconciled gross turnover (5R, AT1)", Number(c["5R"][0])],
      ["Un-reconciled taxable turnover (7G, AT2)", Number(c["7G"][0])],
      ["Un-reconciled payment (9R, PT1) - all heads", [1, 2, 3, 4].reduce((a, j) => a + Number(c["9R"][j] || 0), 0)],
      ["Un-reconciled ITC (12F, ITC1)", Number(c["12F"][0])],
    ], [6400, 2600]),
    H("6. Possible assessment by the proper officer"),
    (() => { const ex = exposures(d, res).filter((e) => e.level !== "ok"); return ex.length ? table(["Table", "Item", "Amount", "Level", "Likely action"], ex.map((e) => [e.table, e.label, e.amount, e.level, SCRUTINY.find((s) => s.table === e.table || (e.table.startsWith("8") && s.table === "8"))?.notice || e.note]), [700, 3300, 1400, 900, 2700]) : P("No exposure above tolerance in the tables the tool checks."); })(),
    H("7. Law and Council changes applied for this FY"),
    table(["Change", "Tables", "Source"], activeAlerts(d, res).filter((a) => a.sev === "change" || a.sev === "deadline").map((a) => [a.title + (a.detail ? ` (${a.detail})` : ""), a.tables.filter((x) => x !== "cover").join(", ") || "Return", a.source + (a.verify ? " - confirm" : "")]), [4800, 1600, 2600]),
    H("8. Open points for the client"),
    ...(extra.openQuestions || "None recorded.").split(/\n+/).map((l) => P(l)),
    H("9. Filing steps"),
    ...["Pay the DRC-03 amount (if any) before filing the annual return.",
      "Open the pre-filled GSTR-9 offline tool in Microsoft Excel on Windows, enable macros, click Validate Sheet and then Generate JSON.",
      "Upload the JSON on the GST portal (Annual Return > GSTR-9 > Prepare offline), preview, and file with DSC/EVC.",
      "Then do the same for the GSTR-9C utility (self-certified) where AATO exceeds Rs. 5 crore.",
      "Late fee runs from the due date until both GSTR-9 and GSTR-9C are filed."].map((t, i) => P(`${i + 1}. ${t}`)),
  ];
  const doc = new Document({ styles: { default: { document: { run: { font: FONT, size: 20 } } } }, sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }] });
  return Packer.toBlob(doc);
}
