/** Longest a single attacker-supplied value may be in one log line. */
const MAX_LOGGED_LENGTH = 120;

/**
 * Makes a client-supplied string safe to put in a log line.
 *
 * Security logs are only useful if they can be trusted and read, and a
 * value that came off the wire is neither by default. Two problems, both
 * cheap to close here:
 *
 *   - **Forged lines.** A newline inside an email field lets whoever sent
 *     it append text that looks like a separate, legitimate log entry —
 *     a fake "login succeeded" underneath their own failure, say. Every
 *     control character is collapsed to a space so one logged value
 *     stays one line.
 *   - **Unbounded length.** Nothing stops a caller submitting a
 *     megabyte-long "email". Truncating keeps one request from flooding
 *     the log it is supposed to appear in.
 *
 * The result is quoted so an empty or space-only value is still visibly
 * present in the output rather than reading as a missing field.
 */
export function logSafe(value: unknown): string {
  if (typeof value !== 'string') {
    return typeof value === 'undefined' ? '<none>' : `<${typeof value}>`;
  }

  // eslint-disable-next-line no-control-regex
  const flattened = value.replace(/[\u0000-\u001f\u007f]/g, ' ');
  const truncated =
    flattened.length > MAX_LOGGED_LENGTH
      ? `${flattened.slice(0, MAX_LOGGED_LENGTH)}…`
      : flattened;

  return `"${truncated}"`;
}
