import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import type {
  ActivityEventDto,
  FamilyRelationship,
  ResidentDetailDto,
  ResidentDocumentType,
} from "@society-hub/types";
import {
  INCLUDED_FOUR_WHEELER_PARKING,
  INCLUDED_TWO_WHEELER_PARKING,
  vehicleParkingQuotaMessage,
} from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import type { ParkingKind, ParkingSlotDto } from "@society-hub/types";
import {
  DOCUMENT_TYPE_LABELS,
  RELATIONSHIP_LABELS,
  RESIDENT_STATUS_LABELS,
  RESIDENT_TYPE_LABELS,
  ShConfirmDialog,
  ShDatePicker,
  ShDetailGrid,
  ShDetailItem,
  ShField,
  ShFormGrid,
  ShPage,
  ShPageHeader,
  ShSection,
  ShCountTabs,
  VERIFICATION_STATUS_LABELS,
  flatLabel,
  formatDateOfBirth,
  occupancyPeriod,
  formatStoredParkingLabel,
  parkingKindOf,
  residentStatusBadgeClass,
  verificationBadgeClass,
} from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode } from "../app-mode";
import { AllottedParkingFields } from "../components/AllottedParkingFields";
import {
  AssignTeamRoleDialog,
  staffRolesOf,
  type StaffRole,
} from "../components/AssignTeamRoleDialog";
import { HouseholdAgeCounts } from "../components/HouseholdAgeCounts";
import { VehicleFields } from "../components/VehicleFields";
import {
  draftsFromVehicles,
  toVehiclePayload,
  type VehicleDraft,
} from "../lib/vehicle-draft";

type ActionKind =
  | "verify"
  | "reject"
  | "suspend"
  | "reactivate"
  | "moveOut"
  | "rejectDocument"
  | "removeFamily";

type PendingAction = { kind: ActionKind; targetId?: string };

const ACTION_COPY: Record<
  ActionKind,
  { title: string; confirmLabel: string; danger?: boolean; reasonLabel?: string; reasonRequired?: boolean; message: string }
> = {
  verify: {
    title: "Approve verification",
    confirmLabel: "Approve",
    message: "This marks the resident as verified and active in the society.",
  },
  reject: {
    title: "Reject verification",
    confirmLabel: "Reject",
    danger: true,
    reasonLabel: "Reason shown to the resident",
    reasonRequired: true,
    message: "The resident will see this reason and can re-submit documents.",
  },
  suspend: {
    title: "Suspend resident",
    confirmLabel: "Suspend",
    danger: true,
    reasonLabel: "Internal note",
    message: "The membership stays on the flat but is marked suspended.",
  },
  reactivate: {
    title: "Reactivate resident",
    confirmLabel: "Reactivate",
    message: "The membership becomes active again.",
  },
  moveOut: {
    title: "Move resident out",
    confirmLabel: "Move out",
    danger: true,
    reasonLabel: "Reason for moving out",
    message:
      "This closes the current occupancy period. The historical record is kept and stays visible under History.",
  },
  rejectDocument: {
    title: "Reject document",
    confirmLabel: "Reject",
    danger: true,
    reasonLabel: "Reason shown to the resident",
    reasonRequired: true,
    message: "The resident will be notified and can upload a replacement.",
  },
  removeFamily: {
    title: "Remove family member",
    confirmLabel: "Remove",
    danger: true,
    message: "This removes the household member from the flat record.",
  },
};

