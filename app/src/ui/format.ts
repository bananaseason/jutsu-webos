/** "anime_fan" → "an***" */
export function maskLogin(login: string | undefined): string {
  if (!login) return "";
  return login.slice(0, 2) + "***";
}

/** minutes left from progress, e.g. durationS 1420, pct 62 → 9 */
export function minutesLeft(durationS: number, progressPct: number): number {
  return Math.max(1, Math.round((durationS * (100 - progressPct)) / 100 / 60));
}
