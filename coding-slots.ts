// Shared page slots with `pi.coding` so desktop rail width and collapse state stay synchronized
// across Coding and every non-Coding app.

import { bool, nullable, num } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const codingWeb = plugin("pi.coding");

/** Shared with `pi.coding` (`rail-width.ts`): single source of truth for desktop rail width across all apps. */
export const CodingRailWidth = codingWeb.pageSlot<number | null>("rail-width", {
	initial: null,
	stored: { version: 1, schema: nullable(num()) },
});

/** Shared with `pi.coding` (`app-frame.tsx`): single source of truth for desktop rail collapse state across all apps. */
export const CodingSidebarCollapsed = codingWeb.pageSlot("sidebar-collapsed", {
	initial: false,
	stored: { version: 1, schema: bool() },
});
