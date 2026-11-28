import { FormEvent, useEffect, useState } from "react";
import type { ResidentVehicleKind } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { useAuth } from "../auth";

type Row = {
  id: string;
  kind: ResidentVehicleKind;
  registrationNumber: string;
  parkingSlot: string;
};

function blankRow(): Row {
  return {
    id: crypto.randomUUID(),
    kind: "four_wheeler",
    registrationNumber: "",
    parkingSlot: "",
  };
}

export function MyVehiclesPage() {
  const { client } = useAuth();
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [isOwner, setIsOwner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    client
      .getProfile()
      .then((profile) => {
        setIsOwner(profile.membership?.residentType === "owner");
        if (profile.vehicles.length) {
          setRows(
            profile.vehicles.map((vehicle) => ({
              id: crypto.randomUUID(),
              kind: vehicle.kind,
              registrationNumber: vehicle.registrationNumber ?? "",
              parkingSlot: vehicle.parkingSlot ?? "",
            })),
          );
        }
      })
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.body.message : "Could not load vehicles"),
      );
  }, [client]);

  function update(id: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const counts = { two_wheeler: 0, four_wheeler: 0 };
      const vehicles = rows
        .map((row) => {
          const index = counts[row.kind];
          counts[row.kind] += 1;
          const included = row.kind === "two_wheeler" ? 2 : 1;
          return {
            kind: row.kind,
            registrationNumber: row.registrationNumber.trim() || null,
            parkingSlot: row.parkingSlot.trim() || null,
            parkingPurchased: index >= included,
          };
        })
        .filter((row) => row.registrationNumber || row.parkingSlot);
      await client.updateProfile({ vehicles });
      setMessage("Saved. Each number plate is now a society vehicle and is allowed to enter.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Could not save vehicles");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg" data-testid="my-vehicles-page">
      <h1 className="font-display text-3xl text-[var(--leaf-dark)]">My vehicles</h1>
      <p className="mt-1 text-sm text-black/55">
        Register every vehicle that belongs to this flat. There is no limit. A saved number
        plate is allowed to enter the society. Included parking is still two bikes and one
        car; extra vehicles are marked as extra parking and are still registered.
      </p>
      {!isOwner && (
        <p className="mt-4 text-sm text-black/60" data-testid="my-vehicles-readonly">
          Only the flat owner can change this list. You can still check a vehicle number.
        </p>
      )}
      <form className="mt-5 space-y-3" onSubmit={onSubmit}>
        {rows.map((row, index) => (
          <div
            key={row.id}
            className="space-y-2 rounded-xl border border-[var(--sand)] p-3"
            data-testid={`my-vehicle-${index}`}
          >
            <div className="flex gap-2">
              <select
                className="input"
                aria-label="Vehicle type"
                value={row.kind}
                disabled={!isOwner}
                onChange={(e) =>
                  update(row.id, { kind: e.target.value as ResidentVehicleKind })
                }
              >
                <option value="four_wheeler">Car</option>
                <option value="two_wheeler">Bike</option>
              </select>
              {rows.length > 1 && isOwner && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}
                >
                  Remove
                </button>
              )}
            </div>
            <input
              className="input uppercase"
              aria-label="Registration number"
              placeholder="Registration number"
              value={row.registrationNumber}
              disabled={!isOwner}
              onChange={(e) => update(row.id, { registrationNumber: e.target.value })}
            />
            <input
              className="input"
              aria-label="Parking slot"
              placeholder="Parking slot (optional)"
              value={row.parkingSlot}
              disabled={!isOwner}
              onChange={(e) => update(row.id, { parkingSlot: e.target.value })}
            />
            {row.registrationNumber.trim() && (
              <p className="text-xs text-[var(--leaf-dark)]">Society vehicle</p>
            )}
          </div>
        ))}
        {isOwner && (
          <button
            type="button"
            className="btn btn-ghost w-full"
            data-testid="add-vehicle"
            onClick={() => setRows((current) => [...current, blankRow()])}
          >
            Add another vehicle
          </button>
        )}
        {isOwner && (
          <button className="btn btn-primary w-full" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save vehicles"}
          </button>
        )}
      </form>
      {message && <p className="mt-3 text-sm text-[var(--leaf)]">{message}</p>}
      {error && <p className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    </div>
  );
}
