/**
 * Error sanitisation for logs. Database errors can embed the SQL parameters
 * (Drizzle: "Failed query: … params: …") and Postgres messages can quote the
 * offending value ('invalid input syntax for type date: "…"'). Neither may
 * reach the logs, because they can contain journal text, amounts or emails.
 */
export function sanitizeError(err: unknown): { name: string; code?: string; message: string } {
  const outer = (err ?? {}) as { name?: string; code?: string; message?: string; cause?: unknown };
  // Drizzle wraps the driver error in `cause`; prefer the root cause's code and message.
  const root = (outer.cause && typeof outer.cause === "object" ? outer.cause : outer) as {
    name?: string;
    code?: string;
    message?: string;
  };
  let message = String(root.message ?? outer.message ?? err ?? "");
  message = message
    .replace(/params:[\s\S]*$/i, "[params redacted]")
    .replace(/Failed query:[\s\S]*?(\[params redacted\]|$)/i, "Failed query $1")
    .replace(/"[^"]*"/g, '"…"')
    .replace(/'[^']*'/g, "'…'")
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[email]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return { name: String(root.name ?? outer.name ?? "Error"), code: root.code ?? outer.code, message };
}
