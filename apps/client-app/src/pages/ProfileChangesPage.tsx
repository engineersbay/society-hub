import { useCallback, useEffect, useState } from "react";
import type { ProfileChangeRequestDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { ShPage, ShPageHeader, ShSection } from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode } from "../app-mode";
import { Navigate } from "react-router-dom";

function summarizeProposed(req: ProfileChangeRequestDto): string {
  const p = req.proposed;
  if (req.kind === "household_add") {
    return `Add ${String(p.name ?? "member")} (${String(p.phone ?? "—")})`;
  }
  if (req.kind === "household_update") {
    return `Update ${String(p.name ?? p.userId ?? "member")}`;
  }
  if (req.kind === "household_remove") {
    return `Remove member ${String(p.userId ?? "")}`;
  }
  const keys = Object.keys(p).filter((k) => p[k] !== undefined);
  return keys.length ? keys.join(", ") : "Profile fields";
}

export function ProfileChangesPage() {
  const { client, user } = useAuth();
  const allowed = canUseAdminMode(user?.role);
  const [items, setItems] = useState<ProfileChangeRequestDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    client
      .listProfileChangeRequests({ status: "pending", limit: 50 })
      .then((page) => setItems(page.items))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.body.message : "Could not load"),
      );
  }, [client]);

  useEffect(() => {
    if (!allowed) return;
    load();
  }, [allowed, load]);

  if (!allowed) return <Navigate to="/dashboard" replace />;

  async function review(id: string, action: "approve" | "reject") {
    setBusyId(id);
    setError(null);
    try {
      if (action === "approve") await client.approveProfileChangeRequest(id);
      else await client.rejectProfileChangeRequest(id, "Please verify with the office");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ShPage wide>
      <ShPageHeader
        title="Detail changes"
        description="Resident-submitted profile and household updates awaiting approval."
      />
      <ShSection testId="profile-changes">
        {error && (
          <p className="mb-3 text-sm text-[var(--danger)]" data-testid="profile-changes-error">
            {error}
          </p>
        )}
        {items === null ? (
          <p className="text-sm text-black/55">Loading…</p>
        ) : items.length === 0 ? (
          <div className="empty-state" data-testid="profile-changes-empty">
            No pending detail changes.
          </div>
        ) : (
          <ul className="space-y-3" data-testid="profile-changes-list">
            {items.map((req) => (
              <li
                key={req.id}
                className="rounded-lg border border-[var(--sand)] bg-white/80 p-4"
                data-testid={`profile-change-${req.id}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-[var(--leaf-dark)]">
                      {req.requesterName ?? "Resident"}
                      {req.flatNumber ? ` · Flat ${req.flatNumber}` : ""}
                    </p>
                    <p className="mt-1 text-sm text-black/60">
                      {req.kind.replace(/_/g, " ")} · {summarizeProposed(req)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyId === req.id}
                      data-testid={`profile-change-approve-${req.id}`}
                      onClick={() => void review(req.id, "approve")}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busyId === req.id}
                      data-testid={`profile-change-reject-${req.id}`}
                      onClick={() => void review(req.id, "reject")}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </ShSection>
    </ShPage>
  );
}
