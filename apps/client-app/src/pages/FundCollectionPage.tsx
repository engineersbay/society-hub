import { FormEvent, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { FundCollectionDetailDto, PaymentAccountDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { ShPage, ShPageHeader } from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode, useAppMode } from "../app-mode";
import {
  chargeStatusClass,
  chargeStatusLabel,
  fyLabel,
  rupees,
} from "../lib/funds";

export function FundCollectionPage() {
  const { id = "" } = useParams();
  const { client, user } = useAuth();
  const { mode } = useAppMode();
  const staffView = canUseAdminMode(user?.role) && mode === "admin";
  const [detail, setDetail] = useState<FundCollectionDetailDto | null>(null);
  const [account, setAccount] = useState<PaymentAccountDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [receiptAmount, setReceiptAmount] = useState("");
  const [receiptDonor, setReceiptDonor] = useState("");
  const [showReceipt, setShowReceipt] = useState(false);

  function load() {
    setError(null);
    client
      .getFundCollection(id)
      .then(setDetail)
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

  async function recordOffice(charge: FundCollectionDetailDto["charges"][0]) {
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

  async function addReceipt(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await client.addFundReceipt(id, {
        amountPaise: Math.round(Number(receiptAmount) * 100),
        donorName: receiptDonor.trim() || null,
        receivedOn: new Date().toISOString().slice(0, 10),
      });
      setShowReceipt(false);
      setReceiptAmount("");
      setReceiptDonor("");
      setMessage("Receipt recorded.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Receipt failed");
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
          <section className="mb-5 grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--sand)]/80 bg-white p-3">
              <p className="text-xs text-black/45">Collected</p>
              <p className="font-display text-2xl text-[var(--success)]">
                {rupees(detail.collectedPaise)}
              </p>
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
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowReceipt(true)}
              >
                Record receipt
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
                      canOffline && (
                        <div className="mt-3 space-y-2 border-t border-[var(--sand)]/60 pt-3">
                          {account?.acceptOfflineUpi && account.upiId && (
                            <p className="text-sm">UPI: {account.upiId}</p>
                          )}
                          {account?.acceptBankTransfer && account.accountNumber && (
                            <p className="text-sm">
                              Bank: {account.accountName} · {account.accountNumber} ·{" "}
                              {account.ifsc}
                            </p>
                          )}
                          {account?.acceptOnline && (
                            <p className="text-xs text-black/45">
                              Online payment is not available yet.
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
                        </div>
                      )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {detail.receipts.length > 0 && (
            <section className="mb-6">
              <h2 className="mb-2 font-display text-lg">Receipts</h2>
              <ul className="space-y-1 text-sm">
                {detail.receipts.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2">
                    <span>
                      {r.donorName || "Receipt"} · {r.receivedOn}
                    </span>
                    <span>{rupees(r.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {showReceipt && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
          <form
            onSubmit={addReceipt}
            className="w-full max-w-sm rounded-xl bg-white p-5 shadow-lg"
          >
            <h3 className="font-display text-lg">Record receipt</h3>
            <label className="label mt-3">Amount (₹)</label>
            <input
              className="input"
              required
              value={receiptAmount}
              onChange={(e) => setReceiptAmount(e.target.value)}
            />
            <label className="label mt-3">Donor name</label>
            <input
              className="input"
              value={receiptDonor}
              onChange={(e) => setReceiptDonor(e.target.value)}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowReceipt(false)}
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

    </ShPage>
  );
}
