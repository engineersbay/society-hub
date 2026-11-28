import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiClientError } from "@society-hub/sdk";
import { useAuth } from "../auth";

export function SetPinPage() {
  const { client, user, setSession } = useAuth();
  const navigate = useNavigate();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resetting = Boolean(user?.hasPin);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (pin !== confirm) {
      setError("PINs do not match.");
      return;
    }
    setBusy(true);
    try {
      await client.setPin(pin);
      if (user) {
        setSession(
          { ...user, hasPin: true },
          {
            accessToken: localStorage.getItem("sh_web_access") ?? "",
            refreshToken: localStorage.getItem("sh_web_refresh") ?? "",
            expiresIn: 900,
          },
        );
      }
      navigate("/select-society", { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-8">
      <h1 className="font-display text-2xl">{resetting ? "Reset PIN" : "Set a PIN"}</h1>
      <p className="mt-2 text-sm text-black/55">
        {resetting
          ? "Choose a new 4–6 digit PIN for quicker sign-in next time."
          : "After Google sign-in, set a 4–6 digit PIN so you can open the app again without Google every time."}
      </p>
      <form className="mt-6 space-y-4" onSubmit={onSubmit}>
        <div>
          <label className="label" htmlFor="pin">
            {resetting ? "New PIN" : "PIN"}
          </label>
          <input
            id="pin"
            className="input"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            pattern="\d{4,6}"
            minLength={4}
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="pin-confirm">
            Confirm PIN
          </label>
          <input
            id="pin-confirm"
            className="input"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            pattern="\d{4,6}"
            minLength={4}
            maxLength={6}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
          />
        </div>
        <button className="btn btn-primary w-full" type="submit" disabled={busy}>
          {busy ? "Saving…" : resetting ? "Save new PIN" : "Save PIN"}
        </button>
      </form>
      {!resetting && (
        <p className="mt-4 text-center text-sm text-black/50">
          <Link className="underline" to="/select-society">
            Skip for now
          </Link>
        </p>
      )}
      {error && <p className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    </div>
  );
}
