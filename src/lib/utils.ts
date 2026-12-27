import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function percent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((done / total) * 100);
}

/** Result shape returned by every server action. */
export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { data?: undefined } : { data: T }))
  | { ok: false; error: string };

export function pluralize(n: number, singular: string, plural = `${singular}s`) {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** Curated palette for user-chosen colours (categories, later habits). */
export const ACCENT_COLORS = [
  { id: "clay", label: "Clay", value: "#b07a57" },
  { id: "sand", label: "Sand", value: "#c4a678" },
  { id: "moss", label: "Moss", value: "#7d8b63" },
  { id: "sage", label: "Sage", value: "#93a291" },
  { id: "slate", label: "Slate", value: "#6f7f8f" },
  { id: "dusk", label: "Dusk", value: "#8a7b9b" },
  { id: "rose", label: "Rose", value: "#b77b7b" },
  { id: "ochre", label: "Ochre", value: "#c18f3e" },
  { id: "stone", label: "Stone", value: "#8d867c" },
] as const;

export const SUPPORTED_CURRENCIES = [
  "SGD", "USD", "EUR", "GBP", "AUD", "NZD", "CAD", "MYR", "IDR", "THB",
  "PHP", "VND", "HKD", "CNY", "JPY", "KRW", "INR", "CHF",
] as const;
