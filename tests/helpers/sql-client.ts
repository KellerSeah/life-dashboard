/**
 * A tiny common interface over PGlite (offline tests) and postgres.js (tests
 * against a real Supabase database), so one RLS suite runs on both.
 */
export interface SqlClient {
  /** Run one or more statements without parameters. */
  exec(sql: string): Promise<void>;
  /** Run one parameterised statement and return its rows. */
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}
