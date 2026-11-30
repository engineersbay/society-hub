import { useCallback, useEffect, useState } from "react";
import type { ProfileChangeRequestDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import {
  ShConfirmDialog,
  ShPage,
  ShPageHeader,
  ShSection,
  ShTabs,
  kindLabel,
  profileChangeDetailRows,
} from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode } from "../app-mode";
import { Navigate } from "react-router-dom";

type ReviewStatus = "pending" | "approved" | "rejected";

const STATUS_TABS: { id: ReviewStatus; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

function statusBadgeClass(status: ReviewStatus): string {
  if (status === "approved") return "badge badge-success";
  if (status === "rejected") return "badge badge-danger";
  return "badge badge-progress";
}

function ChangeDetails({ req }: { req: ProfileChangeRequestDto }) {
  const rows = profileChangeDetailRows(req);
  if (rows.length === 0) {
    return <p className="mt-2 text-sm text-black/55">No field details.</p>;
  }
  return (
    <dl className="mt-3 space-y-2" data-testid={`profile-change-details-${req.id}`}>
      {rows.map((row) => (
        <div
          key={row.key}
          className="grid gap-0.5 text-sm sm:grid-cols-[10rem_1fr] sm:gap-3"
          data-testid={`profile-change-row-${req.id}-${row.key}`}
        >
          <dt className="font-medium text-black/55">{row.label}</dt>
          <dd className="text-[var(--leaf-dark)]">
            {row.current !== null ? (
              <>
                <span className="text-black/45 line-through decoration-black/30">
                  {row.current}
                </span>
                <span className="mx-1.5 text-black/35" aria-hidden>
                  →
                </span>
                <span className="font-medium">{row.proposed}</span>
              </>
            ) : (
              <span className="font-medium">{row.proposed}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ReviewTable({ req }: { req: ProfileChangeRequestDto }) {
  const rows = profileChangeDetailRows(req);
  if (rows.length === 0) {
    return <p className="text-sm text-black/55">No field details.</p>;
  }
  return (
    <div className="overflow-x-auto" data-testid="profile-change-review-table">
      <table className="w-full min-w-[20rem] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-[var(--sand)] text-xs uppercase tracking-wide text-black/45">
            <th className="py-1.5 pr-3 font-semibold">Field</th>
            <th className="py-1.5 pr-3 font-semibold">Previous</th>
            <th className="py-1.5 font-semibold">New</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-[var(--sand)]/60 align-top">
              <td className="py-2 pr-3 font-medium text-black/55">{row.label}</td>
              <td className="py-2 pr-3 text-black/45">{row.current ?? "—"}</td>
              <td className="py-2 font-medium text-[var(--leaf-dark)]">{row.proposed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProfileChangesPage() {
  const { client, user } = useAuth();
  const allowed = canUseAdminMode(user?.role);
  const [status, setStatus] = useState<ReviewStatus>("pending");
  const [items, setItems] = useState<ProfileChangeRequestDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    req: ProfileChangeRequestDto;
    action: "approve" | "reject";
  } | null>(null);

  const load = useCallback(() => {
    setError(null);
    setItems(null);
    client
      .listProfileChangeRequests({ status, limit: 50 })
      .then((page) => setItems(page.items))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.body.message : "Could not load"),
      );
  }, [client, status]);

  useEffect(() => {
    if (!allowed) return;
    load();
  }, [allowed, load]);

  if (!allowed) return <Navigate to="/dashboard" replace />;

  async function confirmReview() {
    if (!pending) return;
    const { req, action } = pending;
    setBusyId(req.id);
    setError(null);
    try {
      if (action === "approve") await client.approveProfileChangeRequest(req.id);
      else await client.rejectProfileChangeRequest(req.id, "Please verify with the office");
      setPending(null);
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  const emptyCopy =
    status === "pending"
      ? "No pending detail changes."
      : status === "approved"
        ? "No approved detail changes yet."
        : "No rejected detail changes yet.";

  return (
    <ShPage wide>
      <ShPageHeader
        title="Detail changes"
        description="Resident-submitted profile and household updates. Pending items need review; Approved and Rejected keep history."
      />
      <ShSection testId="profile-changes">
        <ShTabs
          items={STATUS_TABS}
          value={status}
          onChange={setStatus}
          ariaLabel="Detail change status"
          testId="profile-changes-status-tabs"
          idPrefix="profile-changes-status"
          className="mb-4"
        />
        {error && (
          <p className="mb-3 text-sm text-[var(--danger)]" data-testid="profile-changes-error">
            {error}
          </p>
        )}
        {items === null ? (
          <p className="text-sm text-black/55">Loading…</p>
        ) : items.length === 0 ? (
          <div className="empty-state" data-testid="profile-changes-empty">
            {emptyCopy}
          </div>
        ) : (
          <ul className="space-y-3" data-testid="profile-changes-list">
            {items.map((req) => {
              const reviewStatus = (req.status as ReviewStatus) || status;
              return (
                <li
                  key={req.id}
                  className="rounded-lg border border-[var(--sand)] bg-white/80 p-4"
                  data-testid={`profile-change-${req.id}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-[var(--leaf-dark)]">
                          {req.requesterName ?? "Resident"}
                          {req.flatNumber ? ` · Flat ${req.flatNumber}` : ""}
                        </p>
                        <span
                          className={statusBadgeClass(reviewStatus)}
                          data-testid={`profile-change-status-${req.id}`}
                        >
                          {reviewStatus}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-black/40">
                        {kindLabel(req.kind)}
                        {req.reviewedAt
                          ? ` · Reviewed ${req.reviewedAt.slice(0, 10)}`
                          : ` · Submitted ${req.createdAt.slice(0, 10)}`}
                      </p>
                      {req.reviewNote ? (
                        <p className="mt-1 text-sm text-black/55">Note: {req.reviewNote}</p>
                      ) : null}
                      <ChangeDetails req={req} />
                    </div>
                    {reviewStatus === "pending" ? (
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === req.id}
                          data-testid={`profile-change-approve-${req.id}`}
                          onClick={() => setPending({ req, action: "approve" })}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === req.id}
                          data-testid={`profile-change-reject-${req.id}`}
                          onClick={() => setPending({ req, action: "reject" })}
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </ShSection>

      {pending ? (
        <ShConfirmDialog
          open
          title={
            pending.action === "approve"
              ? "Approve detail change?"
              : "Reject detail change?"
          }
          confirmLabel={pending.action === "approve" ? "Approve" : "Reject"}
          danger={pending.action === "reject"}
          busy={busyId === pending.req.id}
          error={error}
          testId="profile-change-review-dialog"
          message={
            <div className="space-y-3">
              <p>
                {pending.req.requesterName ?? "Resident"}
                {pending.req.flatNumber ? ` · Flat ${pending.req.flatNumber}` : ""}
                {" · "}
                {kindLabel(pending.req.kind)}
              </p>
              <ReviewTable req={pending.req} />
            </div>
          }
          onConfirm={() => void confirmReview()}
          onCancel={() => {
            if (busyId) return;
            setPending(null);
          }}
        />
      ) : null}
    </ShPage>
  );
}
