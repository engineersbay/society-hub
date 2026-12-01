import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type {
  FundReductionKind,
  FundSummaryDto,
  PaymentAccountDto,
  TeamMemberDto,
} from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import {
  CsvImportPreviewDialog,
  ShConfirmDialog,
  ShPage,
  ShPageHeader,
} from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode, useAppMode } from "../app-mode";
import { MoneyBar, MonthColumns } from "../components/FundBars";
import {
  REDUCTION_KINDS,
  currentFyStartYear,
  fyLabel,
  rupees,
} from "../lib/funds";

function parseFundCsv(text: string) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { rows: [], errors: [{ row: 1, message: "Empty file" }] };
  const headers = lines[0]!.split(",").map((h) => h.trim().toLowerCase());
  const idx = (name: string) => headers.indexOf(name);
  const rows = [];
  const errors: Array<{ row: number; message: string }> = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i]!.split(",");
    const get = (name: string) => (cells[idx(name)] ?? "").trim();
    rows.push({
      fy: Number(get("fy")) || currentFyStartYear(),
      rowType: (get("rowtype") === "reduction" ? "reduction" : "collection") as
        | "collection"
        | "reduction",
      wing: get("wing"),
      flatNumber: get("flatnumber"),
      residentName: get("residentname"),
      phone: get("phone"),
      kind: get("kind"),
      title: get("title"),
      amountRupees: get("amountrupees"),
      date: get("date"),
      note: get("note"),
      payeeName: get("payeename"),
    });
  }
  return { rows, errors };
}

