import { FormEvent, useState } from "react";
import type { VehicleCheckDto } from "@society-hub/types";
import { registrationNumberIssue } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { RegistrationNumberInput } from "../components/RegistrationNumberInput";
import { useAuth } from "../auth";
import { canSeeVehicleOwner } from "../lib/vehicle-access";

export function CheckVehiclePage() {
  const { client, user } = useAuth();
  const reveal = canSeeVehicleOwner(user?.role);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<VehicleCheckDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const issue = registrationNumberIssue(query);
  const canCheck = query.length >= 4 && !issue;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!canCheck) {
      setError(issue ?? "Enter at least 4 letters or numbers.");
      return;
    }
    setBusy(true);
    try {
      setResult(await client.checkVehicle(query));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Check failed");
    } finally {
      setBusy(false);
    }
  }

  const allowed = result?.entry === "allowed";

  return (
    <div className="mx-auto max-w-lg" data-testid="check-vehicle-page">
      <h1 className="font-display text-3xl text-[var(--leaf-dark)]">Check vehicle</h1>
      <p className="mt-1 text-sm text-black/55">
        Type the number plate. A saved society plate is allowed to enter.
      </p>
      <form className="mt-5 space-y-3" onSubmit={onSubmit}>
        <label className="label" htmlFor="vehicle-number">
          Vehicle number
        </label>
        <RegistrationNumberInput
          id="vehicle-number"
          value={query}
          onChange={(next) => {
            setQuery(next);
            setResult(null);
            setError(null);
          }}
          testId="vehicle-number"
          large
        />
        <button
          className="btn btn-primary w-full py-3"
          type="submit"
          disabled={busy || !canCheck}
          data-testid="vehicle-check-submit"
        >
          {busy ? "Checking…" : "Check"}
        </button>
      </form>
      {error && (
        <p className="mt-4 text-sm text-[var(--danger)]" data-testid="vehicle-check-error">
          {error}
        </p>
      )}
      {result && (
        <div
          className={[
            "mt-5 rounded-2xl border px-4 py-5",
            allowed
              ? "border-[var(--success)] bg-white"
              : "border-[var(--danger)] bg-white",
          ].join(" ")}
          data-testid="vehicle-check-result"
        >
          <p className="font-mono text-2xl tracking-[0.18em] text-[var(--ink)]">{query}</p>
          <p
            className={[
              "mt-2 font-display text-2xl",
              allowed ? "text-[var(--success)]" : "text-[var(--danger)]",
            ].join(" ")}
          >
            {allowed ? "Allowed to enter" : "Not allowed to enter"}
          </p>
          <p className="mt-1 text-sm text-black/60">
            {allowed
              ? "This number is registered with the society."
              : "This number is not registered with the society."}
          </p>
          {reveal &&
            result.matches.map((match) => (
              <dl
                key={`${match.registrationNumber}-${match.flatNumber ?? ""}`}
                className="mt-4 space-y-1 text-sm"
              >
                <div>
                  <dt className="inline text-black/45">Vehicle </dt>
                  <dd className="inline font-medium">
                    {match.kind === "two_wheeler" ? "Bike" : "Car"} ·{" "}
                    {match.registrationNumber}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-black/45">Flat </dt>
                  <dd className="inline font-medium">
                    {[match.wing, match.flatNumber].filter(Boolean).join(" · ") || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-black/45">Owner </dt>
                  <dd className="inline font-medium">{match.ownerName || "—"}</dd>
                </div>
                <div>
                  <dt className="inline text-black/45">Phone </dt>
                  <dd className="inline font-medium">{match.ownerPhone || "—"}</dd>
                </div>
                <div>
                  <dt className="inline text-black/45">Parking </dt>
                  <dd className="inline font-medium">{match.parkingSlot || "—"}</dd>
                </div>
              </dl>
            ))}
        </div>
      )}
    </div>
  );
}
