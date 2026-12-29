// Pure registry composers for `anw.rail`.

import type { ComposeContext, KindName, RegistryTable, ViewId } from "@earendil-works/pi-roam/v1";
import type {
	RailAppOpener,
	RailAppOverride,
	RailCollapsedSection,
	RailModeEntry,
	RailRowAction,
	RailRowCustomizer,
} from "./contract.web.ts";

export function composeModes(
	table: RegistryTable<readonly RailModeEntry[]>,
	{ report }: ComposeContext,
): readonly RailModeEntry[] {
	return orderedByKey(table, (entry) => entry.id, report);
}

export function composeCollapsedSections(
	table: RegistryTable<readonly RailCollapsedSection[]>,
	{ report }: ComposeContext,
): readonly RailCollapsedSection[] {
	return orderedByKey(table, (entry) => entry.id, report);
}

export function composeRowActions(
	table: RegistryTable<readonly RailRowAction[]>,
	{ report }: ComposeContext,
): readonly RailRowAction[] {
	return orderedByKey(table, (entry) => entry.id, report);
}

export function composeRowCustomizers(
	table: RegistryTable<readonly RailRowCustomizer[]>,
	{ report }: ComposeContext,
): ReadonlyMap<KindName, RailRowCustomizer> {
	const byKind = new Map<KindName, { readonly entry: RailRowCustomizer; readonly plugin: string }>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const taken = byKind.get(entry.kind);
			if (taken === undefined) byKind.set(entry.kind, { entry, plugin });
			else
				report({
					message: `rail row customizer for "${entry.kind}" is contributed twice`,
					plugins: [taken.plugin, plugin],
				});
		}
	}
	return new Map([...byKind].map(([kind, { entry }]) => [kind, entry]));
}

export function composeAppOverrides(
	table: RegistryTable<readonly RailAppOverride[]>,
	{ report }: ComposeContext,
): ReadonlyMap<string, RailAppOverride> {
	const byApp = new Map<string, { readonly entry: RailAppOverride; readonly plugin: string }>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const taken = byApp.get(entry.app);
			if (taken === undefined) byApp.set(entry.app, { entry, plugin });
			else
				report({
					message: `rail app override for "${entry.app}" is contributed twice`,
					plugins: [taken.plugin, plugin],
				});
		}
	}
	return new Map([...byApp].map(([app, { entry }]) => [app, entry]));
}

export function composeAppOpeners(
	table: RegistryTable<readonly RailAppOpener[]>,
	{ report }: ComposeContext,
): ReadonlyMap<ViewId, RailAppOpener> {
	const byApp = new Map<ViewId, { readonly entry: RailAppOpener; readonly plugin: string }>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const taken = byApp.get(entry.app);
			if (taken === undefined) byApp.set(entry.app, { entry, plugin });
			else
				report({
					message: `rail app opener for "${entry.app}" is contributed twice`,
					plugins: [taken.plugin, plugin],
				});
		}
	}
	return new Map([...byApp].map(([app, { entry }]) => [app, entry]));
}

function orderedByKey<T extends { readonly order: number }>(
	table: RegistryTable<readonly T[]>,
	keyOf: (entry: T) => string,
	report: ComposeContext["report"],
): readonly T[] {
	const byKey = new Map<string, { readonly entry: T; readonly plugin: string }>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const key = keyOf(entry);
			const taken = byKey.get(key);
			if (taken === undefined) byKey.set(key, { entry, plugin });
			else report({ message: `rail entry "${key}" is contributed twice`, plugins: [taken.plugin, plugin] });
		}
	}
	return [...byKey.values()].map(({ entry }) => entry).sort((a, b) => a.order - b.order);
}
