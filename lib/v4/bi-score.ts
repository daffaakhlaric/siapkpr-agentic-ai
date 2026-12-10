/** Preserve the provider's lead score; do not derive it from KOL or RAC. */
export function biCheckingScore(source: unknown): number | null {
  if (!source || typeof source !== "object") return null;
  const value = (source as { score?: unknown }).score;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
