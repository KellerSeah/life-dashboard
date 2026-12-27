/**
 * Opt-in server timing log for performance work. Off unless the server is
 * started with APP_PERF_LOG=1. Prints a fixed label chosen in code and a
 * duration, never a parameter, user id or other request data.
 */
const enabled = () => process.env.APP_PERF_LOG === "1";

export async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (!enabled()) return fn();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    console.info(`[perf] ${label} ${(performance.now() - start).toFixed(0)}ms`);
  }
}
