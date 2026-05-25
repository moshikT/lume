/**
 * Date utilities for Lume.
 *
 * Defaults to America/Chicago because that's the dominant timezone of clients (US loans market).
 * The artifact directory is keyed by this date so a daily run that starts at 00:00 UTC still
 * lands in the correct local-day folder.
 */
export function artifactDateForTimezone(timezone = 'America/Chicago', date = new Date()) {
  return date.toLocaleDateString('en-CA', { timeZone: timezone });
}

export function chicagoYmd(date = new Date()) {
  return artifactDateForTimezone('America/Chicago', date);
}

export function isValidYmd(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}
