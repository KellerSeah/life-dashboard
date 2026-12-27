/** Product name and copy in one place. Set NEXT_PUBLIC_APP_NAME to use your own name. */
const configured = process.env.NEXT_PUBLIC_APP_NAME?.trim().slice(0, 40);

export const BRAND = {
  name: configured || "Life Dashboard",
  tagline: "Your week, tasks, habits and goals in one place.",
  description: "A private, self-hosted personal dashboard.",
} as const;
