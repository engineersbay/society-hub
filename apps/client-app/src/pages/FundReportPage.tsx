import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { FundReportDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { ShPage, ShPageHeader } from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode, useAppMode } from "../app-mode";
import { MoneyBar, MonthColumns } from "../components/FundBars";
import {
  chargeStatusLabel,
  currentFyStartYear,
  fyLabel,
  rupees,
} from "../lib/funds";

function buildReportPdf(report: FundReportDto, societyName: string): Blob {
  const lines: string[] = [
    societyName || "SocietyHub",
    `Financial year report · ${report.fyLabel}`,
    "",
    `Opening: ${rupees(report.openingBalancePaise)}`,
    `Received: ${rupees(report.collectedPaise)}`,
    `Reductions: ${rupees(report.reductionsPaise)}`,
    `Closing: ${rupees(report.closingBalancePaise)}`,
    "",
    "Where it came from",
    ...report.inflows.map((i) => `  ${i.label}: ${rupees(i.amountPaise)}`),
    "",
    "Where it went",
    ...report.reductionsByKind.map((r) => `  ${r.label}: ${rupees(r.amountPaise)}`),
    "",
    "Reductions",
    ...report.reductions.map(
      (r) =>
        `  ${r.spentOn} · ${r.title}${r.payeeName ? ` · ${r.payeeName}` : ""}: ${rupees(r.amountPaise)}`,
    ),
  ];
  const content = lines
    .map((t, i) => {
      const y = 800 - i * 14;
      const esc = t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      return `BT /F1 11 Tf 40 ${y} Td (${esc}) Tj ET`;
    })
    .join("\n");
  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj",
    `3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj`,
    `4 0 obj<< /Length ${content.length} >>stream\n${content}\nendstream endobj`,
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
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

export function FundReportPage() {
  const { client, user } = useAuth();
  const { mode } = useAppMode();
  const staffView = canUseAdminMode(user?.role) && mode === "admin";
  const [params] = useSearchParams();
  const fy = Number(params.get("fy")) || currentFyStartYear();
  const [report, setReport] = useState<FundReportDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    client
      .getFundReport(fy)
      .then(setReport)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.body.message : "Failed to load report"),
      );
  }, [fy, client]);

  const maxIn = useMemo(() => {
    if (!report) return 1;
    return Math.max(1, ...report.inflows.map((i) => i.amountPaise));
  }, [report]);
  const maxOut = useMemo(() => {
    if (!report) return 1;
    return Math.max(1, ...report.reductionsByKind.map((r) => r.amountPaise));
  }, [report]);

  function downloadPdf() {
    if (!report) return;
    const blob = buildReportPdf(report, "Society");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fund-report-${fy}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <ShPage wide className="print:bg-white">
      <div className="print:hidden">
        <ShPageHeader
          title={`Report · ${fyLabel(fy)}`}
          description="Society statement for the financial year."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link className="btn btn-ghost btn-sm" to="/funds">
                Back
              </Link>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="funds-print-report"
                onClick={() => window.print()}
              >
                Print report
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={downloadPdf}
              >
                Download PDF
              </button>
            </div>
          }
        />
      </div>

      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      {!report && !error && <p className="text-sm text-black/50">Loading…</p>}

      {report && (
        <article className="space-y-6" data-testid="funds-report">
          <header className="hidden print:block">
            <h1 className="font-display text-2xl">
              Society · {report.fyLabel}
            </h1>
          </header>

          <section className="rounded-xl border border-[var(--sand)]/80 bg-white p-4 print:border-0 print:p-0">
            <p className="text-xs uppercase tracking-wide text-black/40">Closing balance</p>
            <p className="font-display text-4xl">{rupees(report.closingBalancePaise)}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-4 text-sm">
              <div>
                Opening
                <br />
                <strong>{rupees(report.openingBalancePaise)}</strong>
              </div>
              <div>
                Received
                <br />
                <strong>{rupees(report.collectedPaise)}</strong>
              </div>
              <div>
                Awaiting
                <br />
                <strong className="text-[var(--saffron)]">
                  {rupees(report.awaitingPaise)}
                </strong>
              </div>
              <div>
                Reductions
                <br />
                <strong>{rupees(report.reductionsPaise)}</strong>
              </div>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--sand)]/80 bg-white p-4 print:border-0">
              <h2 className="mb-3 font-display text-lg">Where it came from</h2>
              <div className="space-y-2">
                {report.inflows.map((s) => (
                  <MoneyBar
                    key={s.key}
                    label={s.label}
                    valuePaise={s.amountPaise}
                    maxPaise={maxIn}
                  />
                ))}
              </div>
            </section>
            <section className="rounded-xl border border-[var(--sand)]/80 bg-white p-4 print:border-0">
              <h2 className="mb-3 font-display text-lg">Where it went</h2>
              <div className="space-y-2">
                {report.reductionsByKind.map((s) => (
                  <MoneyBar
                    key={`${s.kind}-${s.label}`}
                    label={s.label}
                    valuePaise={s.amountPaise}
                    maxPaise={maxOut}
                    tone="out"
                  />
                ))}
              </div>
            </section>
          </div>

          <section className="rounded-xl border border-[var(--sand)]/80 bg-white p-4 print:border-0">
            <h2 className="mb-3 font-display text-lg">April – March</h2>
            <MonthColumns months={report.months} />
          </section>

          <section>
            <h2 className="mb-2 font-display text-lg">Reduction lines</h2>
            {report.reductions.length === 0 ? (
              <p className="text-sm text-black/45">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {report.reductions.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2 border-b border-[var(--sand)]/40 py-1.5">
                    <span>
                      {r.spentOn} · {r.title}
                      {r.payeeName ? ` · ${r.payeeName}` : ""}
                    </span>
                    <span className="tabular-nums">{rupees(r.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!staffView && report.yourCharges.length > 0 && (
            <section data-testid="funds-report-your-charges">
              <h2 className="mb-2 font-display text-lg">Your charges</h2>
              <ul className="space-y-1 text-sm">
                {report.yourCharges.map((c) => (
                  <li key={c.billId} className="flex justify-between gap-2">
                    <span>
                      {c.collectionTitle ?? "Maintenance"} · {c.periodYm} ·{" "}
                      {chargeStatusLabel(c.status)}
                    </span>
                    <span>{rupees(c.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {staffView && report.flatAppendix && (
            <section data-testid="funds-report-appendix">
              <h2 className="mb-2 font-display text-lg">Flat appendix</h2>
              <ul className="max-h-96 space-y-1 overflow-y-auto text-sm print:max-h-none">
                {report.flatAppendix.map((c) => (
                  <li key={c.billId} className="flex justify-between gap-2">
                    <span>
                      {c.flatNumber}
                      {c.residentName ? ` · ${c.residentName}` : ""} ·{" "}
                      {c.collectionTitle ?? "Maintenance"} · {chargeStatusLabel(c.status)}
                    </span>
                    <span>{rupees(c.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      )}
    </ShPage>
  );
}
