"use client";

import { ConfirmProvider } from "@/components/ui/dialog";
import { TooltipProvider } from "@/components/ui/misc";
import { SaveProvider } from "./save-status";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={300}>
      <SaveProvider>
        <ConfirmProvider>{children}</ConfirmProvider>
      </SaveProvider>
    </TooltipProvider>
  );
}
