// Shared page slots with `pi.coding` so desktop rail width, collapse state, and the 3-state things
// visibility switch stay synchronized across Coding and every non-Coding app.

import { bool, nullable, num, obj, oneOf } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const codingWeb = plugin("pi.coding");

/** Which things the rail shows (`none`, `content`, or `all`), matching `pi.coding`'s `RailThings`. */
export type RailThings = "none" | "content" | "all";

/** Shared switches payload stored in `pi.coding`'s `sidebar` page slot. */
export type RailSwitches = { readonly things: RailThings };

/** Shared with `pi.coding` (`rail-switches.ts`): single source of truth for the 3-state things toggle. */
export const CodingSidebarSwitches = codingWeb.pageSlot<RailSwitches>("sidebar", {
	initial: { things: "content" },
	stored: { version: 1, schema: obj({ things: oneOf("none", "content", "all") }) },
});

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
