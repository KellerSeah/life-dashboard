import { LayoutDashboard } from "lucide-react";
import { cn } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

/** The only place the product name and mark are rendered. Replace these with your own artwork. */
interface BrandProps {
  className?: string;
  /** Set when a parent already names the element (e.g. a link with aria-label). */
  decorative?: boolean;
}

/** Product name as text. */
export function BrandLogo({ className, decorative }: BrandProps) {
  return (
    <span aria-hidden={decorative || undefined} className={cn("inline-flex items-center whitespace-nowrap text-lg font-semibold tracking-tight", className)}>
      {BRAND.name}
    </span>
  );
}

/** Compact mark for the collapsed sidebar and phone header. */
export function BrandMark({ className, decorative }: BrandProps) {
  return (
    <span role={decorative ? undefined : "img"} aria-label={decorative ? undefined : BRAND.name} aria-hidden={decorative || undefined} className={cn("inline-flex size-6 items-center justify-center", className)}>
      <LayoutDashboard className="size-full" strokeWidth={1.75} />
    </span>
  );
}

/** Name with the tagline beneath it. */
export function BrandLockup({ className, logoClassName }: { className?: string; logoClassName?: string }) {
  return (
    <div className={cn("flex flex-col items-center", className)}>
      <BrandLogo className={logoClassName} />
      <p className="mt-2.5 text-xs text-muted-foreground">{BRAND.tagline}</p>
    </div>
  );
}
