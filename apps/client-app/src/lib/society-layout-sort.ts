/** Sort floors high → low (typical building layout). Unset floors last. */
export function compareLayoutFloors(
  a: number | "unset",
  b: number | "unset",
): number {
  if (a === "unset" && b === "unset") return 0;
  if (a === "unset") return 1;
  if (b === "unset") return -1;
  return b - a;
}

/** Numeric-aware flat number sort (1301 before 1302, 506 before 508). */
export function compareFlatNumbers(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}
