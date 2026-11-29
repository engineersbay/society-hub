import { useCallback, useEffect, useMemo, useState } from "react";
import type { FlatDto, ParkingKind, ParkingSlotDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import {
  ShDataTable,
  ShField,
  ShPage,
  ShPageHeader,
  compareParkingSlots,
  parkingSlotLabel,
  type ShColumn,
} from "@society-hub/ui";
import { useAuth } from "../auth";
import { canUseAdminMode, useAppMode } from "../app-mode";

function kindLabel(kind: ParkingKind) {
  return kind === "puzzle" ? "Puzzle" : "Open";
}

function flatOptionLabel(flat: FlatDto) {
  return flat.wingName ? `${flat.wingName} · ${flat.number}` : flat.number;
}

function AdminParkingInventory() {
  const { client } = useAuth();
  const [rows, setRows] = useState<ParkingSlotDto[] | null>(null);
  const [flats, setFlats] = useState<FlatDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flatId, setFlatId] = useState("");
  const [parkingId, setParkingId] = useState("");
  const [wingFilter, setWingFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "free" | "assigned">("all");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([client.listParkings(), client.listFlats()])
      .then(([parkings, flatRows]) => {
        setRows(parkings);
        const sorted = [...flatRows].sort((a, b) => {
          const w = (a.wingName ?? "").localeCompare(b.wingName ?? "", undefined, {
            numeric: true,
          });
          if (w !== 0) return w;
          return a.number.localeCompare(b.number, undefined, { numeric: true });
        });
        setFlats(sorted);
      })
      .catch((err) => {
        setRows([]);
        setFlats([]);
        setError(err instanceof ApiClientError ? err.body.message : "Could not load parking");
      })
      .finally(() => setLoading(false));
  }, [client]);

  useEffect(() => {
    load();
  }, [load]);

  const freeLots = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => !r.flatId)
        .slice()
        .sort(compareParkingSlots),
    [rows],
  );

  const wings = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows ?? []) {
      if (r.kind === "puzzle" && r.wing?.trim()) set.add(r.wing.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [rows]);

  const visibleRows = useMemo(() => {
    return (rows ?? [])
      .filter((r) => {
        if (wingFilter && (r.wing ?? "").trim() !== wingFilter) return false;
        if (statusFilter === "free" && r.flatId) return false;
        if (statusFilter === "assigned" && !r.flatId) return false;
        return true;
      })
      .slice()
      .sort(compareParkingSlots);
  }, [rows, wingFilter, statusFilter]);

  async function assignSelected() {
    if (!flatId) {
      setError("Choose a flat to assign");
      return;
    }
    if (!parkingId) {
      setError("Choose a parking lot to assign");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.assignParking(parkingId, flatId);
      setParkingId("");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Assign failed");
    } finally {
      setBusy(false);
    }
  }

  async function assignToSelectedFlat(id: string) {
    if (!flatId) {
      setError("Choose a flat above, then Assign");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.assignParking(id, flatId);
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Assign failed");
    } finally {
      setBusy(false);
    }
  }

  async function release(id: string) {
    setBusy(true);
    setError(null);
    try {
      await client.releaseParking(id);
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Release failed");
    } finally {
      setBusy(false);
    }
  }

  const columns: ShColumn<ParkingSlotDto>[] = [
    { key: "kind", header: "Kind", render: (row) => kindLabel(row.kind) },
    { key: "wing", header: "Wing", render: (row) => row.wing ?? "—" },
    { key: "slot", header: "Slot", render: (row) => row.slotNumber },
    {
      key: "flat",
      header: "Assigned flat",
      render: (row) => row.flatNumber ?? "Free",
    },
    {
      key: "actions",
      header: "Actions",
      render: (row) =>
        row.flatId ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => release(row.id)}
            data-testid={`parking-release-${row.id}`}
          >
            Release
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy || !flatId}
            onClick={() => assignToSelectedFlat(row.id)}
            data-testid={`parking-assign-${row.id}`}
          >
            Assign
          </button>
        ),
    },
  ];

  return (
    <ShPage wide>
      <ShPageHeader
        title="Parking"
        description="Pick a flat and a free lot, then Assign. Inventory is created in Manage."
      />

      <div
        className="mb-4 grid gap-3 rounded-lg border border-black/10 bg-white p-4 sm:grid-cols-3"
        data-testid="parking-assign-form"
      >
        <ShField label="Flat" htmlFor="parking-assign-flat">
          <select
            id="parking-assign-flat"
            data-testid="parking-assign-flat"
            className="input"
            value={flatId}
            onChange={(e) => setFlatId(e.target.value)}
          >
            <option value="">Select flat…</option>
            {flats.map((f) => (
              <option key={f.id} value={f.id}>
                {flatOptionLabel(f)}
              </option>
            ))}
          </select>
        </ShField>
        <ShField label="Parking lot" htmlFor="parking-assign-lot">
          <select
            id="parking-assign-lot"
            data-testid="parking-assign-lot"
            className="input"
            value={parkingId}
            onChange={(e) => setParkingId(e.target.value)}
          >
            <option value="">Select free lot…</option>
            {freeLots.map((p) => (
              <option key={p.id} value={p.id}>
                {parkingSlotLabel(p)}
              </option>
            ))}
          </select>
        </ShField>
        <div className="flex items-end">
          <button
            type="button"
            className="btn btn-primary w-full sm:w-auto"
            data-testid="parking-assign-submit"
            disabled={busy}
            onClick={() => void assignSelected()}
          >
            Assign
          </button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-3">
        <ShField label="Wing filter" htmlFor="parking-wing-filter">
          <select
            id="parking-wing-filter"
            data-testid="parking-wing-filter"
            className="input min-w-[8rem]"
            value={wingFilter}
            onChange={(e) => setWingFilter(e.target.value)}
          >
            <option value="">All wings</option>
            {wings.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </ShField>
        <ShField label="Status" htmlFor="parking-status-filter">
          <select
            id="parking-status-filter"
            data-testid="parking-status-filter"
            className="input min-w-[8rem]"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "free" | "assigned")
            }
          >
            <option value="all">All</option>
            <option value="free">Free</option>
            <option value="assigned">Assigned</option>
          </select>
        </ShField>
      </div>

      {error && (
        <p className="mb-3 text-sm text-[var(--danger)]" data-testid="parking-error">
          {error}
        </p>
      )}
      <ShDataTable
        testId="parking-table"
        columns={columns}
        rows={loading ? null : visibleRows}
        rowKey={(row) => row.id}
        loading={loading}
        error={null}
        onRetry={load}
        emptyMessage="No parking lots yet — add them in the Manage portal."
      />
    </ShPage>
  );
}

