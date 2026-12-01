import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  FlatDto,
  FundCollectionDetailDto,
  FundDonorKind,
  PaymentAccountDto,
  TeamMemberDto,
} from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { ShConfirmDialog, ShPage, ShPageHeader } from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode, useAppMode } from "../app-mode";
import {
  chargeStatusClass,
  chargeStatusLabel,
  fyLabel,
  rupees,
} from "../lib/funds";

function teamMemberLabel(m: TeamMemberDto) {
  return m.name?.trim() || m.email?.trim() || m.phone?.trim() || "Team member";
}

export function FundCollectionPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { client, user } = useAuth();
  const { mode } = useAppMode();
  const staffView = canUseAdminMode(user?.role) && mode === "admin";
  const [detail, setDetail] = useState<FundCollectionDetailDto | null>(null);
  const [account, setAccount] = useState<PaymentAccountDto | null>(null);
  const [flats, setFlats] = useState<FlatDto[]>([]);
  const [team, setTeam] = useState<TeamMemberDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [payMode, setPayMode] = useState<"gpay" | "cash">("gpay");
  const [cashCollectorId, setCashCollectorId] = useState("");
  const [officeCollectorId, setOfficeCollectorId] = useState("");
  const [officeBillId, setOfficeBillId] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [showDonation, setShowDonation] = useState(false);
  const [donationAmount, setDonationAmount] = useState("");
  const [donationKind, setDonationKind] = useState<FundDonorKind>("external");
  const [donationFlatId, setDonationFlatId] = useState("");
  const [donationName, setDonationName] = useState("");
  const [donationLabel, setDonationLabel] = useState("Politician");
  const [donationLabelOther, setDonationLabelOther] = useState("");
  const [donationNote, setDonationNote] = useState("");

  const [showEdit, setShowEdit] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editPerFlat, setEditPerFlat] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editAcceptGpay, setEditAcceptGpay] = useState(true);
  const [editAcceptCash, setEditAcceptCash] = useState(false);
  const [editCollectorIds, setEditCollectorIds] = useState<string[]>([]);
  const [editCollectorMenuOpen, setEditCollectorMenuOpen] = useState(false);

  function load() {
    setError(null);
    client
      .getFundCollection(id)
      .then((d) => {
        setDetail(d);
        if (d.acceptGpay) setPayMode("gpay");
        else if (d.acceptCash) setPayMode("cash");
        if (d.collectors[0] && !cashCollectorId) {
          setCashCollectorId(d.collectors[0].id);
        }
      })
      .catch((err) =>
        setError(
          err instanceof ApiClientError ? err.body.message : "Collection not found",
        ),
      );
  }

  useEffect(() => {
    load();
    client.getPaymentAccount().then(setAccount).catch(() => setAccount(null));
  }, [id, client]);

  useEffect(() => {
    if (!staffView) return;
    client.listFlats().then(setFlats).catch(() => setFlats([]));
    client.listTeam().then(setTeam).catch(() => setTeam([]));
  }, [staffView, client]);

  const canEditEmpty =
    Boolean(detail) &&
    detail!.charges.length === 0 &&
    detail!.receipts.length === 0 &&
    detail!.reductions.length === 0;

  function openEdit() {
    if (!detail) return;
    setEditTitle(detail.title);
    setEditPerFlat(
      detail.perFlatPaise != null ? String(detail.perFlatPaise / 100) : "",
    );
    setEditTarget(
      detail.targetPaise != null ? String(detail.targetPaise / 100) : "",
    );
    setEditNotes(detail.notes ?? "");
    setEditAcceptGpay(detail.acceptGpay);
    setEditAcceptCash(detail.acceptCash);
    const ids: string[] = [];
    for (const col of detail.collectors) {
      const match = team.find(
        (m) =>
          teamMemberLabel(m).toLowerCase() === col.name.trim().toLowerCase(),
      );
      if (match) ids.push(match.userId);
    }
    setEditCollectorIds(ids);
    setEditCollectorMenuOpen(false);
    setShowEdit(true);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const collectorNames = team
        .filter((m) => editCollectorIds.includes(m.userId))
        .map(teamMemberLabel);
      if (editAcceptCash && collectorNames.length === 0) {
        setError("Pick at least one cash collector from the team.");
        setBusy(false);
        return;
      }
      const updated = await client.updateFundCollection(id, {
        title: editTitle.trim(),
        notes: editNotes.trim() || null,
        perFlatPaise: editPerFlat
          ? Math.round(Number(editPerFlat) * 100)
          : null,
        targetPaise: editTarget ? Math.round(Number(editTarget) * 100) : null,
        acceptGpay: editAcceptGpay,
        acceptCash: editAcceptCash,
        collectors: editAcceptCash ? collectorNames : [],
      });
      setDetail(updated);
      setShowEdit(false);
      setMessage(`Updated “${updated.title}”.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteEmpty() {
    if (!detail) return;
    setBusy(true);
    setDeleteError(null);
    setError(null);
    try {
      await client.deleteFundCollection(id);
      setConfirmDelete(false);
      void navigate("/funds");
    } catch (err) {
      setDeleteError(
        err instanceof ApiClientError ? err.body.message : "Delete failed",
      );
      setBusy(false);
    }
  }

  async function issue() {
    setBusy(true);
    try {
      const res = await client.issueFundCollection(id);
      setMessage(`Issued ${res.created} bill(s); skipped ${res.skipped}.`);
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Issue failed");
    } finally {
      setBusy(false);
    }
  }

  async function review(paymentId: string, action: "ack" | "reject") {
    setBusy(true);
    try {
      if (action === "ack") await client.acknowledgePayment(paymentId);
      else await client.rejectPayment(paymentId, rejectNote || null);
      setRejectId(null);
      setRejectNote("");
      setMessage(action === "ack" ? "Marked received." : "Rejected.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Review failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitProof(billId: string) {
    if (!proofFile) {
      setError("Upload a screenshot of your payment.");
      return;
    }
    setBusy(true);
    try {
      await client.submitOfflinePayment(billId, proofFile);
      setProofFile(null);
      setMessage("Submitted for approval.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Submit failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitCash() {
    if (!cashCollectorId) {
      setError("Choose who you paid cash to.");
      return;
    }
    setBusy(true);
    try {
      await client.submitFundCashClaim(id, { collectorId: cashCollectorId });
      setMessage("Cash payment submitted for approval.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Submit failed");
    } finally {
      setBusy(false);
    }
  }

  async function recordOffice(charge: FundCollectionDetailDto["charges"][0]) {
    if (detail?.acceptCash) {
      setOfficeBillId(charge.billId);
      setOfficeCollectorId(detail.collectors[0]?.id ?? "");
      return;
    }
    setBusy(true);
    try {
      await client.recordPayment({
        billId: charge.billId,
        flatId: charge.flatId,
        amountPaise: charge.amountPaise,
        method: "cash",
      });
      setMessage("Recorded as received.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Record failed");
    } finally {
      setBusy(false);
    }
  }

  async function confirmOfficeRecord() {
    const charge = detail?.charges.find((c) => c.billId === officeBillId);
    if (!charge) return;
    setBusy(true);
    try {
      await client.recordPayment({
        billId: charge.billId,
        flatId: charge.flatId,
        amountPaise: charge.amountPaise,
        method: "cash",
        collectorId: officeCollectorId || null,
      });
      setOfficeBillId(null);
      setOfficeCollectorId("");
      setMessage("Recorded as received.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Record failed");
    } finally {
      setBusy(false);
    }
  }

  async function addDonation(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const label =
        donationLabel === "Other" ? donationLabelOther.trim() : donationLabel;
      await client.addFundReceipt(id, {
        amountPaise: Math.round(Number(donationAmount) * 100),
        donorKind: donationKind,
        flatId: donationKind === "flat" ? donationFlatId || null : null,
        donorName: donationKind === "external" ? donationName.trim() : null,
        donorLabel: donationKind === "external" ? label || null : null,
        note: donationNote.trim() || null,
        receivedOn: new Date().toISOString().slice(0, 10),
      });
      setShowDonation(false);
      setDonationAmount("");
      setDonationName("");
      setDonationLabel("Politician");
      setDonationLabelOther("");
      setDonationNote("");
      setDonationFlatId("");
      setDonationKind("external");
      setMessage("Donation recorded.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Donation failed");
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    try {
      await client.closeFundCollection(id);
      setMessage("Collection closed.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Close failed");
    } finally {
      setBusy(false);
    }
  }

  const canOffline =
    account && (account.acceptOfflineUpi || account.acceptBankTransfer);
  const showGpay = Boolean(detail?.acceptGpay);
  const showCash = Boolean(detail?.acceptCash);

  function paymentHint(c: FundCollectionDetailDto["charges"][0]) {
    if (!c.paymentMethod) return null;
    if (c.paymentMethod === "cash") {
      return c.collectorName ? `Cash · ${c.collectorName}` : "Cash";
    }
    if (c.paymentMethod === "upi") return "Google Pay";
    return c.paymentMethod;
  }

  return (
    <ShPage wide>
      <ShPageHeader
        title={detail?.title ?? "Collection"}
        description={
          detail
            ? `${fyLabel(detail.fyStartYear)} · ${detail.status === "open" ? "Open" : "Closed"}`
            : "Loading…"
        }
        actions={
          <Link className="btn btn-ghost btn-sm" to="/funds">
            Back to Funds
          </Link>
        }
      />

      {message && <p className="mb-3 text-sm text-[var(--leaf)]">{message}</p>}
      {error && <p className="mb-3 text-sm text-[var(--danger)]">{error}</p>}

      {detail && (
        <>
          <section className="mb-5 grid gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-[var(--sand)]/80 bg-white p-3">
              <p className="text-xs text-black/45">Collected</p>
              <p className="font-display text-2xl text-[var(--success)]">
                {rupees(detail.collectedPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sand)]/80 bg-white p-3">
              <p className="text-xs text-black/45">Donations</p>
              <p className="font-display text-2xl">{rupees(detail.donationsPaise)}</p>
            </div>
            <div className="rounded-xl border border-[var(--sand)]/80 bg-white p-3">
              <p className="text-xs text-black/45">Awaiting</p>
              <p className="font-display text-2xl text-[var(--saffron)]">
                {rupees(detail.awaitingPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sand)]/80 bg-white p-3">
              <p className="text-xs text-black/45">Outstanding</p>
              <p className="font-display text-2xl">{rupees(detail.outstandingPaise)}</p>
            </div>
            <div className="rounded-xl border border-[var(--sand)]/80 bg-white p-3">
              <p className="text-xs text-black/45">Issued</p>
              <p className="font-display text-2xl">{rupees(detail.issuedPaise)}</p>
            </div>
          </section>

          <p className="mb-4 text-sm text-black/55">
            Accepted:{" "}
            {[
              detail.acceptGpay ? "Google Pay" : null,
              detail.acceptCash
                ? `Cash${
                    detail.collectors.length
                      ? ` (${detail.collectors.map((c) => c.name).join(", ")})`
                      : ""
                  }`
                : null,
            ]
              .filter(Boolean)
              .join(" · ") || "None"}
          </p>

          {staffView && detail.status === "open" && (
            <div className="mb-4 flex flex-wrap gap-2">
              {detail.perFlatPaise ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid="funds-issue"
                  disabled={busy}
                  onClick={() => void issue()}
                >
                  Issue to flats
                </button>
              ) : null}
              {canEditEmpty && (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-testid="funds-edit-collection"
                    disabled={busy}
                    onClick={() => openEdit()}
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
                      setConfirmDelete(true);
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="funds-add-donation"
                onClick={() => setShowDonation(true)}
              >
                Add donation
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => void close()}
              >
                Close
              </button>
            </div>
          )}

          <section className="mb-6" data-testid="funds-collection-charges">
            <h2 className="mb-2 font-display text-lg">
              {staffView ? "Flats" : "Your charge"}
            </h2>
            {detail.charges.length === 0 ? (
              <p className="empty-state text-sm">
                {staffView
                  ? "No bills issued yet."
                  : "No charge for your flat on this collection."}
              </p>
            ) : (
              <ul className="space-y-3">
                {detail.charges.map((c) => (
                  <li
                    key={c.billId}
                    className="rounded-xl border border-[var(--sand)]/80 bg-white p-4"
                    data-testid="funds-charge-row"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        {staffView && (
                          <p className="font-semibold">
                            Flat {c.flatNumber}
                            {c.residentName ? ` · ${c.residentName}` : ""}
                          </p>
                        )}
                        <p className="text-sm text-black/55">{rupees(c.amountPaise)}</p>
                        <p className={`text-sm font-medium ${chargeStatusClass(c.status)}`}>
                          {chargeStatusLabel(c.status)}
                          {paymentHint(c) ? ` · ${paymentHint(c)}` : ""}
                        </p>
                        {c.reviewNote && (
                          <p className="mt-1 text-sm text-[var(--danger)]">{c.reviewNote}</p>
                        )}
                      </div>
                      {staffView && c.status === "awaiting" && c.pendingPaymentId && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            data-testid="funds-mark-received"
                            disabled={busy}
                            onClick={() => void review(c.pendingPaymentId!, "ack")}
                          >
                            Mark received
                          </button>
                          {rejectId === c.pendingPaymentId ? (
                            <div className="space-y-2">
                              <input
                                className="input"
                                placeholder="Reason (optional)"
                                value={rejectNote}
                                onChange={(e) => setRejectNote(e.target.value)}
                              />
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm text-[var(--danger)]"
                                data-testid="funds-reject"
                                disabled={busy}
                                onClick={() => void review(c.pendingPaymentId!, "reject")}
                              >
                                Confirm reject
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setRejectId(c.pendingPaymentId)}
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      )}
                      {staffView &&
                        (c.status === "unpaid" || c.status === "rejected") &&
                        account?.acceptOfficePayment && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => void recordOffice(c)}
                          >
                            Record received
                          </button>
                        )}
                    </div>
                    {!staffView &&
                      (c.status === "unpaid" || c.status === "rejected") &&
                      (showGpay || showCash) && (
                        <div className="mt-3 space-y-2 border-t border-[var(--sand)]/60 pt-3">
                          {(showGpay || showCash) && (
                            <div className="flex flex-wrap gap-3 text-sm">
                              {showGpay && (
                                <label className="flex items-center gap-2">
                                  <input
                                    type="radio"
                                    name={`pay-${c.billId}`}
                                    checked={payMode === "gpay"}
                                    onChange={() => setPayMode("gpay")}
                                  />
                                  Google Pay
                                </label>
                              )}
                              {showCash && (
                                <label className="flex items-center gap-2">
                                  <input
                                    type="radio"
                                    name={`pay-${c.billId}`}
                                    checked={payMode === "cash"}
                                    onChange={() => setPayMode("cash")}
                                  />
                                  Cash
                                </label>
                              )}
                            </div>
                          )}
                          {payMode === "gpay" && showGpay && canOffline && (
                            <>
                              {account?.acceptOfflineUpi && account.upiId && (
                                <p className="text-sm">UPI: {account.upiId}</p>
                              )}
                              {account?.acceptBankTransfer && account.accountNumber && (
                                <p className="text-sm">
                                  Bank: {account.accountName} · {account.accountNumber} ·{" "}
                                  {account.ifsc}
                                </p>
                              )}
                              <label className="label" htmlFor={`proof-${c.billId}`}>
                                Screenshot
                              </label>
                              <input
                                id={`proof-${c.billId}`}
                                type="file"
                                accept="image/*"
                                data-testid="funds-proof-file"
                                onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                              />
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                data-testid="funds-i-have-paid"
                                disabled={busy}
                                onClick={() => void submitProof(c.billId)}
                              >
                                I have paid
                              </button>
                            </>
                          )}
                          {payMode === "gpay" && showGpay && !canOffline && (
                            <p className="text-sm text-[var(--danger)]">
                              Society has not published a UPI ID yet.
                            </p>
                          )}
                          {payMode === "cash" && showCash && (
                            <>
                              <label className="label" htmlFor={`collector-${c.billId}`}>
                                Paid cash to
                              </label>
                              <select
                                id={`collector-${c.billId}`}
                                className="input"
                                value={cashCollectorId}
                                onChange={(e) => setCashCollectorId(e.target.value)}
                                data-testid="funds-cash-collector"
                              >
                                <option value="">Select…</option>
                                {detail.collectors.map((col) => (
                                  <option key={col.id} value={col.id}>
                                    {col.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                data-testid="funds-i-paid-cash"
                                disabled={busy}
                                onClick={() => void submitCash()}
                              >
                                I paid cash
                              </button>
                            </>
                          )}
                        </div>
                      )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {detail.receipts.length > 0 && (
            <section className="mb-6" data-testid="funds-donations">
              <h2 className="mb-2 font-display text-lg">Donations</h2>
              <ul className="space-y-1 text-sm">
                {detail.receipts.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2">
                    <span>
                      {r.donorKind === "flat"
                        ? `Flat ${r.flatNumber ?? "—"}${
                            r.donorName ? ` · ${r.donorName}` : ""
                          }`
                        : `${r.donorName ?? "Donor"}${
                            r.donorLabel ? ` · ${r.donorLabel}` : ""
                          }`}{" "}
                      · {r.receivedOn}
                    </span>
                    <span>{rupees(r.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {showEdit && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center">
          <form
            onSubmit={saveEdit}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg"
            data-testid="funds-edit-form"
          >
            <h3 className="font-display text-xl">Edit collection</h3>
            <p className="mt-1 text-sm text-black/50">
              Only empty collections can be edited — no bills or donations yet.
            </p>
            <label className="label mt-3" htmlFor="edit-title">
              Title
            </label>
            <input
              id="edit-title"
              className="input"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              data-testid="funds-edit-title"
            />
            <label className="label mt-3" htmlFor="edit-per">
              Per flat (₹, optional)
            </label>
            <input
              id="edit-per"
              className="input"
              value={editPerFlat}
              onChange={(e) => setEditPerFlat(e.target.value)}
            />
            <label className="label mt-3" htmlFor="edit-target">
              Target (₹, optional)
            </label>
            <input
              id="edit-target"
              className="input"
              value={editTarget}
              onChange={(e) => setEditTarget(e.target.value)}
            />
            <label className="label mt-3" htmlFor="edit-notes">
              Notes
            </label>
            <textarea
              id="edit-notes"
              className="input"
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
            />
            <fieldset className="mt-4 space-y-2">
              <legend className="text-sm font-medium text-black/70">
                How families can pay
              </legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editAcceptGpay}
                  onChange={(e) => setEditAcceptGpay(e.target.checked)}
                />
                Google Pay (society UPI + screenshot)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editAcceptCash}
                  onChange={(e) => {
                    setEditAcceptCash(e.target.checked);
                    if (!e.target.checked) {
                      setEditCollectorIds([]);
                      setEditCollectorMenuOpen(false);
                    }
                  }}
                />
                Cash
              </label>
            </fieldset>
            {editAcceptCash && (
              <div className="relative mt-3">
                <p className="mb-1 text-xs text-black/50">
                  Who receives cash — pick from Admin Team.
                </p>
                <button
                  type="button"
                  className="input flex w-full items-center justify-between text-left"
                  onClick={() => setEditCollectorMenuOpen((o) => !o)}
                >
                  <span className={editCollectorIds.length ? "" : "text-black/40"}>
                    {editCollectorIds.length
                      ? team
                          .filter((m) => editCollectorIds.includes(m.userId))
                          .map(teamMemberLabel)
                          .join(", ")
                      : "Select team members…"}
                  </span>
                  <span className="ml-2 text-black/40" aria-hidden>
                    {editCollectorMenuOpen ? "▴" : "▾"}
                  </span>
                </button>
                {editCollectorMenuOpen && (
                  <div className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[var(--sand)] bg-white p-2 shadow-lg">
                    {team.length === 0 ? (
                      <p className="px-2 py-1 text-sm text-black/50">
                        No team members yet. Add people under Team first.
                      </p>
                    ) : (
                      team.map((m) => {
                        const checked = editCollectorIds.includes(m.userId);
                        return (
                          <label
                            key={m.userId}
                            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-[var(--sand)]/40"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setEditCollectorIds((prev) =>
                                  checked
                                    ? prev.filter((uid) => uid !== m.userId)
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
                onClick={() => setShowEdit(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {showDonation && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
          <form
            onSubmit={addDonation}
            className="w-full max-w-sm rounded-xl bg-white p-5 shadow-lg"
            data-testid="funds-donation-form"
          >
            <h3 className="font-display text-lg">Add donation</h3>
            <p className="mt-1 text-xs text-black/50">
              Extra money — does not mark a flat’s contribution as paid.
            </p>
            <label className="label mt-3">Amount (₹)</label>
            <input
              className="input"
              required
              value={donationAmount}
              onChange={(e) => setDonationAmount(e.target.value)}
              data-testid="funds-donation-amount"
            />
            <fieldset className="mt-3 space-y-2">
              <legend className="text-sm font-medium">Donor</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="donor-kind"
                  checked={donationKind === "flat"}
                  onChange={() => setDonationKind("flat")}
                />
                Flat owner
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="donor-kind"
                  checked={donationKind === "external"}
                  onChange={() => setDonationKind("external")}
                />
                Someone else
              </label>
            </fieldset>
            {donationKind === "flat" ? (
              <>
                <label className="label mt-3" htmlFor="donation-flat">
                  Flat
                </label>
                <select
                  id="donation-flat"
                  className="input"
                  required
                  value={donationFlatId}
                  onChange={(e) => setDonationFlatId(e.target.value)}
                  data-testid="funds-donation-flat"
                >
                  <option value="">Select…</option>
                  {flats.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.number}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <label className="label mt-3">Name</label>
                <input
                  className="input"
                  required
                  value={donationName}
                  onChange={(e) => setDonationName(e.target.value)}
                  data-testid="funds-donation-name"
                />
                <label className="label mt-3">Who they are</label>
                <select
                  className="input"
                  value={donationLabel}
                  onChange={(e) => setDonationLabel(e.target.value)}
                  data-testid="funds-donation-label"
                >
                  <option value="Politician">Politician</option>
                  <option value="Builder">Builder</option>
                  <option value="Other">Other</option>
                </select>
                {donationLabel === "Other" && (
                  <input
                    className="input mt-2"
                    required
                    placeholder="e.g. Sponsor"
                    value={donationLabelOther}
                    onChange={(e) => setDonationLabelOther(e.target.value)}
                  />
                )}
              </>
            )}
            <label className="label mt-3">Note (optional)</label>
            <input
              className="input"
              value={donationNote}
              onChange={(e) => setDonationNote(e.target.value)}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowDonation(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {officeBillId && detail && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-lg">
            <h3 className="font-display text-lg">Who received the cash?</h3>
            <select
              className="input mt-3"
              value={officeCollectorId}
              onChange={(e) => setOfficeCollectorId(e.target.value)}
              data-testid="funds-office-collector"
            >
              <option value="">Select…</option>
              {detail.collectors.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setOfficeBillId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !officeCollectorId}
                onClick={() => void confirmOfficeRecord()}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      <ShConfirmDialog
        open={confirmDelete}
        title="Delete collection?"
        message={
          detail
            ? `Delete “${detail.title}”? This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        danger
        busy={busy}
        error={deleteError}
        onConfirm={() => void confirmDeleteEmpty()}
        onCancel={() => {
          setConfirmDelete(false);
          setDeleteError(null);
        }}
        testId="funds-delete-confirm"
      />
    </ShPage>
  );
}
