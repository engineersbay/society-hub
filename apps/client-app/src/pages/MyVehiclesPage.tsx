import { FormEvent, useEffect, useState } from "react";
import type { ResidentVehicleKind } from "@society-hub/types";
import {
  registrationNumberIssue,
  sanitizeRegistrationInput,
} from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { RegistrationNumberInput } from "../components/RegistrationNumberInput";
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

function plateReady(row: Row) {
  return row.registrationNumber.length >= 4 && !registrationNumberIssue(row.registrationNumber);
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
              registrationNumber: sanitizeRegistrationInput(vehicle.registrationNumber ?? ""),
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
    setMessage(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const partial = rows.find(
      (row) => row.registrationNumber && registrationNumberIssue(row.registrationNumber),
    );
    if (partial) {
      setError("Finish each vehicle number before saving. Use at least 4 letters or numbers.");
      return;
    }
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
            registrationNumber: sanitizeRegistrationInput(row.registrationNumber) || null,
            parkingSlot: row.parkingSlot.trim() || null,
            parkingPurchased: index >= included,
          };
        })
        .filter((row) => row.registrationNumber || row.parkingSlot);
      const next = await client.updateProfile({ vehicles });
      setMessage(
        next.pendingChangeRequest
          ? "Submitted for society office approval. Plates stay unchanged until approved."
          : "Saved. Each number plate is now a society vehicle and is allowed to enter.",
      );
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
        Add every vehicle for this flat. A saved number is allowed to enter.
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
            className="rounded-2xl border border-[var(--sand)] bg-white p-4"
            data-testid={`my-vehicle-${index}`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex rounded-lg bg-[var(--mist)] p-1" role="group" aria-label="Vehicle type">
                {(
                  [
                    ["two_wheeler", "Bike"],
                    ["four_wheeler", "Car"],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!isOwner}
                    aria-pressed={row.kind === kind}
                    className={[
                      "rounded-md px-3 py-1.5 text-sm font-medium",
                      row.kind === kind
                        ? "bg-white text-[var(--leaf-dark)] shadow-sm"
                        : "text-black/50",
                    ].join(" ")}
                    onClick={() => update(row.id, { kind })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {rows.length > 1 && isOwner && (
                <button
                  type="button"
                  className="text-sm text-black/45 underline-offset-2 hover:underline"
                  onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}
                >
                  Remove
                </button>
              )}
            </div>
            <label className="label mt-3" htmlFor={`plate-${row.id}`}>
              Number plate
            </label>
            <RegistrationNumberInput
              id={`plate-${row.id}`}
              value={row.registrationNumber}
              disabled={!isOwner}
              testId={`my-vehicle-plate-${index}`}
              onChange={(registrationNumber) => update(row.id, { registrationNumber })}
            />
            <label className="label mt-3" htmlFor={`slot-${row.id}`}>
              Parking slot
              <span className="ml-1 font-normal normal-case tracking-normal text-black/40">
                optional
              </span>
            </label>
            <input
              id={`slot-${row.id}`}
              className="input"
              placeholder="D 104"
              value={row.parkingSlot}
              disabled={!isOwner}
              onChange={(e) => update(row.id, { parkingSlot: e.target.value })}
            />
            {plateReady(row) && (
              <p className="mt-3 text-xs font-medium text-[var(--leaf-dark)]">
                Society vehicle · allowed to enter
              </p>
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
      {message && (
        <p className="mt-3 text-sm text-[var(--success)]" data-testid="my-vehicles-message">
          {message}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    </div>
  );
}