export function ParkingPage() {
  const { client, user } = useAuth();
  const { mode } = useAppMode();
  const staffView = canUseAdminMode(user?.role) && mode === "admin";
  const [mine, setMine] = useState<ParkingSlotDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (staffView) return;
    client
      .listParkingSlots()
      .then((p) => setMine(p.items))
      .catch((err) => {
        setMine([]);
        setError(err instanceof Error ? err.message : "Failed");
      });
  }, [client, staffView]);

  if (staffView) return <AdminParkingInventory />;

  return (
    <ShPage>
      <ShPageHeader
        title="Parking"
        description="Lots assigned to your flat. Ask society staff to assign a free lot if you need one."
      />
      {error && <p className="mb-3 text-sm text-[var(--danger)]">{error}</p>}
      {mine === null ? (
        <p className="text-sm text-black/50">Loading…</p>
      ) : mine.length === 0 ? (
        <div className="empty-state" data-testid="parking-mine-empty">
          No parking lots on your flat yet.
        </div>
      ) : (
        <div className="table-wrap" data-testid="parking-mine-table">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lot</th>
                <th>Kind</th>
                <th>Vehicle</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((r) => (
                <tr key={r.id}>
                  <td>{parkingSlotLabel(r)}</td>
                  <td>{kindLabel(r.kind)}</td>
                  <td>{r.vehicleNumber ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ShPage>
  );
}
