"use client";

import * as React from "react";
import { createPortal } from "react-dom";

/**
 * The command toolbar (Design 2.0 Hybrid) has a slot for page-specific
 * controls: the dashboard puts its layout menu and Customise there. Pages
 * render <PageToolbar> anywhere in their tree; the shell owns the position.
 */
const SlotContext = React.createContext<HTMLElement | null>(null);

export function PageToolbarProvider({ slot, children }: { slot: HTMLElement | null; children: React.ReactNode }) {
  return <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>;
}

export function PageToolbar({ children }: { children: React.ReactNode }) {
  const slot = React.useContext(SlotContext);
  return slot ? createPortal(children, slot) : null;
}
