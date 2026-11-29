/** `A - 203`, `A203`, or bare `P-1204` / `203`. */
export function parseParkingLabel(raw: string): {
  wing: string | null;
  number: string;
} {
  const trimmed = raw.trim();
  const dashed = trimmed.match(/^([A-Za-z]+)\s*[-/]\s*(.+)$/);
  if (dashed) {
    return {
      wing: dashed[1]!.toUpperCase(),
      number: dashed[2]!.trim(),
    };
  }
  const spaced = trimmed.match(/^([A-Za-z]+)\s+(\S.+)$/);
  if (spaced) {
    return {
      wing: spaced[1]!.toUpperCase(),
      number: spaced[2]!.trim(),
    };
  }
  const glued = trimmed.match(/^([A-Za-z]+)(\d[\w-]*)$/);
  if (glued) {
    return {
      wing: glued[1]!.toUpperCase(),
      number: glued[2]!.trim(),
    };
  }
  return { wing: null, number: trimmed };
}