export function ResidentDetailPage() {
  const { id = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { client, user } = useAuth();
  const allowed = canUseAdminMode(user?.role);

  const [resident, setResident] = useState<ResidentDetailDto | null>(null);
  const [activity, setActivity] = useState<ActivityEventDto[]>([]);
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [assignTeamOpen, setAssignTeamOpen] = useState(false);
  const [residentTypeDraft, setResidentTypeDraft] =
    useState<ResidentDetailDto["residentType"]>("owner");
  const [typeBusy, setTypeBusy] = useState(false);

  useEffect(() => {
    if (searchParams.get("assignTeam") === "1") {
      setAssignTeamOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("assignTeam");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    client
      .getResident(id)
      .then((row) => {
        setResident(row);
        setResidentTypeDraft(row.residentType);
      })
      .catch((err) =>
        setError(
          err instanceof ApiClientError ? err.body.message : "Could not load resident",
        ),
      )
      .finally(() => setLoading(false));
  }, [client, id]);

  async function saveResidentType() {
    if (!resident) return;
    setTypeBusy(true);
    setError(null);
    try {
      const updated = await client.updateResident(resident.id, {
        residentType: residentTypeDraft,
        ...(residentTypeDraft === "owner" ? { isPrimary: true } : {}),
      });
      setResident(updated);
      setResidentTypeDraft(updated.residentType);
      setMessage(
        residentTypeDraft === "owner"
          ? "Marked as owner. Flat occupancy updates from memberships (tenant → owner occupied when no tenants remain)."
          : `Resident type set to ${RESIDENT_TYPE_LABELS[residentTypeDraft]}.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.body.message : "Could not update type",
      );
    } finally {
      setTypeBusy(false);
    }
  }

  useEffect(() => {
    if (!allowed) return;
    load();
  }, [allowed, load]);

  useEffect(() => {
    if (!allowed || tab !== "activity") return;
    client
      .listResidentActivity(id)
      .then(setActivity)
      .catch(() => setActivity([]));
  }, [client, id, tab, allowed]);

  if (!allowed) return <Navigate to="/dashboard" replace />;

  async function runAction(reason: string) {
    if (!pending || !resident) return;
    setBusy(true);
    setActionError(null);
    try {
      switch (pending.kind) {
        case "verify":
          setResident(await client.verifyResident(resident.id));
          setMessage("Verification approved.");
          break;
        case "reject":
          setResident(await client.rejectResident(resident.id, reason));
          setMessage("Verification rejected.");
          break;
        case "suspend":
          setResident(await client.suspendResident(resident.id, reason || null));
          setMessage("Resident suspended.");
          break;
        case "reactivate":
          setResident(await client.reactivateResident(resident.id));
          setMessage("Resident reactivated.");
          break;
        case "moveOut":
          setResident(await client.moveOutResident(resident.id, { reason: reason || null }));
          setMessage("Move-out recorded. History has been preserved.");
          break;
        case "rejectDocument":
          await client.rejectDocument(pending.targetId!, reason);
          load();
          setMessage("Document rejected.");
          break;
        case "removeFamily":
          await client.removeFamilyMember(resident.id, pending.targetId!);
          load();
          setMessage("Family member removed.");
          break;
      }
      setPending(null);
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.body.message : "Action failed",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="p-8">Loading…</p>;
  if (error || !resident) {
    return (
      <ShPage wide>
        <ShPageHeader title="Resident" />
        <div className="empty-state" data-testid="resident-error">
          <p className="text-[var(--danger)]">{error ?? "Resident not found"}</p>
          <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={load}>
            Try again
          </button>
        </div>
      </ShPage>
    );
  }

  const occupying = resident.status !== "moved_out" && resident.status !== "rejected";
  const copy = pending ? ACTION_COPY[pending.kind] : null;
  const teamRoles = staffRolesOf(resident.roles);

  function onTeamAssigned(role: StaffRole) {
    setMessage(
      `Assigned as ${role}. They can use Admin mode after OTP login. Manage further on Team.`,
    );
    load();
  }

  return (
    <ShPage wide>
      <ShPageHeader
        title={resident.name ?? "Resident"}
        description={
          <>
            {flatLabel(resident.flat)} · {RESIDENT_TYPE_LABELS[resident.residentType]}
            {resident.isPrimary ? " (primary)" : " (co-resident)"} ·{" "}
            {resident.societyName ?? ""}
          </>
        }
        actions={
          <>
            {occupying && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="resident-assign-team"
                onClick={() => setAssignTeamOpen(true)}
              >
                {teamRoles.length ? "Add team role" : "Assign team role"}
              </button>
            )}
            {resident.verificationStatus !== "approved" && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                data-testid="resident-verify"
                onClick={() => setPending({ kind: "verify" })}
              >
                Approve
              </button>
            )}
            {resident.verificationStatus !== "rejected" && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="resident-reject"
                onClick={() => setPending({ kind: "reject" })}
              >
                Reject
              </button>
            )}
            {resident.status === "suspended" ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="resident-reactivate"
                onClick={() => setPending({ kind: "reactivate" })}
              >
                Reactivate
              </button>
            ) : (
              occupying && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-testid="resident-suspend"
                  onClick={() => setPending({ kind: "suspend" })}
                >
                  Suspend
                </button>
              )
            )}
            {occupying && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="resident-move-out"
                onClick={() => setPending({ kind: "moveOut" })}
              >
                Move out
              </button>
            )}
          </>
        }
      />

      {message && (
        <p className="mb-3 text-sm text-[var(--leaf)]" data-testid="resident-message">
          {message}
        </p>
      )}

      <ShCountTabs
        testId="resident-tabs"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "family", label: "Family", count: resident.family.length },
          { id: "documents", label: "Documents", count: resident.documents.length },
          { id: "vehicles", label: "Vehicles", count: resident.vehicles.length },
          { id: "history", label: "History", count: resident.otherMemberships.length + 1 },
          { id: "activity", label: "Activity" },
        ]}
      />

      {tab === "overview" && (
        <div className="space-y-3">
          <ShSection title="Membership" testId="resident-membership">
            <ShDetailGrid>
              <ShDetailItem label="Status" testId="resident-status">
                <span className={residentStatusBadgeClass(resident.status)}>
                  {RESIDENT_STATUS_LABELS[resident.status]}
                </span>
              </ShDetailItem>
              <ShDetailItem label="Verification" testId="resident-verification">
                <span className={verificationBadgeClass(resident.verificationStatus)}>
                  {VERIFICATION_STATUS_LABELS[resident.verificationStatus]}
                </span>
              </ShDetailItem>
              <ShDetailItem label="Resident type" testId="resident-type">
                {occupying ? (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    data-testid="resident-type-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveResidentType();
                    }}
                  >
                    <select
                      className="input max-w-[12rem]"
                      data-testid="resident-type-select"
                      value={residentTypeDraft}
                      disabled={typeBusy}
                      onChange={(e) =>
                        setResidentTypeDraft(
                          e.target.value as ResidentDetailDto["residentType"],
                        )
                      }
                    >
                      <option value="owner">Owner</option>
                      <option value="tenant">Tenant</option>
                      <option value="family">Family</option>
                    </select>
                    <button
                      type="submit"
                      className="btn btn-ghost btn-sm"
                      data-testid="resident-type-save"
                      disabled={
                        typeBusy || residentTypeDraft === resident.residentType
                      }
                    >
                      {typeBusy ? "Saving…" : "Save type"}
                    </button>
                  </form>
                ) : (
                  RESIDENT_TYPE_LABELS[resident.residentType]
                )}
              </ShDetailItem>
              <ShDetailItem label="Move-in" testId="resident-move-in-date">
                {resident.moveInDate?.slice(0, 10) ?? "—"}
              </ShDetailItem>
              <ShDetailItem label="Move-out" testId="resident-move-out-date">
                {resident.moveOutDate?.slice(0, 10) ?? "—"}
              </ShDetailItem>
              <ShDetailItem label="Roles">
                {resident.roles.length ? resident.roles.join(", ") : "—"}
                {teamRoles.length > 0 && (
                  <p className="mt-1 text-xs text-black/55">
                    On society team —{" "}
                    <Link to="/team" className="text-[var(--leaf-dark)]">
                      view Team
                    </Link>
                  </p>
                )}
              </ShDetailItem>
            </ShDetailGrid>
            {resident.rejectionReason && (
              <p className="mt-3 text-sm text-[var(--danger)]" data-testid="resident-rejection-reason">
                Rejection reason: {resident.rejectionReason}
              </p>
            )}
            {resident.moveOutReason && (
              <p className="mt-1 text-sm text-black/55">
                Move-out reason: {resident.moveOutReason}
              </p>
            )}
          </ShSection>

          <FlatRegistrySection resident={resident} onChanged={load} onMessage={setMessage} />
          <ContactSection resident={resident} onChanged={load} onMessage={setMessage} />
        </div>
      )}

      {tab === "family" && (
        <FamilyTab
          resident={resident}
          onChanged={load}
          onRemove={(familyId) => setPending({ kind: "removeFamily", targetId: familyId })}
        />
      )}

      {tab === "documents" && (
        <DocumentsTab
          resident={resident}
          onChanged={load}
          onReject={(docId) => setPending({ kind: "rejectDocument", targetId: docId })}
          onMessage={setMessage}
        />
      )}

      {tab === "vehicles" && (
        <VehiclesTab resident={resident} onChanged={load} onMessage={setMessage} />
      )}

      {tab === "history" && (
        <ShSection
          title="Membership history"
          description="Every occupancy period recorded for this person in this society."
          testId="resident-history"
        >
          <ul className="space-y-2 text-sm">
            <li className="rounded-lg border border-[var(--sand)] p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge badge-success">Current</span>
                <span className="font-medium">{flatLabel(resident.flat)}</span>
                <span className="text-black/55">
                  {RESIDENT_TYPE_LABELS[resident.residentType]}
                </span>
              </div>
              <p className="mt-1 text-xs text-black/50">
                {occupancyPeriod(resident.moveInDate, resident.moveOutDate)}
              </p>
            </li>
            {resident.otherMemberships.map((m) => (
              <li key={m.id} className="rounded-lg border border-[var(--sand)] p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={residentStatusBadgeClass(m.status)}>
                    {RESIDENT_STATUS_LABELS[m.status]}
                  </span>
                  <span className="font-medium">{flatLabel(m.flat)}</span>
                  <span className="text-black/55">
                    {RESIDENT_TYPE_LABELS[m.residentType]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-black/50">
                  {occupancyPeriod(m.moveInDate, m.moveOutDate)}
                </p>
              </li>
            ))}
          </ul>
        </ShSection>
      )}

      {tab === "activity" && (
        <ShSection
          title="Activity"
          description="Audit trail for this membership."
          testId="resident-activity"
        >
          {activity.length === 0 ? (
            <p className="empty-state">No recorded activity yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {activity.map((event) => (
                <li key={event.id} className="border-b border-[var(--sand)]/60 pb-2 last:border-0">
                  <p className="font-medium">{event.message ?? event.action}</p>
                  <p className="text-xs text-black/45">
                    {event.actorName ?? "System"} ·{" "}
                    {new Date(event.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ShSection>
      )}

      {copy && (
        <ShConfirmDialog
          open
          title={copy.title}
          message={copy.message}
          confirmLabel={copy.confirmLabel}
          danger={copy.danger}
          reasonLabel={copy.reasonLabel}
          reasonRequired={copy.reasonRequired}
          busy={busy}
          error={actionError}
          onConfirm={runAction}
          onCancel={() => {
            setPending(null);
            setActionError(null);
          }}
        />
      )}

      <AssignTeamRoleDialog
        open={assignTeamOpen}
        member={{
          userId: resident.userId,
          name: resident.name,
          phone: resident.phone,
          email: resident.email,
        }}
        existingRoles={resident.roles}
        onClose={() => setAssignTeamOpen(false)}
        onAssigned={onTeamAssigned}
      />
    </ShPage>
  );
}

function ContactSection({
  resident,
  onChanged,
  onMessage,
}: {
  resident: ResidentDetailDto;
  onChanged: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { client } = useAuth();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(resident.name ?? "");
  const [phone, setPhone] = useState(resident.phone ?? "");
  const [email, setEmail] = useState(resident.email ?? "");
  const [dateOfBirth, setDateOfBirth] = useState<string | null>(
    resident.dateOfBirth ?? null,
  );
  const [emergencyName, setEmergencyName] = useState(
    resident.emergencyContactName ?? "",
  );
  const [emergencyRelation, setEmergencyRelation] = useState(
    resident.emergencyContactRelation ?? "",
  );
  const [emergencyPhone, setEmergencyPhone] = useState(
    resident.emergencyContactPhone ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setName(resident.name ?? "");
    setPhone(resident.phone ?? "");
    setEmail(resident.email ?? "");
    setDateOfBirth(resident.dateOfBirth ?? null);
    setEmergencyName(resident.emergencyContactName ?? "");
    setEmergencyRelation(resident.emergencyContactRelation ?? "");
    setEmergencyPhone(resident.emergencyContactPhone ?? "");
    setError(null);
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    onMessage(null);
    try {
      await client.updateResident(resident.id, {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        dateOfBirth,
        emergencyContactName: emergencyName.trim() || null,
        emergencyContactRelation: emergencyRelation.trim() || null,
        emergencyContactPhone: emergencyPhone.trim() || null,
      });
      setEditing(false);
      onMessage("Contact details updated.");
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShSection title="Contact" testId="resident-contact">
      {!editing ? (
        <>
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="resident-contact-edit"
              onClick={startEdit}
            >
              Edit
            </button>
          </div>
          <ShDetailGrid>
            <ShDetailItem label="Phone">{resident.phone ?? "—"}</ShDetailItem>
            <ShDetailItem label="Email">{resident.email ?? "—"}</ShDetailItem>
            <ShDetailItem label="Date of birth">
              {formatDateOfBirth(resident.dateOfBirth)}
            </ShDetailItem>
            <ShDetailItem label="Emergency contact">
              {resident.emergencyContactName ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Relationship">
              {resident.emergencyContactRelation ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Emergency phone">
              {resident.emergencyContactPhone ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Vehicle">{resident.vehicleNumber ?? "—"}</ShDetailItem>
          </ShDetailGrid>
        </>
      ) : (
        <form className="space-y-3" onSubmit={save} data-testid="resident-contact-form">
          <ShFormGrid>
            <ShField label="Name" htmlFor="resident-edit-name">
              <input
                id="resident-edit-name"
                className="input"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </ShField>
            <ShField label="Phone" htmlFor="resident-edit-phone">
              <input
                id="resident-edit-phone"
                className="input"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </ShField>
            <ShField label="Email" htmlFor="resident-edit-email">
              <input
                id="resident-edit-email"
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </ShField>
            <ShDatePicker
              id="resident-edit-dob"
              value={dateOfBirth}
              onChange={setDateOfBirth}
              testId="resident-edit-dob"
            />
            <ShField label="Emergency name" htmlFor="resident-edit-em-name">
              <input
                id="resident-edit-em-name"
                className="input"
                value={emergencyName}
                onChange={(e) => setEmergencyName(e.target.value)}
              />
            </ShField>
            <ShField label="Emergency relation" htmlFor="resident-edit-em-rel">
              <input
                id="resident-edit-em-rel"
                className="input"
                value={emergencyRelation}
                onChange={(e) => setEmergencyRelation(e.target.value)}
              />
            </ShField>
            <ShField label="Emergency phone" htmlFor="resident-edit-em-phone">
              <input
                id="resident-edit-em-phone"
                className="input"
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
              />
            </ShField>
          </ShFormGrid>
          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </ShSection>
  );
}

function FlatRegistrySection({
  resident,
  onChanged,
  onMessage,
}: {
  resident: ResidentDetailDto;
  onChanged: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { client } = useAuth();
  const [editing, setEditing] = useState(false);
  const [parkings, setParkings] = useState<ParkingSlotDto[]>([]);
  const [parkingKind, setParkingKind] = useState<ParkingKind>("puzzle");
  const [parkingSlot, setParkingSlot] = useState(resident.flat?.parkingSlot ?? "");
  const [parkingSlotId, setParkingSlotId] = useState("");
  const [pngGas, setPngGas] = useState(Boolean(resident.pngGasConnection));
  const [adults, setAdults] = useState(String(resident.adultCount ?? 0));
  const [children, setChildren] = useState(String(resident.childCount ?? 0));
  const [seniors, setSeniors] = useState(String(resident.seniorCitizenCount ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setParkingSlot(resident.flat?.parkingSlot ?? "");
    setParkingSlotId("");
    setPngGas(Boolean(resident.pngGasConnection));
    setAdults(String(resident.adultCount ?? 0));
    setChildren(String(resident.childCount ?? 0));
    setSeniors(String(resident.seniorCitizenCount ?? 0));
    setError(null);
    setEditing(true);
    void client.listParkings().then((rows) => {
      setParkings(rows);
      const match = rows.find(
        (p) =>
          p.flatId === resident.flat?.id ||
          (resident.flat?.parkingSlot &&
            p.slotNumber === resident.flat.parkingSlot),
      );
      if (match) {
        setParkingSlotId(match.id);
        setParkingSlot(match.slotNumber);
        setParkingKind(parkingKindOf(match));
      }
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    onMessage(null);
    try {
      await client.updateResident(resident.id, {
        pngGasConnection: pngGas,
        adultCount: Number(adults) || 0,
        childCount: Number(children) || 0,
        seniorCitizenCount: Number(seniors) || 0,
        parkingSlot: parkingSlot || null,
        parkingSlotId: parkingSlotId || null,
      });
      setEditing(false);
      onMessage("Flat details updated.");
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShSection title="Society & flat" testId="resident-flat">
      {!editing ? (
        <>
          <div className="mb-3 flex justify-end">
            {resident.flat ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="resident-flat-edit"
                onClick={startEdit}
              >
                Edit
              </button>
            ) : null}
          </div>
          <ShDetailGrid>
            <ShDetailItem label="Society">{resident.societyName ?? "—"}</ShDetailItem>
            <ShDetailItem label="Building">
              {resident.flat?.buildingName ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Wing">{resident.flat?.wingName ?? "—"}</ShDetailItem>
            <ShDetailItem label="Flat">
              {resident.flat ? (
                <Link
                  className="text-[var(--leaf-dark)]"
                  to={`/flats/${resident.flat.id}`}
                  data-testid="resident-flat-link"
                >
                  {flatLabel(resident.flat)}
                </Link>
              ) : (
                "—"
              )}
            </ShDetailItem>
            <ShDetailItem label="Floor">{resident.flat?.floor ?? "—"}</ShDetailItem>
            <ShDetailItem label="Parking">
              {formatStoredParkingLabel(resident.flat?.parkingSlot)}
            </ShDetailItem>
            <ShDetailItem label="PNG gas">
              {resident.pngGasConnection == null
                ? "—"
                : resident.pngGasConnection
                  ? "Taken"
                  : "Not taken"}
            </ShDetailItem>
            <ShDetailItem label="Adults">{resident.adultCount ?? "—"}</ShDetailItem>
            <ShDetailItem label="Children">{resident.childCount ?? "—"}</ShDetailItem>
            <ShDetailItem label="Seniors">
              {resident.seniorCitizenCount ?? "—"}
            </ShDetailItem>
          </ShDetailGrid>
        </>
      ) : (
        <form className="space-y-3" onSubmit={save} data-testid="resident-flat-form">
          <ShFormGrid>
            {resident.flat ? (
              <AllottedParkingFields
                parkings={parkings}
                parkingKind={parkingKind}
                parkingSlot={parkingSlot}
                parkingSlotId={parkingSlotId}
                flatId={resident.flat.id}
                wing={resident.flat.wingName}
                testIdPrefix="resident-flat"
                onKindChange={(kind, slotNumber, slotId) => {
                  setParkingKind(kind);
                  setParkingSlot(slotNumber);
                  setParkingSlotId(slotId);
                }}
                onSlotChange={(slotNumber, slotId) => {
                  setParkingSlot(slotNumber);
                  setParkingSlotId(slotId);
                }}
              />
            ) : null}
            <ShField label="PNG gas connection" htmlFor="resident-png">
              <select
                id="resident-png"
                className="input"
                data-testid="resident-png"
                value={pngGas ? "yes" : "no"}
                onChange={(e) => setPngGas(e.target.value === "yes")}
              >
                <option value="no">Not taken</option>
                <option value="yes">Taken</option>
              </select>
            </ShField>
            <HouseholdAgeCounts
              testIdPrefix="resident-flat"
              adultCount={adults}
              childCount={children}
              seniorCitizenCount={seniors}
              onAdultsChange={setAdults}
              onChildrenChange={setChildren}
              onSeniorsChange={setSeniors}
            />
          </ShFormGrid>
          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </ShSection>
  );
}

function VehiclesTab({
  resident,
  onChanged,
  onMessage,
}: {
  resident: ResidentDetailDto;
  onChanged: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { client } = useAuth();
  const [editing, setEditing] = useState(false);
  const [twoWheelers, setTwoWheelers] = useState<VehicleDraft[]>([]);
  const [fourWheelers, setFourWheelers] = useState<VehicleDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setTwoWheelers(draftsFromVehicles(resident.vehicles, "two_wheeler"));
    setFourWheelers(draftsFromVehicles(resident.vehicles, "four_wheeler"));
    setError(null);
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const vehicles = [
      ...toVehiclePayload("two_wheeler", twoWheelers, INCLUDED_TWO_WHEELER_PARKING, {
        keepBlank: true,
      }),
      ...toVehiclePayload("four_wheeler", fourWheelers, INCLUDED_FOUR_WHEELER_PARKING, {
        keepBlank: true,
      }),
    ];
    const quotaError = vehicleParkingQuotaMessage(vehicles);
    if (quotaError) {
      setError(quotaError);
      return;
    }
    setBusy(true);
    setError(null);
    onMessage(null);
    try {
      await client.updateResident(resident.id, { vehicles });
      setEditing(false);
      onMessage("Vehicles updated.");
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save vehicles");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShSection
      title="Vehicles"
      description="Vehicles for this flat (same list as Account). Staff edits apply immediately."
      testId="resident-vehicles"
    >
      {!editing ? (
        <>
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="resident-vehicles-edit"
              onClick={startEdit}
            >
              Edit
            </button>
          </div>
          {resident.vehicles.length === 0 ? (
            <p className="empty-state">No vehicles recorded for this flat.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {resident.vehicles.map((v, i) => (
                <li
                  key={`${v.kind}-${v.registrationNumber ?? i}`}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span className="badge">
                    {v.kind === "two_wheeler" ? "Two-wheeler" : "Four-wheeler"}
                  </span>
                  <span className="font-medium">{v.registrationNumber ?? "No number"}</span>
                  {v.parkingSlot ? (
                    <span className="text-black/45">Slot {v.parkingSlot}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <form className="space-y-3" onSubmit={(e) => void save(e)} data-testid="resident-vehicles-form">
          <ShFormGrid>
            <VehicleFields
              kind="two_wheeler"
              label="Two-wheelers"
              included={INCLUDED_TWO_WHEELER_PARKING}
              rows={twoWheelers}
              onChange={setTwoWheelers}
              testIdPrefix="resident"
              registrationOptional
            />
            <VehicleFields
              kind="four_wheeler"
              label="Four-wheelers"
              included={INCLUDED_FOUR_WHEELER_PARKING}
              rows={fourWheelers}
              onChange={setFourWheelers}
              testIdPrefix="resident"
              registrationOptional
            />
          </ShFormGrid>
          {error && (
            <p className="text-sm text-[var(--danger)]" data-testid="resident-vehicles-error">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={busy}
              data-testid="resident-vehicles-save"
            >
              {busy ? "Saving…" : "Save vehicles"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              data-testid="resident-vehicles-cancel"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </ShSection>
  );
}

function FamilyTab({
  resident,
  onChanged,
  onRemove,
}: {
  resident: ResidentDetailDto;
  onChanged: () => void;
  onRemove: (familyId: string) => void;
}) {
  const { client } = useAuth();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState<FamilyRelationship>("spouse");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetForm() {
    setEditingId(null);
    setName("");
    setRelationship("spouse");
    setPhone("");
    setEmail("");
    setDateOfBirth(null);
  }

  function startEdit(member: ResidentDetailDto["family"][number]) {
    setEditingId(member.id);
    setName(member.name);
    setRelationship(member.relationship);
    setPhone(member.phone ?? "");
    setEmail(member.email ?? "");
    setDateOfBirth(member.dateOfBirth ?? null);
    setError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      name: name.trim(),
      relationship,
      phone: phone.trim() || null,
      email: email.trim() || null,
      dateOfBirth,
    };
    try {
      if (editingId) {
        await client.updateFamilyMember(resident.id, editingId, body);
      } else {
        await client.addFamilyMember(resident.id, body);
      }
      resetForm();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShSection
      title="Family members"
      description="Named household members (no login). Include optional email and date of birth."
      testId="resident-family"
    >
      {resident.family.length === 0 ? (
        <p className="empty-state">No family members recorded.</p>
      ) : (
        <ul className="mb-3 space-y-1.5 text-sm">
          {resident.family.map((f) => (
            <li
              key={f.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--sand)]/70 p-2"
            >
              <span className="font-medium">{f.name}</span>
              <span className="badge">{RELATIONSHIP_LABELS[f.relationship]}</span>
              {f.phone && <span className="text-black/45">{f.phone}</span>}
              {f.email && <span className="text-black/45">{f.email}</span>}
              {f.dateOfBirth && (
                <span className="text-black/45">{formatDateOfBirth(f.dateOfBirth)}</span>
              )}
              {f.linkedUserId && <span className="badge badge-success">Has account</span>}
              <span className="ml-auto flex gap-1">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-testid={`family-edit-${f.id}`}
                  onClick={() => startEdit(f)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-testid={`family-remove-${f.id}`}
                  onClick={() => onRemove(f.id)}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <form className="space-y-3" onSubmit={save} data-testid="family-form">
        <p className="text-sm font-medium">
          {editingId ? "Edit family member" : "Add family member"}
        </p>
        <ShFormGrid>
          <ShField label="Name" htmlFor="family-name">
            <input
              id="family-name"
              className="input"
              value={name}
              required
              data-testid="family-name"
              onChange={(e) => setName(e.target.value)}
            />
          </ShField>
          <ShField label="Relationship" htmlFor="family-relationship">
            <select
              id="family-relationship"
              className="input"
              value={relationship}
              data-testid="family-relationship"
              onChange={(e) => setRelationship(e.target.value as FamilyRelationship)}
            >
              {Object.entries(RELATIONSHIP_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </ShField>
          <ShField label="Phone" htmlFor="family-phone">
            <input
              id="family-phone"
              className="input"
              value={phone}
              data-testid="family-phone"
              onChange={(e) => setPhone(e.target.value)}
            />
          </ShField>
          <ShField label="Email (optional)" htmlFor="family-email">
            <input
              id="family-email"
              className="input"
              type="email"
              value={email}
              data-testid="family-email"
              onChange={(e) => setEmail(e.target.value)}
            />
          </ShField>
          <ShDatePicker
            id="family-dob"
            value={dateOfBirth}
            onChange={setDateOfBirth}
            testId="family-dob"
          />
        </ShFormGrid>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-primary btn-sm"
            type="submit"
            disabled={busy}
            data-testid="family-add"
          >
            {busy ? "Saving…" : editingId ? "Save member" : "Add member"}
          </button>
          {editingId ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={resetForm}
            >
              Cancel edit
            </button>
          ) : null}
        </div>
      </form>
      {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
    </ShSection>
  );
}

function DocumentsTab({
  resident,
  onChanged,
  onReject,
  onMessage,
}: {
  resident: ResidentDetailDto;
  onChanged: () => void;
  onReject: (documentId: string) => void;
  onMessage: (message: string) => void;
}) {
  const { client } = useAuth();
  const [docType, setDocType] = useState<ResidentDocumentType>("identity");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | null) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await client.uploadResidentDocument(resident.id, file, { docType });
      onChanged();
      onMessage("Document uploaded.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function approve(documentId: string) {
    setError(null);
    try {
      await client.verifyDocument(documentId);
      onChanged();
      onMessage("Document approved.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not approve");
    }
  }

  const token = localStorage.getItem("sh_web_access") ?? "";
  const apiBase = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

  return (
    <ShSection
      title="Verification documents"
      description="Files are private — links open through an authenticated, audited download."
      testId="resident-documents"
    >
      {resident.documents.length === 0 ? (
        <p className="empty-state">No documents uploaded.</p>
      ) : (
        <ul className="mb-3 space-y-2 text-sm">
          {resident.documents.map((doc) => (
            <li
              key={doc.id}
              className="rounded-lg border border-[var(--sand)] p-2.5"
              data-testid={`document-${doc.id}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge">{DOCUMENT_TYPE_LABELS[doc.docType]}</span>
                <a
                  className="font-medium text-[var(--leaf-dark)]"
                  href={`${apiBase}${doc.downloadPath}?access_token=${encodeURIComponent(token)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {doc.fileName}
                </a>
                <span className={verificationBadgeClass(doc.status)}>
                  {VERIFICATION_STATUS_LABELS[doc.status]}
                </span>
                <div className="ml-auto flex gap-1.5">
                  {doc.status !== "approved" && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-testid={`document-approve-${doc.id}`}
                      onClick={() => approve(doc.id)}
                    >
                      Approve
                    </button>
                  )}
                  {doc.status !== "rejected" && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-testid={`document-reject-${doc.id}`}
                      onClick={() => onReject(doc.id)}
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-black/45">
                Uploaded {doc.uploadedAt.slice(0, 10)}
                {doc.verifiedByName ? ` · reviewed by ${doc.verifiedByName}` : ""}
                {doc.expiresAt ? ` · expires ${doc.expiresAt.slice(0, 10)}` : ""}
              </p>
              {doc.rejectionReason && (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  Reason: {doc.rejectionReason}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="sh-field min-w-[10rem]">
          <label className="label" htmlFor="document-type">
            Document type
          </label>
          <select
            id="document-type"
            className="input"
            value={docType}
            data-testid="document-type"
            onChange={(e) => setDocType(e.target.value as ResidentDocumentType)}
          >
            {Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <input
          type="file"
          className="text-xs"
          accept="image/*,application/pdf"
          disabled={busy}
          data-testid="document-upload"
          onChange={(e) => void upload(e.target.files?.[0] ?? null)}
        />
      </div>
      {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
    </ShSection>
  );
}
