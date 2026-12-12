// Writes the law alerts and officer's-view content to JSON for the Excel skill.
import { writeFileSync } from "fs";
import { LAW, SCRUTINY } from "../src/engine/law";
writeFileSync(process.argv[2] || "law.json", JSON.stringify({ source: "gst-web/src/engine/law.ts", law: LAW, scrutiny: SCRUTINY }, null, 1));
console.log("law", LAW.length, "scrutiny", SCRUTINY.length);
