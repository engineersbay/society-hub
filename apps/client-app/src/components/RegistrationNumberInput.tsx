import { useState } from "react";
import {
  registrationNumberIssue,
  sanitizeRegistrationInput,
} from "@society-hub/types";

const RULE = "Letters and numbers only. No spaces or symbols.";

export function RegistrationNumberInput({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = "MH04DE8989",
  testId,
  large = false,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  placeholder?: string;
  testId?: string;
  large?: boolean;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const issue = registrationNumberIssue(value);

  return (
    <div>
      <input
        id={id}
        className={[
          "input font-mono uppercase tracking-[0.14em] placeholder:normal-case placeholder:tracking-normal",
          large ? "py-3 text-lg" : "",
        ].join(" ")}
        data-testid={testId}
        inputMode="text"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        aria-invalid={issue ? true : undefined}
        aria-describedby={id ? `${id}-hint` : undefined}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value;
          const next = sanitizeRegistrationInput(raw);
          const removedSymbols = /[^A-Za-z0-9]/.test(raw);
          const cutShort = sanitizeRegistrationInput(raw).length < raw.replace(/[^A-Za-z0-9]/g, "").length;
          setNotice(
            cutShort
              ? "Only the first 16 letters or numbers are kept."
              : removedSymbols
                ? "Spaces and symbols were removed."
                : null,
          );
          onChange(next);
        }}
      />
      <p
        id={id ? `${id}-hint` : undefined}
        className={["mt-1 text-xs", issue ? "text-[var(--danger)]" : "text-black/45"].join(" ")}
      >
        {issue ?? notice ?? RULE}
      </p>
    </div>
  );
}
