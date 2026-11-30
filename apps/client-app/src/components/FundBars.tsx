import { rupees } from "../lib/funds";

export function MoneyBar({
  label,
  valuePaise,
  maxPaise,
  tone = "in",
}: {
  label: string;
  valuePaise: number;
  maxPaise: number;
  tone?: "in" | "out";
}) {
  const pct =
    maxPaise > 0 ? Math.min(100, Math.round((valuePaise / maxPaise) * 100)) : 0;
  const fill =
    tone === "out" ? "bg-[var(--leaf-dark)]" : "bg-[var(--leaf)]";
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="truncate text-[var(--ink)]">{label}</span>
        <span className="shrink-0 font-medium tabular-nums">{rupees(valuePaise)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--sand)]/70">
        <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function MonthColumns({
  months,
}: {
  months: Array<{
    label: string;
    receivedPaise: number;
    reducedPaise: number;
  }>;
}) {
  const max = Math.max(
    1,
    ...months.map((m) => Math.max(m.receivedPaise, m.reducedPaise)),
  );
  return (
    <div className="grid grid-cols-6 gap-2 sm:grid-cols-12" data-testid="fund-months">
      {months.map((m) => (
        <div key={m.label} className="flex flex-col items-center gap-1">
          <div className="flex h-16 w-full items-end justify-center gap-0.5">
            <div
              className="w-1.5 rounded-t bg-[var(--leaf)]"
              style={{
                height: `${Math.max(4, Math.round((m.receivedPaise / max) * 64))}px`,
              }}
              title={`In ${rupees(m.receivedPaise)}`}
            />
            <div
              className="w-1.5 rounded-t bg-[var(--leaf-dark)]"
              style={{
                height: `${Math.max(4, Math.round((m.reducedPaise / max) * 64))}px`,
              }}
              title={`Out ${rupees(m.reducedPaise)}`}
            />
          </div>
          <span className="text-[10px] font-medium text-black/45">{m.label}</span>
        </div>
      ))}
    </div>
  );
}
