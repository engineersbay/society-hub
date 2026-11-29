import {
  FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ComplaintType, FlatDto } from "@society-hub/types";
import { ApiClientError } from "@society-hub/sdk";
import { useAuth } from "../auth";
import { canPickComplaintFlat, useAppMode } from "../app-mode";
import { Icon } from "../components/icons";
import { ComplaintPhotoDropzone, TYPE_LABELS, WingFlatSelect } from "@society-hub/ui";

const TYPES: ComplaintType[] = [
  "electric",
  "plumbing",
  "housekeeping",
  "security",
  "lift",
  "other",
];

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
};

function ComplaintStep({
  step,
  title,
  hint,
  children,
  testId,
}: {
  step: number;
  title: string;
  hint?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="sh-complaint-step" data-testid={testId}>
      <header className="sh-complaint-step-head">
        <span className="sh-complaint-step-num" aria-hidden>
          {step}
        </span>
        <div className="min-w-0">
          <h2 className="sh-complaint-step-title">{title}</h2>
          {hint ? <p className="sh-complaint-step-hint">{hint}</p> : null}
        </div>
      </header>
      <div className="sh-complaint-step-body">{children}</div>
    </section>
  );
}

export function NewComplaintPage() {
  const { client, user } = useAuth();
  const { mode } = useAppMode();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<ComplaintType>("plumbing");
  const [typeOtherText, setTypeOtherText] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flats, setFlats] = useState<FlatDto[]>([]);
  const [flatId, setFlatId] = useState(user?.flatId ?? "");
  const staffPicker = canPickComplaintFlat(user?.role, mode);
  const residentFlatIds = user?.flatIds?.length
    ? user.flatIds
    : user?.flatId
      ? [user.flatId]
      : [];
  const multiFlatResident = !staffPicker && residentFlatIds.length > 1;
  const linkedFlatMissing = !staffPicker && residentFlatIds.length === 0;
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const previews = useMemo(
    () =>
      files.map((f) => ({
        name: f.name,
        url: URL.createObjectURL(f),
        isImage: f.type.startsWith("image/"),
      })),
    [files],
  );

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      previews.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [previews]);

  useEffect(() => {
    if (!staffPicker && !multiFlatResident) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = await client.listFlats();
        if (cancelled) return;
        const scoped = multiFlatResident
          ? rows.filter((f) => residentFlatIds.includes(f.id))
          : rows;
        setFlats(scoped);
        setFlatId((current) => current || scoped[0]?.id || user?.flatId || "");
      } catch {
        if (!cancelled) {
          setError("Could not load flats for this society. Select a society first.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, staffPicker, multiFlatResident, residentFlatIds.join(","), user?.flatId]);

  function toggleMic() {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;
    if (!SR) {
      setError("Speech recognition not supported in this browser");
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SR();
    recognitionRef.current = rec;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-IN";
    rec.onresult = (ev) => {
      let text = "";
      for (let i = 0; i < ev.results.length; i++) {
        text += ev.results[i]![0]!.transcript;
      }
      setDescription(text);
    };
    rec.onerror = () => setListening(false);
    rec.start();
    setListening(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (linkedFlatMissing) {
        setError("Your account is not linked to a flat. Ask your society office to onboard you.");
        setBusy(false);
        return;
      }
      if ((staffPicker || multiFlatResident) && !flatId) {
        setError("Select a flat to raise this complaint");
        setBusy(false);
        return;
      }
      const created = await client.createComplaint({
        title,
        type,
        typeOtherText: type === "other" ? typeOtherText : null,
        description,
        flatId: staffPicker || multiFlatResident ? flatId : undefined,
      });
      for (const file of files) {
        await client.uploadAttachment(created.id, file);
      }
      navigate(`/complaints/${created.id}`, {
        state: { justCreated: true },
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.body.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  let step = 1;

  return (
    <div className="sh-complaint-page">
      <div>
        <Link to="/complaints" className="sh-complaint-back">
          ← Back to complaints
        </Link>
        <h1 className="sh-complaint-heading">New complaint</h1>
        <p className="mt-1 text-sm text-black/55">
          Answer each step below. You get a ticket number as soon as you submit.
        </p>
      </div>
      {!staffPicker && !multiFlatResident && user?.flatNumber && (
        <p className="sh-complaint-queue-banner" data-testid="complaint-linked-flat">
          Filing for flat <strong>{user.flatNumber}</strong>
        </p>
      )}
      {linkedFlatMissing && (
        <p className="sh-complaint-queue-banner" data-testid="complaint-no-flat">
          Your account is not linked to a flat. Ask your society office to onboard you
          before raising a complaint.
        </p>
      )}

      <form className="sh-complaint-form" onSubmit={onSubmit} data-testid="new-complaint-form">
        {(staffPicker || multiFlatResident) && (
          <ComplaintStep
            step={step++}
            title="Which flat is this about?"
            hint="Pick the wing and flat number for this issue."
            testId="complaint-step-flat"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <WingFlatSelect
                flats={flats}
                value={flatId}
                onChange={setFlatId}
                wingLabel="Wing"
                flatLabel="Flat number"
                wingHtmlFor="complaint-wing"
                flatHtmlFor="flat"
                wingTestId="complaint-wing"
                flatTestId="complaint-flat"
              />
            </div>
          </ComplaintStep>
        )}

        <ComplaintStep
          step={step++}
          title="What kind of problem is it?"
          hint="Tap one category. Choose Other if none fit."
          testId="complaint-step-type"
        >
          <div className="sh-type-chips" data-testid="complaint-type-chips">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                data-testid={`complaint-type-${t}`}
                className={[
                  "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                  type === t
                    ? "border-[var(--leaf)] bg-[var(--leaf)] text-white"
                    : "border-[var(--sand)] bg-white text-[var(--ink)]/80 hover:border-[var(--leaf)]",
                ].join(" ")}
                onClick={() => setType(t)}
              >
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>
          {type === "other" ? (
            <label className="mt-3 block" htmlFor="other">
              <span className="label">Describe the type</span>
              <input
                id="other"
                className="input"
                value={typeOtherText}
                onChange={(e) => setTypeOtherText(e.target.value)}
                placeholder="e.g. Intercom not working"
                required
              />
            </label>
          ) : null}
        </ComplaintStep>

        <ComplaintStep
          step={step++}
          title="Short title"
          hint="One line the office can scan quickly."
          testId="complaint-step-title"
        >
          <label className="block" htmlFor="title">
            <span className="sh-sr-only">Title</span>
            <input
              id="title"
              className="input"
              data-testid="complaint-title"
              placeholder="e.g. Water leakage in bathroom"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              minLength={3}
            />
          </label>
        </ComplaintStep>

        <ComplaintStep
          step={step++}
          title="Tell us more"
          hint="A few sentences help the office understand and fix it faster. You can type or use Record."
          testId="complaint-step-description"
        >
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              className={[
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                listening
                  ? "border-[var(--danger)] bg-[var(--danger)]/10 text-[var(--danger)]"
                  : "border-[var(--sand)] bg-white text-[var(--leaf-dark)] hover:border-[var(--leaf)]",
              ].join(" ")}
              data-testid="complaint-description-mic"
              aria-pressed={listening}
              aria-label={listening ? "Stop recording" : "Record description with microphone"}
              onClick={toggleMic}
            >
              <Icon name="mic" className="h-4 w-4" />
              {listening ? "Stop" : "Record"}
            </button>
          </div>
          <label className="block" htmlFor="desc">
            <span className="sh-sr-only">Description</span>
            <textarea
              id="desc"
              className="input min-h-[7rem]"
              data-testid="complaint-description"
              placeholder="What happened? Where? When did you notice it?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              minLength={3}
            />
          </label>
        </ComplaintStep>

        <ComplaintStep
          step={step++}
          title="Add photos (optional)"
          hint="Photos help the office see the issue before they visit."
          testId="complaint-step-photos"
        >
          <ComplaintPhotoDropzone
            id="files"
            testId="complaint-files"
            count={files.length}
            label=""
            onFiles={setFiles}
          />
          {previews.length > 0 && (
            <ul className="sh-complaint-photos mt-3">
              {previews.map((p) => (
                <li key={p.name} className="sh-complaint-photo">
                  {p.isImage ? (
                    <img src={p.url} alt="" />
                  ) : (
                    <p className="p-2 text-xs text-black/55">{p.name}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </ComplaintStep>

        {error && <p className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
        <button
          className="btn btn-primary sh-complaint-submit"
          disabled={busy || linkedFlatMissing || (staffPicker && !flatId)}
          type="submit"
          data-testid="complaint-submit"
        >
          {busy ? "Submitting…" : "Submit complaint"}
        </button>
      </form>
    </div>
  );
}
