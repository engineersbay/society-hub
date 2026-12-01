import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { FlatDto, PaymentAccountDto, PaymentDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import {
  ShField,
  ShFormGrid,
  ShPage,
  ShPageHeader,
  ShSection,
  WingFlatSelect,
} from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode, useAppMode } from "../app-mode";

function accessToken() {
  return localStorage.getItem("sh_web_access") ?? "";
}

function rupees(paise: number) {
  return `₹${(paise / 100).toLocaleString("en-IN")}`;
}

function formatWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function paymentStatusLabel(status: string) {
  if (status === "pending") return "Awaiting review";
  if (status === "success") return "Credited";
  if (status === "failed") return "Rejected";
  return status;
}

function paymentStatusClass(status: string) {
  if (status === "success") return "badge-success";
  if (status === "failed") return "badge-danger";
  if (status === "pending") return "badge-progress";
  return "";
}

function methodLabel(method: string) {
  if (method === "upi") return "UPI";
  if (method === "cash") return "Cash";
  if (method === "cheque") return "Cheque";
  if (method === "neft") return "NEFT";
  return method;
}

function accountIsReady(account: PaymentAccountDto | null) {
  if (!account) return false;
  const upiOk =
    account.acceptOfflineUpi !== false &&
    Boolean(account.upiId?.trim() || account.qrUrl);
  const bankOk =
    account.acceptBankTransfer !== false && Boolean(account.accountNumber?.trim());
  return upiOk || bankOk;
}