export function FundsPage() {
  const { client, user } = useAuth();
  const { mode } = useAppMode();
  const staffView = canUseAdminMode(user?.role) && mode === "admin";
  const [fy, setFy] = useState(currentFyStartYear());
  const [summary, setSummary] = useState<FundSummaryDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showStart, setShowStart] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [perFlat, setPerFlat] = useState("");
  const [target, setTarget] = useState("");
  const [notes, setNotes] = useState("");
  const [acceptGpay, setAcceptGpay] = useState(true);
  const [acceptCash, setAcceptCash] = useState(false);
  const [selectedCollectorIds, setSelectedCollectorIds] = useState<string[]>([]);
  const [collectorMenuOpen, setCollectorMenuOpen] = useState(false);

  const [showReduction, setShowReduction] = useState(false);
  const [kind, setKind] = useState<FundReductionKind>("security");
  const [otherTitle, setOtherTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [reductionNote, setReductionNote] = useState("");
  const [payeeUserId, setPayeeUserId] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [team, setTeam] = useState<TeamMemberDto[]>([]);

  const [showPayMethods, setShowPayMethods] = useState(false);
  const [account, setAccount] = useState<PaymentAccountDto | null>(null);

  const [opening, setOpening] = useState("");
  const [paidToYou, setPaidToYou] = useState<
    Awaited<ReturnType<typeof client.myFundReductions>>
  >([]);

  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<string | null>(null);
  const [importRows, setImportRows] = useState<
    Array<Record<string, unknown>>
  >([]);
  const [importErrors, setImportErrors] = useState<
    Array<{ row: number; message: string }>
  >([]);

  function load() {
    setError(null);
    client
      .getFundSummary(fy)
      .then(setSummary)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.body.message : "Failed to load funds"),
      );
    client
      .myFundReductions(fy)
      .then(setPaidToYou)
      .catch(() => setPaidToYou([]));
  }

  useEffect(() => {
    load();
  }, [fy, client]);

  useEffect(() => {
    if (!staffView) return;
    client.listTeam().then(setTeam).catch(() => setTeam([]));
  }, [staffView, client]);

  const maxInflow = useMemo(() => {
    if (!summary) return 1;
    return Math.max(1, ...summary.inflows.map((i) => Math.max(i.amountPaise, i.targetPaise ?? 0)));
  }, [summary]);

  const maxOut = useMemo(() => {
    if (!summary) return 1;
    return Math.max(1, ...summary.reductionsByKind.map((r) => r.amountPaise));
  }, [summary]);

  function teamMemberLabel(m: TeamMemberDto) {
    return m.name?.trim() || m.email?.trim() || m.phone?.trim() || "Team member";
  }

  function resetCollectionForm() {
    setShowStart(false);
    setEditingId(null);
    setTitle("");
    setPerFlat("");
    setTarget("");
    setNotes("");
    setAcceptGpay(true);
    setAcceptCash(false);
    setSelectedCollectorIds([]);
    setCollectorMenuOpen(false);
  }

  function matchCollectorIds(names: string[]) {
    const ids: string[] = [];
    for (const name of names) {
      const match = team.find(
        (m) => teamMemberLabel(m).toLowerCase() === name.trim().toLowerCase(),
      );
      if (match) ids.push(match.userId);
    }
    return ids;
  }

  async function openEditCollection(id: string) {
    setBusy(true);
    setError(null);
    try {
      const detail = await client.getFundCollection(id);
      setEditingId(id);
      setTitle(detail.title);
      setPerFlat(
        detail.perFlatPaise != null ? String(detail.perFlatPaise / 100) : "",
      );
      setTarget(
        detail.targetPaise != null ? String(detail.targetPaise / 100) : "",
      );
      setNotes(detail.notes ?? "");
      setAcceptGpay(detail.acceptGpay);
      setAcceptCash(detail.acceptCash);
      setSelectedCollectorIds(matchCollectorIds(detail.collectors.map((c) => c.name)));
      setCollectorMenuOpen(false);
      setShowStart(true);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.body.message : "Could not load collection",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteEmptyCollection() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    setError(null);
    try {
      await client.deleteFundCollection(deleting.id);
      setMessage(`Deleted “${deleting.title}”.`);
      setDeleting(null);
      load();
    } catch (err) {
      setDeleteError(
        err instanceof ApiClientError ? err.body.message : "Could not delete collection",
      );
    } finally {
      setBusy(false);
    }
  }

  async function startCollection(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const collectorNames = team
        .filter((m) => selectedCollectorIds.includes(m.userId))
        .map(teamMemberLabel);
      if (acceptCash && collectorNames.length === 0) {
        setError("Pick at least one cash collector from the team.");
        setBusy(false);
        return;
      }
      const body = {
        title: title.trim(),
        notes: notes.trim() || null,
        perFlatPaise: perFlat ? Math.round(Number(perFlat) * 100) : null,
        targetPaise: target ? Math.round(Number(target) * 100) : null,
        acceptGpay,
        acceptCash,
        collectors: acceptCash ? collectorNames : [],
      };
      if (editingId) {
        const updated = await client.updateFundCollection(editingId, body);
        resetCollectionForm();
        setMessage(`Updated “${updated.title}”.`);
      } else {
        const created = await client.createFundCollection({ fy, ...body });
        resetCollectionForm();
        setMessage(`Started “${created.title}”.`);
      }
      load();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.body.message
          : editingId
            ? "Could not update collection"
            : "Could not start collection",
      );
    } finally {
      setBusy(false);
    }
  }

  async function addReduction(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await client.createFundReduction({
        fy,
        kind,
        title: kind === "other" ? otherTitle.trim() : null,
        amountPaise: Math.round(Number(amount) * 100),
        spentOn,
        note: reductionNote.trim() || null,
        payeeUserId: payeeUserId || null,
        payeeName: payeeName.trim() || null,
      });
      setShowReduction(false);
      setOtherTitle("");
      setAmount("");
      setReductionNote("");
      setPayeeUserId("");
      setPayeeName("");
      setMessage("Reduction recorded.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not record reduction");
    } finally {
      setBusy(false);
    }
  }

  async function saveOpening(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await client.setFundOpeningBalance(fy, Math.round(Number(opening) * 100));
      setMessage("Opening balance saved.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save opening balance");
    } finally {
      setBusy(false);
    }
  }

  async function loadAccount() {
    const a = await client.getPaymentAccount();
    setAccount(a);
    setShowPayMethods(true);
  }

  async function saveAccount(e: FormEvent) {
    e.preventDefault();
    if (!account) return;
    setBusy(true);
    try {
      const next = await client.updatePaymentAccount({
        upiId: account.upiId,
        accountName: account.accountName,
        accountNumber: account.accountNumber,
        ifsc: account.ifsc,
        acceptOfflineUpi: account.acceptOfflineUpi,
        acceptBankTransfer: account.acceptBankTransfer,
        acceptOfficePayment: account.acceptOfficePayment,
        acceptOnline: account.acceptOnline,
      });
      setAccount(next);
      setMessage("Payment methods saved.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function downloadSheet() {
    try {
      const csv = await client.downloadFundImportTemplate(fy);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `funds-fy-${fy}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Download failed");
    }
  }

  function onImportFile(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const parsed = parseFundCsv(text);
      setImportFile(file.name);
      setImportRows(parsed.rows as Array<Record<string, unknown>>);
      setImportErrors(parsed.errors);
      setImportOpen(true);
    };
    reader.readAsText(file);
  }

  async function confirmImport() {
    setBusy(true);
    setError(null);
    try {
      const result = await client.importFundRows(
        importRows as Parameters<typeof client.importFundRows>[0],
      );
      setImportOpen(false);
      setMessage(
        `Import done: ${result.created} created, ${result.updated} updated, ${result.skipped} skipped.`,
      );
      if (result.errors.length) {
        setError(result.errors.map((e) => `Row ${e.row}: ${e.message}`).join(" · "));
      }
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShPage wide>
      <ShPageHeader
        title="Funds"
        description={`${fyLabel(fy)} · Society collections, reductions, and balance.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm text-black/55">
              Year{" "}
              <select
                className="input ml-1 inline-block w-auto py-1"
                data-testid="funds-fy"
                value={fy}
                onChange={(e) => setFy(Number(e.target.value))}
              >
                {[fy - 1, fy, fy + 1].map((y) => (
                  <option key={y} value={y}>
                    {fyLabel(y)}
                  </option>
                ))}
              </select>
            </label>
            <Link className="btn btn-ghost btn-sm" to={`/funds/report?fy=${fy}`}>
              Financial year report
            </Link>
            {staffView && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                data-testid="funds-start-collection"
                onClick={() => setShowStart(true)}
              >
                Start collection
              </button>
            )}
          </div>
        }
      />

      {message && <p className="mb-3 text-sm text-[var(--leaf)]">{message}</p>}
      {error && <p className="mb-3 text-sm text-[var(--danger)]">{error}</p>}
      {!summary && !error && <p className="text-sm text-black/50">Loading…</p>}

      {summary && (
        <>
          <section
            className="mb-6 rounded-xl border border-[var(--sand)]/80 bg-white p-4"
            data-testid="funds-snapshot"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-black/40">
              Closing balance
            </p>
            <p
              className={`font-display text-4xl leading-none ${
                summary.closingBalancePaise < 0
                  ? "text-[var(--danger)]"
                  : "text-[var(--leaf-dark)]"
              }`}
              data-testid="funds-closing"
            >
              {rupees(summary.closingBalancePaise)}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-xs text-black/45">Received</p>
                <p className="font-display text-xl text-[var(--success)]">
                  {rupees(summary.collectedPaise)}
                </p>
              </div>
              <div>
                <p className="text-xs text-black/45">Reductions</p>
                <p className="font-display text-xl">{rupees(summary.reductionsPaise)}</p>
              </div>
              <div>
                <p className="text-xs text-black/45">Awaiting approval</p>
                <p className="font-display text-xl text-[var(--saffron)]">
                  {rupees(summary.awaitingPaise)}
                </p>
              </div>
            </div>
            <div className="mt-4 space-y-2">
              <MoneyBar
                label="Money in"
                valuePaise={summary.collectedPaise}
                maxPaise={Math.max(summary.collectedPaise, summary.reductionsPaise, 1)}
              />
              <MoneyBar
                label="Money out"
                valuePaise={summary.reductionsPaise}
                maxPaise={Math.max(summary.collectedPaise, summary.reductionsPaise, 1)}
                tone="out"
              />
            </div>
            {!staffView && summary.yourDuesPaise > 0 && (
              <p className="mt-3 text-sm" data-testid="funds-your-dues">
                Your dues:{" "}
                <span className="font-semibold text-[var(--danger)]">
                  {rupees(summary.yourDuesPaise)}
                </span>
              </p>
            )}
          </section>

          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--sand)]/80 bg-white p-4">
              <h2 className="mb-3 font-display text-lg">Where it came from</h2>
              <div className="space-y-3">
                {summary.inflows.map((slice) => (
                  <MoneyBar
                    key={slice.key}
                    label={slice.label}
                    valuePaise={slice.amountPaise}
                    maxPaise={Math.max(maxInflow, slice.targetPaise ?? 0)}
                  />
                ))}
              </div>
            </section>
            <section className="rounded-xl border border-[var(--sand)]/80 bg-white p-4">
              <h2 className="mb-3 font-display text-lg">Where it went</h2>
              {summary.reductionsByKind.length === 0 ? (
                <p className="empty-state text-sm">
                  No reductions yet.
                  {staffView ? " Add the first one when the society pays someone." : ""}
                </p>
              ) : (
                <div className="space-y-3">
                  {summary.reductionsByKind.map((slice) => (
                    <MoneyBar
                      key={`${slice.kind}-${slice.label}`}
                      label={slice.label}
                      valuePaise={slice.amountPaise}
                      maxPaise={maxOut}
                      tone="out"
                    />
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="mb-6 rounded-xl border border-[var(--sand)]/80 bg-white p-4">
            <h2 className="mb-3 font-display text-lg">April – March</h2>
            <MonthColumns months={summary.months} />
            <p className="mt-2 text-xs text-black/40">Green = received · Maroon = reductions</p>
          </section>

          <section className="mb-6">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg">Collections</h2>
            </div>
            {summary.collections.length === 0 ? (
              <div className="empty-state" data-testid="funds-collections-empty">
                No collections yet.
                {staffView ? " Start one for this year’s fund, sports, or festival." : ""}
              </div>
            ) : (
              <ul className="space-y-2" data-testid="funds-collections">
                {summary.collections.map((c) => (
                  <li
                    key={c.id}
                    className="rounded-xl border border-[var(--sand)]/80 bg-white px-4 py-3 transition hover:border-[var(--saffron)]/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link to={`/funds/${c.id}`} className="min-w-0 flex-1">
                        <p className="font-semibold">{c.title}</p>
                        <p className="text-xs text-black/45">
                          {c.status === "open" ? "Open" : "Closed"} · Issued{" "}
                          {rupees(c.issuedPaise)}
                        </p>
                      </Link>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-right text-sm">
                          <p className="text-[var(--success)]">
                            {rupees(c.collectedPaise)}
                          </p>
                          {c.donationsPaise > 0 && (
                            <p className="text-black/55">
                              +{rupees(c.donationsPaise)} donations
                            </p>
                          )}
                          {c.awaitingPaise > 0 && (
                            <p className="text-[var(--saffron)]">
                              {rupees(c.awaitingPaise)} awaiting
                            </p>
                          )}
                        </div>
                        {staffView && !c.hasEntries && (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              data-testid="funds-edit-collection"
                              disabled={busy}
                              onClick={() => void openEditCollection(c.id)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm text-[var(--danger)]"
                              data-testid="funds-delete-collection"
                              disabled={busy}
                              onClick={() => {
                                setDeleteError(null);
                                setDeleting({ id: c.id, title: c.title });
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {paidToYou.length > 0 && (
            <section className="mb-6" data-testid="funds-paid-to-you">
              <h2 className="mb-2 font-display text-lg">Paid to you</h2>
              <ul className="space-y-2">
                {paidToYou.map((r) => (
                  <li
                    key={r.id}
                    className="flex justify-between gap-2 rounded-lg border border-[var(--sand)]/70 bg-white px-3 py-2 text-sm"
                  >
                    <span>
                      {r.title}
                      <span className="ml-2 text-black/45">{r.spentOn}</span>
                    </span>
                    <span className="font-medium">{rupees(r.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {staffView && (
            <section className="mb-6 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="funds-add-reduction"
                onClick={() => setShowReduction(true)}
              >
                Add reduction
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="funds-download-sheet"
                onClick={() => void downloadSheet()}
              >
                Download sheet
              </button>
              <label className="btn btn-ghost btn-sm cursor-pointer">
                Upload sheet
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  data-testid="funds-upload-sheet"
                  onChange={(e) => onImportFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="funds-payment-methods"
                onClick={() => void loadAccount()}
              >
                Payment methods
              </button>
            </section>
          )}

          {staffView && (
            <form
              onSubmit={saveOpening}
              className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border border-[var(--sand)]/70 bg-white p-4"
            >
              <div>
                <label className="label" htmlFor="opening">
                  Opening balance (₹)
                </label>
                <input
                  id="opening"
                  className="input"
                  value={opening}
                  onChange={(e) => setOpening(e.target.value)}
                  placeholder={String((summary.openingBalancePaise / 100).toFixed(2))}
                />
              </div>
              <button type="submit" className="btn btn-ghost btn-sm" disabled={busy}>
                Save opening
              </button>
            </form>
          )}
        </>
      )}

      {showStart && staffView && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center">
          <form
            onSubmit={startCollection}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg"
            data-testid="funds-start-form"
          >
            <h3 className="font-display text-xl">
              {editingId ? "Edit collection" : "Start collection"}
            </h3>
            <p className="mt-1 text-sm text-black/50">
              {editingId
                ? "Only empty collections can be edited — no bills or donations yet."
                : "Name this drive — annual fund, sports, festival, or anything else."}
            </p>
            <label className="label mt-3" htmlFor="col-title">
              Title
            </label>
            <input
              id="col-title"
              className="input"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              data-testid="funds-start-title"
            />
            <label className="label mt-3" htmlFor="col-per">
              Per flat (₹, optional)
            </label>
            <input
              id="col-per"
              className="input"
              value={perFlat}
              onChange={(e) => setPerFlat(e.target.value)}
            />
            <label className="label mt-3" htmlFor="col-target">
              Target (₹, optional)
            </label>
            <input
              id="col-target"
              className="input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            <label className="label mt-3" htmlFor="col-notes">
              Notes
            </label>
            <textarea
              id="col-notes"
              className="input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <fieldset className="mt-4 space-y-2">
              <legend className="text-sm font-medium text-black/70">How families can pay</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={acceptGpay}
                  onChange={(e) => setAcceptGpay(e.target.checked)}
                  data-testid="funds-accept-gpay"
                />
                Google Pay (society UPI + screenshot)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={acceptCash}
                  onChange={(e) => {
                    setAcceptCash(e.target.checked);
                    if (!e.target.checked) {
                      setSelectedCollectorIds([]);
                      setCollectorMenuOpen(false);
                    }
                  }}
                  data-testid="funds-accept-cash"
                />
                Cash
              </label>
            </fieldset>
            {acceptCash && (
              <div className="relative mt-3" data-testid="funds-collectors">
                <p className="mb-1 text-xs text-black/50">
                  Who receives cash — pick from Admin Team.
                </p>
                <button
                  type="button"
                  className="input flex w-full items-center justify-between text-left"
                  data-testid="funds-collector-dropdown"
                  onClick={() => setCollectorMenuOpen((o) => !o)}
                >
                  <span className={selectedCollectorIds.length ? "" : "text-black/40"}>
                    {selectedCollectorIds.length
                      ? team
                          .filter((m) => selectedCollectorIds.includes(m.userId))
                          .map(teamMemberLabel)
                          .join(", ")
                      : "Select team members…"}
                  </span>
                  <span className="ml-2 text-black/40" aria-hidden>
                    {collectorMenuOpen ? "▴" : "▾"}
                  </span>
                </button>
                {collectorMenuOpen && (
                  <div
                    className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[var(--sand)] bg-white p-2 shadow-lg"
                    data-testid="funds-collector-menu"
                  >
                    {team.length === 0 ? (
                      <p className="px-2 py-1 text-sm text-black/50">
                        No team members yet. Add people under Team first.
                      </p>
                    ) : (
                      team.map((m) => {
                        const checked = selectedCollectorIds.includes(m.userId);
                        return (
                          <label
                            key={m.userId}
                            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-[var(--sand)]/40"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              data-testid="funds-collector-check"
                              onChange={() => {
                                setSelectedCollectorIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== m.userId)
                                    : [...prev, m.userId],
                                );
                              }}
                            />
                            <span>
                              {teamMemberLabel(m)}
                              <span className="ml-1 text-xs text-black/40">
                                ({m.role})
                              </span>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => resetCollectionForm()}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {editingId ? "Save" : "Start"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showReduction && staffView && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center">
          <form
            onSubmit={addReduction}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg"
            data-testid="funds-reduction-form"
          >
            <h3 className="font-display text-xl">Add reduction</h3>
            <label className="label mt-3" htmlFor="red-kind">
              Kind
            </label>
            <select
              id="red-kind"
              className="input"
              value={kind}
              data-testid="funds-reduction-kind"
              onChange={(e) => setKind(e.target.value as FundReductionKind)}
            >
              {REDUCTION_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
            {kind === "other" && (
              <>
                <label className="label mt-3" htmlFor="red-title">
                  What was this for?
                </label>
                <input
                  id="red-title"
                  className="input"
                  required
                  value={otherTitle}
                  onChange={(e) => setOtherTitle(e.target.value)}
                  data-testid="funds-reduction-other-title"
                  placeholder="Tube light, tea for the meeting…"
                />
              </>
            )}
            <label className="label mt-3" htmlFor="red-amt">
              Amount (₹)
            </label>
            <input
              id="red-amt"
              className="input"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <label className="label mt-3" htmlFor="red-date">
              Date
            </label>
            <input
              id="red-date"
              type="date"
              className="input"
              required
              value={spentOn}
              onChange={(e) => setSpentOn(e.target.value)}
            />
            {(kind === "security" ||
              kind === "team_payment" ||
              kind === "pujari_salary") && (
              <>
                <label className="label mt-3" htmlFor="red-payee">
                  Payee (team member)
                </label>
                <select
                  id="red-payee"
                  className="input"
                  value={payeeUserId}
                  onChange={(e) => setPayeeUserId(e.target.value)}
                >
                  <option value="">— Optional —</option>
                  {team.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name ?? m.email ?? m.phone ?? m.userId}
                    </option>
                  ))}
                </select>
                <label className="label mt-3" htmlFor="red-payee-name">
                  Or type a name
                </label>
                <input
                  id="red-payee-name"
                  className="input"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                />
              </>
            )}
            <label className="label mt-3" htmlFor="red-note">
              Note
            </label>
            <input
              id="red-note"
              className="input"
              value={reductionNote}
              onChange={(e) => setReductionNote(e.target.value)}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowReduction(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Record
              </button>
            </div>
          </form>
        </div>
      )}

      {showPayMethods && account && staffView && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center">
          <form
            onSubmit={saveAccount}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-5 shadow-lg"
            data-testid="funds-payment-methods-form"
          >
            <h3 className="font-display text-xl">Payment methods</h3>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={account.acceptOfflineUpi}
                onChange={(e) =>
                  setAccount({ ...account, acceptOfflineUpi: e.target.checked })
                }
              />
              Offline UPI / QR
            </label>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={account.acceptBankTransfer}
                onChange={(e) =>
                  setAccount({ ...account, acceptBankTransfer: e.target.checked })
                }
              />
              Bank transfer
            </label>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={account.acceptOfficePayment}
                onChange={(e) =>
                  setAccount({ ...account, acceptOfficePayment: e.target.checked })
                }
              />
              Office payment (cash / cheque / NEFT)
            </label>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={account.acceptOnline}
                onChange={(e) =>
                  setAccount({ ...account, acceptOnline: e.target.checked })
                }
              />
              Online (not available yet)
            </label>
            <p className="mt-1 text-xs text-black/45">
              Turning online on only saves the preference. Checkout is not live yet.
            </p>
            <label className="label mt-3">UPI ID</label>
            <input
              className="input"
              value={account.upiId ?? ""}
              onChange={(e) => setAccount({ ...account, upiId: e.target.value })}
            />
            <label className="label mt-3">Account name</label>
            <input
              className="input"
              value={account.accountName ?? ""}
              onChange={(e) => setAccount({ ...account, accountName: e.target.value })}
            />
            <label className="label mt-3">Account number</label>
            <input
              className="input"
              value={account.accountNumber ?? ""}
              onChange={(e) =>
                setAccount({ ...account, accountNumber: e.target.value })
              }
            />
            <label className="label mt-3">IFSC</label>
            <input
              className="input"
              value={account.ifsc ?? ""}
              onChange={(e) => setAccount({ ...account, ifsc: e.target.value })}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowPayMethods(false)}
              >
                Close
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      <CsvImportPreviewDialog
        open={importOpen}
        title="Import fund sheet"
        fileName={importFile}
        columns={[
          {
            key: "flat",
            header: "Flat",
            render: (r) => `${r.wing ?? ""} ${r.flatNumber ?? ""}`.trim() || "—",
          },
          {
            key: "resident",
            header: "Resident",
            render: (r) => String(r.residentName || "—"),
          },
          {
            key: "title",
            header: "Title",
            render: (r) => String(r.title || r.kind || "—"),
          },
          {
            key: "amount",
            header: "Amount",
            render: (r) => String(r.amountRupees || "—"),
          },
        ]}
        rows={importRows}
        parseErrors={importErrors}
        busy={busy}
        error={error}
        confirmLabel="Import"
        onCancel={() => setImportOpen(false)}
        onConfirm={() => void confirmImport()}
        testId="funds-csv-preview"
      />

      <ShConfirmDialog
        open={Boolean(deleting)}
        title="Delete collection?"
        message={
          deleting
            ? `Delete “${deleting.title}”? This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        danger
        busy={busy}
        error={deleteError}
        onConfirm={() => void confirmDeleteEmptyCollection()}
        onCancel={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
        testId="funds-delete-confirm"
      />

    </ShPage>
  );
}
