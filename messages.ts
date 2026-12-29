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
		openIn: (app: string) => `Open in ${app}`,
		defaultAppHeading: "Default app",
		alwaysOpenIn: (app: string) => `Always open in ${app}`,
		resetDefaultApp: "Use automatic default",
		defaultBadge: "Default",
		settings: "Settings",
		inbox: "Inbox",
		inboxCount: (count: number) => `Inbox (${count})`,
		resizeRail: "Resize sidebar",
	},
});