function AccountPreview({ account }: { account: PaymentAccountDto }) {
  return (
    <div
      className="flex flex-wrap items-start gap-5"
      data-testid="payments-account-preview"
    >
      {account.qrUrl && (
        <img
          alt="Society UPI QR"
          className="h-24 w-24 shrink-0 rounded-lg border border-[var(--sand)] bg-white object-contain"
          src={`${account.qrUrl}?access_token=${accessToken()}`}
        />
      )}
      <dl className="grid min-w-0 flex-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs uppercase tracking-wide text-black/40">UPI</dt>
          <dd className="font-medium text-[var(--leaf-dark)]">
            {account.upiId?.trim() || "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-black/40">
            Account name
          </dt>
          <dd className="font-medium">{account.accountName?.trim() || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-black/40">
            Account number
          </dt>
          <dd className="font-medium tabular-nums">
            {account.accountNumber?.trim() || "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-black/40">IFSC</dt>
          <dd className="font-medium">{account.ifsc?.trim() || "—"}</dd>
        </div>
      </dl>
    </div>
  );
}

function StaffPaymentsView() {
  const { client } = useAuth();
  const [items, setItems] = useState<PaymentDto[] | null>(null);
  const [flats, setFlats] = useState<FlatDto[]>([]);
  const [account, setAccount] = useState<PaymentAccountDto | null>(null);
  const [showRecord, setShowRecord] = useState(false);
  const [editAccount, setEditAccount] = useState(false);
  const [flatId, setFlatId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [upiId, setUpiId] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pending = useMemo(
    () => (items ?? []).filter((p) => p.status === "pending"),
    [items],
  );
  const history = useMemo(
    () => (items ?? []).filter((p) => p.status !== "pending"),
    [items],
  );
  const ready = accountIsReady(account);
  const showAccountForm = !ready || editAccount;

  function applyAccount(a: PaymentAccountDto) {
    setAccount(a);
    setUpiId(a.upiId ?? "");
    setAccountName(a.accountName ?? "");
    setAccountNumber(a.accountNumber ?? "");
    setIfsc(a.ifsc ?? "");
  }

  function load() {
    client
      .listPayments()
      .then((res) => setItems(res.items))
      .catch((err) => {
        setItems([]);
        setError(err instanceof Error ? err.message : "Failed to load");
      });
    client
      .getPaymentAccount()
      .then((a) => {
        applyAccount(a);
        if (!accountIsReady(a)) setEditAccount(true);
      })
      .catch(() => setAccount(null));
    client.listFlats().then(setFlats).catch(() => setFlats([]));
  }

  useEffect(load, [client]);

  async function saveAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.updatePaymentAccount({
        upiId: upiId || null,
        accountName: accountName || null,
        accountNumber: accountNumber || null,
        ifsc: ifsc || null,
      });
      applyAccount(next);
      setEditAccount(false);
      setMessage("Pay details saved. Residents will see these when they pay a bill.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed to save account");
    } finally {
      setBusy(false);
    }
  }

  async function uploadQr(file: File | null) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const next = await client.uploadPaymentQr(file);
      applyAccount(next);
      setMessage("QR code uploaded.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed to upload QR");
    } finally {
      setBusy(false);
    }
  }

  async function review(id: string, action: "ack" | "reject") {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (action === "ack") {
        await client.acknowledgePayment(id);
        setMessage("Payment credited and bill marked paid.");
      } else {
        await client.rejectPayment(id, rejectNote.trim() || null);
        setMessage("Payment rejected. The resident can submit another screenshot.");
        setRejectId(null);
        setRejectNote("");
      }
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Review failed");
    } finally {
      setBusy(false);
    }
  }

  async function record(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await client.recordPayment({
        flatId,
        amountPaise: Math.round(Number(amount) * 100),
        method,
        receiptNumber: receiptNumber || null,
      });
      setMessage("Cash / bank payment recorded.");
      setShowRecord(false);
      setFlatId("");
      setAmount("");
      setReceiptNumber("");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed to record payment");
    } finally {
      setBusy(false);
    }
  }

  const accountForm = (
    <form
      className="max-w-2xl space-y-4"
      data-testid="payments-account-form"
      onSubmit={saveAccount}
    >
      <ShFormGrid cols={2}>
        <ShField label="UPI ID" htmlFor="upiId">
          <input
            id="upiId"
            data-testid="payments-upi"
            className="input"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="society@upi"
          />
        </ShField>
        <ShField label="Account name" htmlFor="accountName">
          <input
            id="accountName"
            className="input"
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            placeholder="Society name"
          />
        </ShField>
        <ShField label="Account number" htmlFor="accountNumber">
          <input
            id="accountNumber"
            className="input"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="Optional"
          />
        </ShField>
        <ShField label="IFSC" htmlFor="ifsc">
          <input
            id="ifsc"
            className="input"
            value={ifsc}
            onChange={(e) => setIfsc(e.target.value)}
            placeholder="Optional"
          />
        </ShField>
      </ShFormGrid>
      <ShField label="QR code" htmlFor="qrFile">
        <div className="flex flex-wrap items-center gap-3">
          <input
            id="qrFile"
            data-testid="payments-qr-file"
            className="input max-w-xs"
            type="file"
            accept="image/*"
            onChange={(e) => void uploadQr(e.target.files?.[0] ?? null)}
          />
          {account?.qrUrl && (
            <img
              alt="Society QR"
              className="h-16 w-16 rounded-md border border-[var(--sand)] bg-white object-contain"
              src={`${account.qrUrl}?access_token=${accessToken()}`}
            />
          )}
        </div>
      </ShField>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-primary"
          data-testid="payments-account-save"
          disabled={busy}
          type="submit"
        >
          Save pay details
        </button>
        {ready && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => {
              if (account) applyAccount(account);
              setEditAccount(false);
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );

  return (
    <ShPage wide>
      <ShPageHeader
        title="Payments"
        description="Credit UPI proofs, or record cash and bank payments taken at the office."
        actions={
          <>
            <Link to="/bills" className="btn btn-ghost btn-sm">
              View bills
            </Link>
            <button
              type="button"
              data-testid="payments-record-toggle"
              className="btn btn-primary btn-sm"
              onClick={() => setShowRecord((s) => !s)}
            >
              {showRecord ? "Cancel" : "Record cash / bank"}
            </button>
          </>
        }
      />

      {message && (
        <p className="mb-3 text-sm text-[var(--leaf)]" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="mb-3 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="kpi-card">
          <p className="text-xs uppercase tracking-wide text-black/40">Needs review</p>
          <p className="font-display text-2xl text-[var(--saffron)]">
            {items === null ? "—" : pending.length}
          </p>
        </div>
        <div className="kpi-card">
          <p className="text-xs uppercase tracking-wide text-black/40">Recorded</p>
          <p className="font-display text-2xl">
            {items === null ? "—" : history.length}
          </p>
        </div>
        <div className="kpi-card">
          <p className="text-xs uppercase tracking-wide text-black/40">Pay setup</p>
          <p
            className={`font-display text-2xl ${
              ready ? "text-[var(--success)]" : "text-[var(--danger)]"
            }`}
          >
            {ready ? "Ready" : "Needed"}
          </p>
        </div>
      </div>

      {showAccountForm && (
        <ShSection
          title={ready ? "Edit pay details" : "Set up how residents pay"}
          description={
            ready
              ? "UPI and bank details shown on Bills when a resident pays offline."
              : "Add a UPI ID or QR first — residents cannot submit payment proof until this is published."
          }
          className="mb-5"
          testId="payments-account-heading"
        >
          {!ready && (
            <p className="mb-3 rounded-md border border-[var(--alert)]/25 bg-[color-mix(in_srgb,var(--alert)_8%,transparent)] px-3 py-2 text-sm text-[var(--leaf-dark)]">
              Residents cannot pay offline until you publish a UPI ID or QR.
            </p>
          )}
          {accountForm}
        </ShSection>
      )}

      {ready && !editAccount && account && (
        <ShSection
          title="How residents pay"
          description="Published on Bills for offline UPI / bank transfer."
          className="mb-5"
          testId="payments-account-heading"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <AccountPreview account={account} />
            <button
              type="button"
              className="btn btn-ghost btn-sm shrink-0"
              data-testid="payments-account-edit"
              onClick={() => setEditAccount(true)}
            >
              Edit
            </button>
          </div>
        </ShSection>
      )}

      {showRecord && (
        <ShSection
          title="Record cash / cheque / NEFT"
          description="Credits immediately — no screenshot review."
          className="mb-5"
        >
          <form data-testid="payments-record-form" onSubmit={record}>
            <ShFormGrid cols={2}>
              {flats.length > 0 ? (
                <div className="contents">
                  <WingFlatSelect
                    flats={flats}
                    value={flatId}
                    onChange={setFlatId}
                    wingHtmlFor="pay-wing"
                    flatHtmlFor="pay-flat"
                    flatTestId="payments-record-flat"
                  />
                </div>
              ) : (
                <ShField label="Flat ID" htmlFor="flatId" className="sm:col-span-2">
                  <input
                    id="flatId"
                    className="input"
                    value={flatId}
                    onChange={(e) => setFlatId(e.target.value)}
                    required
                  />
                </ShField>
              )}
              <ShField label="Amount (₹)" htmlFor="amount">
                <input
                  id="amount"
                  className="input"
                  type="number"
                  min={0}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </ShField>
              <ShField label="Method" htmlFor="method">
                <select
                  id="method"
                  className="input"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                >
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="neft">NEFT</option>
                </select>
              </ShField>
              <ShField label="Reference / receipt no." htmlFor="receiptNumber">
                <input
                  id="receiptNumber"
                  className="input"
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                />
              </ShField>
            </ShFormGrid>
            <button
              className="btn btn-primary mt-4"
              data-testid="payments-record-submit"
              disabled={busy}
              type="submit"
            >
              Save payment
            </button>
          </form>
        </ShSection>
      )}

      <ShSection
        title={
          pending.length > 0
            ? `Needs review · ${pending.length}`
            : "Needs review"
        }
        description="Open the screenshot, then credit or reject."
        className="mb-5"
      >
        {items === null ? (
          <p className="text-sm text-black/50">Loading…</p>
        ) : pending.length === 0 ? (
          <div className="empty-state py-8" data-testid="payments-pending-empty">
            Inbox clear. New UPI proofs from residents land here.
          </div>
        ) : (
          <ul className="space-y-3" data-testid="payments-pending">
            {pending.map((p) => (
              <li
                key={p.id}
                className="rounded-lg border border-[var(--sand)]/80 bg-[#fffdfb] p-3 sm:p-4"
              >
                <div className="flex flex-wrap items-start gap-3 sm:gap-4">
                  {p.proofUrl ? (
                    <a
                      href={`${p.proofUrl}?access_token=${accessToken()}`}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0"
                    >
                      <img
                        alt="Payment screenshot"
                        className="h-20 w-20 rounded-md border border-[var(--sand)] object-cover sm:h-24 sm:w-24"
                        src={`${p.proofUrl}?access_token=${accessToken()}`}
                      />
                    </a>
                  ) : (
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md border border-dashed border-[var(--sand)] text-xs text-black/40">
                      No image
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[var(--leaf-dark)]">
                          Flat {p.flatNumber ?? "—"}
                        </p>
                        <p className="mt-0.5 text-sm text-black/55">
                          {rupees(p.amountPaise)} · {methodLabel(p.method)} ·{" "}
                          {formatWhen(p.createdAt)}
                        </p>
                        {p.proofUrl && (
                          <a
                            className="mt-1 inline-block text-sm text-[var(--leaf)] underline-offset-2 hover:underline"
                            href={`${p.proofUrl}?access_token=${accessToken()}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Full screenshot
                          </a>
                        )}
                      </div>
                      {rejectId !== p.id && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            data-testid={`payments-ack-${p.id}`}
                            disabled={busy}
                            onClick={() => void review(p.id, "ack")}
                          >
                            Credit bill
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setRejectId(p.id);
                              setRejectNote("");
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                    {rejectId === p.id && (
                      <div className="mt-3 max-w-md space-y-2">
                        <ShField
                          label="Reason for resident (optional)"
                          htmlFor={`reject-note-${p.id}`}
                        >
                          <input
                            id={`reject-note-${p.id}`}
                            className="input"
                            value={rejectNote}
                            onChange={(e) => setRejectNote(e.target.value)}
                            placeholder="e.g. Amount unclear — please resubmit"
                          />
                        </ShField>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm text-[var(--danger)]"
                            data-testid={`payments-reject-${p.id}`}
                            disabled={busy}
                            onClick={() => void review(p.id, "reject")}
                          >
                            Confirm reject
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setRejectId(null);
                              setRejectNote("");
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </ShSection>

      <ShSection title="Recent payments">
        {items === null ? (
          <p className="text-sm text-black/50">Loading…</p>
        ) : history.length === 0 && pending.length === 0 ? (
          <div className="empty-state py-8" data-testid="payments-empty">
            No payments yet. Record office cash, or wait for a UPI proof.
          </div>
        ) : history.length === 0 ? (
          <p className="text-sm text-black/50">
            Credited and rejected payments will show here.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="payments-table">
              <thead>
                <tr>
                  <th>Flat</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th>Reference</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.id}>
                    <td className="font-medium">{p.flatNumber ?? p.flatId}</td>
                    <td className="tabular-nums">{rupees(p.amountPaise)}</td>
                    <td>{methodLabel(p.method)}</td>
                    <td>
                      <span className={`badge ${paymentStatusClass(p.status)}`}>
                        {paymentStatusLabel(p.status)}
                      </span>
                    </td>
                    <td className="text-black/55">{p.receiptNumber ?? "—"}</td>
                    <td className="text-black/55">{formatWhen(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ShSection>
    </ShPage>
  );
}

function ResidentPaymentsView() {
  const { client } = useAuth();
  const [items, setItems] = useState<PaymentDto[] | null>(null);
  const [account, setAccount] = useState<PaymentAccountDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    client
      .myPayments()
      .then((rows) => setItems(rows))
      .catch((err) => {
        setItems([]);
        setError(err instanceof Error ? err.message : "Failed to load");
      });
    client.getPaymentAccount().then(setAccount).catch(() => setAccount(null));
  }, [client]);

  const awaiting = (items ?? []).filter((p) => p.status === "pending").length;

  return (
    <ShPage wide>
      <ShPageHeader
        title="Payments"
        description="Track offline UPI submissions and office credits. Pay from Bills."
        actions={
          <Link to="/bills" className="btn btn-primary btn-sm">
            Go to bills
          </Link>
        }
      />

      {error && (
        <p className="mb-3 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}

      {awaiting > 0 && (
        <p className="mb-4 rounded-md border border-[var(--saffron)]/25 bg-[color-mix(in_srgb,var(--saffron)_10%,transparent)] px-3 py-2 text-sm">
          {awaiting === 1
            ? "1 payment is awaiting office review."
            : `${awaiting} payments are awaiting office review.`}
        </p>
      )}

      {accountIsReady(account) && account && (
        <ShSection title="Society pay details" className="mb-5">
          <AccountPreview account={account} />
        </ShSection>
      )}

      <ShSection title="Your payment history">
        {items === null ? (
          <p className="text-sm text-black/50">Loading…</p>
        ) : items.length === 0 ? (
          <div className="empty-state py-8" data-testid="payments-empty">
            No payments yet. Open Bills, pay via UPI, then upload your screenshot.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="payments-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td className="text-black/55">{formatWhen(p.createdAt)}</td>
                    <td className="tabular-nums">{rupees(p.amountPaise)}</td>
                    <td>{methodLabel(p.method)}</td>
                    <td>
                      <span className={`badge ${paymentStatusClass(p.status)}`}>
                        {paymentStatusLabel(p.status)}
                      </span>
                      {p.status === "failed" && p.reviewNote && (
                        <p className="mt-1 max-w-[14rem] text-xs font-normal normal-case tracking-normal text-black/55">
                          {p.reviewNote}
                        </p>
                      )}
                    </td>
                    <td className="text-black/55">{p.receiptNumber ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ShSection>
    </ShPage>
  );
}

export function PaymentsPage() {
  const { user } = useAuth();
  const { mode } = useAppMode();
  const staffView = canUseAdminMode(user?.role) && mode === "admin";
  return staffView ? <StaffPaymentsView /> : <ResidentPaymentsView />;
}
