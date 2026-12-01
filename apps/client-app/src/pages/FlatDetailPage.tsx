import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import type {
  FlatDetailDto,
  FlatOccupancyHistoryEntryDto,
  FlatOccupantDto,
  ParkingKind,
  ParkingSlotDto,
} from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import {
  OCCUPANCY_LABELS,
  RESIDENT_STATUS_LABELS,
  RESIDENT_TYPE_LABELS,
  ShDataTable,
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
  occupancyBadgeClass,
  occupancyPeriod,
  formatStoredParkingLabel,
  parkingKindOf,
  residentStatusBadgeClass,
  verificationBadgeClass,
  type ShColumn,
} from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode } from "../app-mode";
import { AllottedParkingFields } from "../components/AllottedParkingFields";
import { HouseholdAgeCounts } from "../components/HouseholdAgeCounts";

function occupantColumns(opts?: {
  onMakeOwner?: (o: FlatOccupantDto) => void;
  makeOwnerBusyId?: string | null;
}): ShColumn<FlatOccupantDto>[] {
  const cols: ShColumn<FlatOccupantDto>[] = [
    {
      key: "name",
      header: "Name",
      render: (o) => (
        <Link
          to={`/residents/${o.residentId}`}
          className="font-medium text-[var(--leaf-dark)]"
          onClick={(e) => e.stopPropagation()}
        >
          {o.name ?? "Unnamed"}
        </Link>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (o) => (
        <span className="badge">
          {RESIDENT_TYPE_LABELS[o.residentType]}
          {o.isPrimary ? " · Primary" : ""}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (o) => (
        <span className={residentStatusBadgeClass(o.status)}>
          {RESIDENT_STATUS_LABELS[o.status]}
        </span>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      render: (o) => o.phone ?? "—",
    },
    {
      key: "period",
      header: "Period",
      render: (o) => occupancyPeriod(o.moveInDate, o.moveOutDate),
    },
  ];
  if (opts?.onMakeOwner) {
    cols.push({
      key: "actions",
      header: "Actions",
      render: (o) =>
        o.residentType === "owner" || o.status !== "active" ? (
          <span className="text-xs text-black/40">—</span>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            data-testid={`flat-make-owner-${o.residentId}`}
            disabled={opts.makeOwnerBusyId === o.residentId}
            onClick={(e) => {
              e.stopPropagation();
              opts.onMakeOwner?.(o);
            }}
          >
            {opts.makeOwnerBusyId === o.residentId ? "Saving…" : "Make owner"}
          </button>
        ),
    });
  }
  return cols;
}

export function FlatDetailPage() {
  const { id = "" } = useParams();
  const { client, user } = useAuth();
  const allowed = canUseAdminMode(user?.role);

  const [flat, setFlat] = useState<FlatDetailDto | null>(null);
  const [history, setHistory] = useState<FlatOccupancyHistoryEntryDto[]>([]);
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [makeOwnerBusyId, setMakeOwnerBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    client
      .getFlatDetail(id)
      .then(setFlat)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.body.message : "Could not load flat"),
      )
      .finally(() => setLoading(false));
  }, [client, id]);

  useEffect(() => {
    if (!allowed) return;
    load();
  }, [allowed, load]);

  useEffect(() => {
    if (!allowed || tab !== "history") return;
    client
      .listFlatHistory(id)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [client, id, tab, allowed]);

  async function makeOwner(o: FlatOccupantDto) {
    setMakeOwnerBusyId(o.residentId);
    setError(null);
    setMessage(null);
    try {
      await client.updateResident(o.residentId, {
        residentType: "owner",
        isPrimary: true,
      });
      setMessage(`${o.name ?? "Resident"} is now the flat owner.`);
      load();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.body.message : "Could not change ownership",
      );
    } finally {
      setMakeOwnerBusyId(null);
    }
  }

  const columns = useMemo(
    () =>
      occupantColumns({
        onMakeOwner: makeOwner,
        makeOwnerBusyId,
      }),
    [makeOwnerBusyId],
  );

  if (!allowed) return <Navigate to="/dashboard" replace />;
  if (loading) return <p className="p-8">Loading…</p>;
  if (error || !flat) {
    return (
      <ShPage wide>
        <ShPageHeader title="Flat" />
        <div className="empty-state" data-testid="flat-error">
          <p className="text-[var(--danger)]">{error ?? "Flat not found"}</p>
          <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={load}>
            Try again
          </button>
        </div>
      </ShPage>
    );
  }

  const activeOccupants = flat.currentOccupants.filter((o) => o.status === "active");
  const ownerRows = [
    ...(flat.primaryOwner ? [flat.primaryOwner] : []),
    ...flat.coOwners,
  ];

  return (
    <ShPage wide>
      <ShPageHeader
        title={`Flat ${flatLabel(flat)}`}
        description={
          <>
            {flat.buildingName ?? "—"}
            {flat.wingName ? ` · Wing ${flat.wingName}` : ""}
            {flat.floor != null ? ` · Floor ${flat.floor}` : ""}
          </>
        }
        actions={
          <span
            className={occupancyBadgeClass(flat.occupancyStatus)}
            data-testid="flat-occupancy-status"
          >
            {OCCUPANCY_LABELS[flat.occupancyStatus]}
          </span>
        }
      />

      <ShCountTabs
        testId="flat-tabs"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "residents", label: "Residents", count: flat.currentOccupants.length },
          {
            id: "ownership",
            label: "Ownership",
            count: ownerRows.length,
          },
          { id: "vehicles", label: "Vehicles", count: flat.vehicles.length },
          { id: "history", label: "History" },
        ]}
      />

      {message ? (
        <p className="mt-3 text-sm text-[var(--leaf)]" data-testid="flat-message">
          {message}
        </p>
      ) : null}

      {tab === "overview" && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-black/50">
            Occupancy is derived from memberships — not a toggle. Use{" "}
            <strong>Make owner</strong> on a tenant/family row (or change Resident
            type on their detail page) to move a flat from Tenant occupied to Owner
            occupied.
          </p>
          <FlatOverviewSection
            flat={flat}
            activeOccupants={activeOccupants.length}
            onChanged={load}
            onMessage={setMessage}
          />

          <ShSection
            title="Ownership"
            description="Active memberships only. Pending or suspended people appear under Residents."
            testId="flat-ownership-summary"
          >
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-black/40">
              Owners
            </p>
            <ShDataTable
              testId="flat-owners-table"
              columns={columns}
              rows={ownerRows}
              rowKey={(o) => o.residentId}
              emptyMessage="No active owner recorded."
            />

            <p className="mb-2 mt-4 text-[10px] font-semibold uppercase tracking-wide text-black/40">
              Active tenants
            </p>
            <ShDataTable
              testId="flat-tenants"
              columns={columns}
              rows={flat.tenants}
              rowKey={(o) => o.residentId}
              emptyMessage="No active tenants on this flat."
            />
          </ShSection>
        </div>
      )}

      {tab === "residents" && (
        <div className="mt-4">
          <ShSection
            title="Current occupants"
            description="Live memberships on this flat (active, pending verification, or suspended)."
            testId="flat-residents"
          >
            <ShDataTable
              testId="flat-residents-table"
              columns={[
                ...columns,
                {
                  key: "verification",
                  header: "Verification",
                  render: (o) => (
                    <span className={verificationBadgeClass(o.verificationStatus)}>
                      {VERIFICATION_STATUS_LABELS[o.verificationStatus]}
                    </span>
                  ),
                },
              ]}
              rows={flat.currentOccupants}
              rowKey={(o) => o.residentId}
              emptyMessage="This flat is vacant."
            />
          </ShSection>
        </div>
      )}

      {tab === "ownership" && (
        <div className="mt-4">
          <ShSection title="Owners" testId="flat-ownership">
            <ShDataTable
              testId="flat-ownership-table"
              columns={columns}
              rows={ownerRows}
              rowKey={(o) => o.residentId}
              emptyMessage="No owner recorded for this flat."
            />
          </ShSection>
        </div>
      )}

      {tab === "vehicles" && (
        <div className="mt-4">
          <ShSection
            title="Vehicles"
            description="Two-wheelers and four-wheelers recorded for this household."
            testId="flat-vehicles"
          >
            {flat.vehicles.length === 0 ? (
              <p className="empty-state">No vehicles recorded.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {flat.vehicles.map((v, i) => (
                  <li key={`${v.kind}-${v.registrationNumber ?? i}`} className="flex items-center gap-2">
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
          </ShSection>
        </div>
      )}

      {tab === "history" && (
        <div className="mt-4">
          <ShSection
            title="Occupancy history"
            description="Every period this flat has been occupied, newest first."
            testId="flat-history"
          >
            {history.length === 0 ? (
              <p className="empty-state">No occupancy recorded yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {history.map((entry) => (
                  <li
                    key={entry.residentId}
                    className="flex flex-wrap items-center gap-2 border-b border-[var(--sand)]/60 py-2 last:border-0"
                  >
                    <Link
                      to={`/residents/${entry.residentId}`}
                      className="font-medium text-[var(--leaf-dark)]"
                    >
                      {entry.name ?? "Unnamed"}
                    </Link>
                    <span className="badge">{RESIDENT_TYPE_LABELS[entry.residentType]}</span>
                    <span className={residentStatusBadgeClass(entry.status)}>
                      {RESIDENT_STATUS_LABELS[entry.status]}
                    </span>
                    {entry.isCurrent && <span className="badge badge-success">Current</span>}
                    <span className="ml-auto text-xs text-black/45">
                      {occupancyPeriod(entry.moveInDate, entry.moveOutDate)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ShSection>
        </div>
      )}
    </ShPage>
  );
}

function FlatOverviewSection({
  flat,
  activeOccupants,
  onChanged,
  onMessage,
}: {
  flat: FlatDetailDto;
  activeOccupants: number;
  onChanged: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { client } = useAuth();
  const [editing, setEditing] = useState(false);
  const [parkings, setParkings] = useState<ParkingSlotDto[]>([]);
  const [parkingKind, setParkingKind] = useState<ParkingKind>("puzzle");
  const [parkingSlot, setParkingSlot] = useState(flat.parkingSlot ?? "");
  const [parkingSlotId, setParkingSlotId] = useState("");
  const [floor, setFloor] = useState(flat.floor != null ? String(flat.floor) : "");
  const [pngGas, setPngGas] = useState(Boolean(flat.pngGasConnection));
  const [adults, setAdults] = useState(String(flat.adultCount));
  const [children, setChildren] = useState(String(flat.childCount));
  const [seniors, setSeniors] = useState(String(flat.seniorCitizenCount));
  const [maintenanceRupees, setMaintenanceRupees] = useState(
    flat.maintenancePaise != null ? String(flat.maintenancePaise / 100) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setParkingSlot(flat.parkingSlot ?? "");
    setParkingSlotId("");
    setFloor(flat.floor != null ? String(flat.floor) : "");
    setPngGas(Boolean(flat.pngGasConnection));
    setAdults(String(flat.adultCount));
    setChildren(String(flat.childCount));
    setSeniors(String(flat.seniorCitizenCount));
    setMaintenanceRupees(
      flat.maintenancePaise != null ? String(flat.maintenancePaise / 100) : "",
    );
    setError(null);
    setEditing(true);
    void client.listParkings().then((rows) => {
      setParkings(rows);
      const match = rows.find(
        (p) =>
          p.flatId === flat.id ||
          (flat.parkingSlot && p.slotNumber === flat.parkingSlot),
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
      const maintTrim = maintenanceRupees.trim();
      const maintenancePaise = maintTrim
        ? Math.round(Number(maintTrim) * 100)
        : null;
      if (maintTrim && (!Number.isFinite(maintenancePaise) || !maintenancePaise || maintenancePaise < 1)) {
        setError("Enter a valid monthly maintenance amount.");
        setBusy(false);
        return;
      }
      await client.updateFlatRegistry(flat.id, {
        floor: floor.trim() === "" ? null : Number(floor),
        parkingSlot: parkingSlot || null,
        parkingSlotId: parkingSlotId || null,
        pngGasConnection: pngGas,
        adultCount: Number(adults) || 0,
        childCount: Number(children) || 0,
        seniorCitizenCount: Number(seniors) || 0,
        maintenancePaise,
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

  async function createAdvance(months: 6 | 12) {
    setBusy(true);
    setError(null);
    onMessage(null);
    try {
      const bill = await client.createAdvanceMaintenance({
        flatId: flat.id,
        months,
      });
      onMessage(
        `Advance bill created for ${months} months (₹${(bill.amountPaise / 100).toFixed(0)}). Resident can pay under Bills.`,
      );
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not create advance");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShSection title="Flat" testId="flat-overview">
      {!editing ? (
        <>
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="flat-overview-edit"
              onClick={startEdit}
            >
              Edit
            </button>
          </div>
          <ShDetailGrid>
            <ShDetailItem label="Building">{flat.buildingName ?? "—"}</ShDetailItem>
            <ShDetailItem label="Wing">{flat.wingName ?? "—"}</ShDetailItem>
            <ShDetailItem label="Floor">{flat.floor ?? "—"}</ShDetailItem>
            <ShDetailItem label="Flat number">{flat.number}</ShDetailItem>
            <ShDetailItem label="Parking">
              {formatStoredParkingLabel(flat.parkingSlot)}
            </ShDetailItem>
            <ShDetailItem label="PNG gas">
              {flat.pngGasConnection ? "Taken" : "Not taken"}
            </ShDetailItem>
            <ShDetailItem label="Monthly maintenance" testId="flat-maintenance">
              {flat.maintenancePaise != null
                ? `₹${(flat.maintenancePaise / 100).toFixed(0)}`
                : "Not set"}
            </ShDetailItem>
            <ShDetailItem label="Prepaid through" testId="flat-paid-through">
              {flat.maintenancePaidThroughYm ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Occupancy" testId="flat-occupancy">
              {OCCUPANCY_LABELS[flat.occupancyStatus]}
            </ShDetailItem>
            <ShDetailItem label="Owner">{flat.primaryOwner?.name ?? "—"}</ShDetailItem>
            {flat.details?.directoryOwners ? (
              <ShDetailItem label="Directory nameplate" testId="flat-directory-owners">
                {flat.details.directoryOwners}
              </ShDetailItem>
            ) : null}
            <ShDetailItem label="Owner phone">
              {flat.primaryOwner?.phone ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Owner email">
              {flat.primaryOwner?.email ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="Emergency contact" testId="flat-emergency-contact">
              {flat.ownerEmergencyContact ?? "—"}
            </ShDetailItem>
            <ShDetailItem label="People in flat" testId="flat-household-counts">
              {flat.adultCount + flat.childCount + flat.seniorCitizenCount} total
              {" · "}
              {flat.adultCount} adult{flat.adultCount === 1 ? "" : "s"}
              {" · "}
              {flat.childCount} child{flat.childCount === 1 ? "" : "ren"}
              {" · "}
              {flat.seniorCitizenCount} senior
              {flat.seniorCitizenCount === 1 ? "" : "s"}
            </ShDetailItem>
            <ShDetailItem label="App users on flat">{activeOccupants}</ShDetailItem>
            <ShDetailItem label="Vehicles">{flat.vehicles.length}</ShDetailItem>
            <ShDetailItem label="Documents">{flat.documentCount}</ShDetailItem>
          </ShDetailGrid>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="flat-advance-6"
              disabled={busy || !flat.maintenancePaise}
              onClick={() => void createAdvance(6)}
            >
              Advance 6 months
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="flat-advance-12"
              disabled={busy || !flat.maintenancePaise}
              onClick={() => void createAdvance(12)}
            >
              Advance 12 months
            </button>
          </div>
        </>
      ) : (
        <form className="space-y-3" onSubmit={save} data-testid="flat-overview-form">
          <ShFormGrid>
            <ShField label="Floor" htmlFor="flat-edit-floor">
              <input
                id="flat-edit-floor"
                className="input"
                type="number"
                min={0}
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
              />
            </ShField>
            <AllottedParkingFields
              parkings={parkings}
              parkingKind={parkingKind}
              parkingSlot={parkingSlot}
              parkingSlotId={parkingSlotId}
              flatId={flat.id}
              testIdPrefix="flat-edit"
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
            <ShField label="PNG gas connection" htmlFor="flat-edit-png">
              <select
                id="flat-edit-png"
                className="input"
                data-testid="flat-edit-png"
                value={pngGas ? "yes" : "no"}
                onChange={(e) => setPngGas(e.target.value === "yes")}
              >
                <option value="no">Not taken</option>
                <option value="yes">Taken</option>
              </select>
            </ShField>
            <HouseholdAgeCounts
              testIdPrefix="flat-edit"
              adultCount={adults}
              childCount={children}
              seniorCitizenCount={seniors}
              onAdultsChange={setAdults}
              onChildrenChange={setChildren}
              onSeniorsChange={setSeniors}
            />
            <ShField label="Monthly maintenance (₹)" htmlFor="flat-edit-maintenance">
              <input
                id="flat-edit-maintenance"
                className="input"
                type="number"
                min={1}
                step="1"
                value={maintenanceRupees}
                onChange={(e) => setMaintenanceRupees(e.target.value)}
                placeholder="e.g. 2500"
                data-testid="flat-edit-maintenance"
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
