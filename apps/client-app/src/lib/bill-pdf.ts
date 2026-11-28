import type { BillDto } from "@society-hub/types";

function rupees(paise: number) {
  return `Rs ${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pdfEscape(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapLine(text: string, max = 72): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > max) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Minimal single-page PDF for a maintenance bill (no external PDF library). */
export function buildBillPdf(bill: BillDto, societyName: string): Blob {
  const contentLines: Array<{ text: string; size: number }> = [
    { text: societyName || "SocietyHub", size: 14 },
    { text: `Maintenance bill · ${bill.periodYm}`, size: 14 },
    { text: `Flat ${bill.flatNumber}`, size: 11 },
    { text: `Status: ${bill.status.toUpperCase()}`, size: 11 },
    { text: `Issued: ${new Date(bill.createdAt).toLocaleString("en-IN")}`, size: 11 },
    { text: " ", size: 11 },
    { text: "Charges", size: 11 },
  ];

  if (bill.lineItems?.length) {
    for (const item of bill.lineItems) {
      contentLines.push({
        text: `${item.label}  ${rupees(item.amountPaise)}`,
        size: 11,
      });
    }
  } else {
    contentLines.push({ text: `Total  ${rupees(bill.amountPaise)}`, size: 11 });
  }

  contentLines.push({ text: " ", size: 11 });
  contentLines.push({ text: `Amount due  ${rupees(bill.amountPaise)}`, size: 14 });
  if (bill.owner) {
    contentLines.push({
      text: `Owner: ${bill.owner.name?.trim() || "-"} · ${bill.owner.phone || "-"}`,
      size: 11,
    });
  }
  if (bill.notes?.trim()) {
    contentLines.push({ text: `Notes: ${bill.notes.trim()}`, size: 11 });
  }
  contentLines.push({ text: " ", size: 11 });
  contentLines.push({
    text: "Pay with the society UPI / QR in the Client App, then upload a screenshot.",
    size: 11,
  });

  let y = 780;
  const ops: string[] = [];
  for (const row of contentLines) {
    for (const part of wrapLine(row.text, row.size >= 14 ? 48 : 70)) {
      ops.push(`BT /F1 ${row.size} Tf 50 ${y} Td (${pdfEscape(part)}) Tj ET`);
      y -= row.size >= 14 ? 22 : 16;
      if (y < 60) break;
    }
  }

  const stream = ops.join("\n");
  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj",
    `4 0 obj<< /Length ${stream.length} >>stream\n${stream}\nendstream endobj`,
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += `${obj}\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

  return new Blob([pdf], { type: "application/pdf" });
}

export function downloadBillPdf(bill: BillDto, societyName: string) {
  const blob = buildBillPdf(bill, societyName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bill-${bill.flatNumber}-${bill.periodYm}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
