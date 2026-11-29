import { readFileSync, writeFileSync } from "fs";
import { execSync } from "child_process";

const xlsxPath = process.argv[2];
const outCsv = process.argv[3] || "/tmp/khc-vehicle-july26.csv";
if (!xlsxPath) {
  console.error("Usage: bun scripts/xlsx-to-csv.mjs <file.xlsx> [out.csv]");
  process.exit(1);
}

const dir = "/tmp/khc-xlsx";
execSync(`rm -rf ${JSON.stringify(dir)} && mkdir -p ${JSON.stringify(dir)}`, {
  shell: "/bin/bash",
});
execSync(`unzip -q -o ${JSON.stringify(xlsxPath)} -d ${JSON.stringify(dir)}`, {
  shell: "/bin/bash",
});

const ssXml = readFileSync(`${dir}/xl/sharedStrings.xml`, "utf8");
const ss = [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => {
  const texts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) =>
    t[1]
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'"),
  );
  return texts.join("");
});

function formatValue(raw, isShared) {
  if (isShared) return ss[Number(raw)] ?? "";
  if (raw === "" || raw == null) return "";
  const n = Number(raw);
  if (!Number.isFinite(n)) return String(raw);
  // Phones / flats / counts come through as Excel numbers (often scientific).
  if (Math.abs(n) >= 1e9) return String(Math.round(n));
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return String(n);
}

const sheet = readFileSync(`${dir}/xl/worksheets/sheet1.xml`, "utf8");
function colRow(ref) {
  const m = ref.match(/^([A-Z]+)(\d+)$/);
  const col =
    m[1].split("").reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return { c: col, r: Number(m[2]) - 1 };
}

const cells = [
  ...sheet.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(?:<v>([\s\S]*?)<\/v>)?/g),
];
let maxR = 0;
let maxC = 0;
const grid = {};
for (const m of cells) {
  const { c, r } = colRow(m[1]);
  maxR = Math.max(maxR, r);
  maxC = Math.max(maxC, c);
  const attrs = m[2] || "";
  const v = m[3] ?? "";
  const isS = /t="s"/.test(attrs);
  grid[`${r},${c}`] = formatValue(v, isS);
}

function esc(s) {
  s = String(s ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const lines = [];
for (let r = 0; r <= maxR; r++) {
  const row = [];
  for (let c = 0; c <= maxC; c++) row.push(esc(grid[`${r},${c}`] ?? ""));
  lines.push(row.join(","));
}
writeFileSync(outCsv, lines.join("\n"));
console.log(
  JSON.stringify(
    { rows: maxR + 1, cols: maxC + 1, outCsv, headers: lines[0] },
    null,
    2,
  ),
);
console.log("sample1:", lines[1]?.slice(0, 450));
console.log("sample2:", lines[2]?.slice(0, 450));
