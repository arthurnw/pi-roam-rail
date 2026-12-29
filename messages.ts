// User-facing texts for anw.rail.

import { railPlugin } from "./plugin.ts";

export const messages = railPlugin.messages({
	en: {
		rail: "Navigation",
		railView: "Rail view",
		all: "All",
		openRail: "Open navigation",
		newItem: "New",
		emptyPlace: "Nothing here yet",
		rowActions: (name: string) => `Actions for ${name}`,
		openInMenu: "Open in",
		defaultAppHeading: "Default app",
		automaticDefault: "Automatic",
		defaultBadge: "Default",
		settings: "Settings",
		inbox: "Inbox",
		inboxCount: (count: number) => `Inbox (${count})`,
		resizeRail: "Resize sidebar",
	},
});
