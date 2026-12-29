// User-facing texts for anw.rail.

import { railPlugin } from "./plugin.ts";

export const messages = railPlugin.messages({
	en: {
		rail: "Navigation",
		railView: "Rail view",
		all: "All",
		apps: "Apps",
		openRail: "Open navigation",
		newItem: "New",
		emptyPlace: "Nothing here yet",
		rowActions: (name: string) => `Actions for ${name}`,
		openInMenu: "Open in",
		defaultAppHeading: "Default app",
		automaticDefault: "Automatic",
		defaultBadge: "Default",
		rename: "Rename",
		renameTitle: (name: string) => `Rename “${name}”`,
		renamePlaceholder: "Name",
		move: "Move…",
		archive: "Archive",
		delete: "Delete…",
		deleteTitle: (name: string) => `Delete “${name}”?`,
		deleteWorkspaceWarning:
			"It goes with everything in it: the places and sessions below, and every thing living there, including ones you can't see. This can't be undone.",
		deleteConfirm: "Delete",
		cancel: "Cancel",
		save: "Save",
		settings: "Settings",
		inbox: "Inbox",
		inboxCount: (count: number) => `Inbox (${count})`,
		resizeRail: "Resize sidebar",
		sortBy: "Sort by",
		sortUpdated: "Last updated",
		sortCreated: "Created",
		sortName: "Name",
		sortManual: "Manual",
		placesFirst: "Places first",
		resetManualOrder: "Reset manual order",
		dragToReorder: "Drag to reorder",
	},
});
