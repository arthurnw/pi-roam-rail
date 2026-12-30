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
	return mapByKey(
		table,
		(entry) => entry.kind,
		(kind) => `rail row customizer for "${kind}" is contributed twice`,
		report,
	);
}

export function composeAppOverrides(
	table: RegistryTable<readonly RailAppOverride[]>,
	{ report }: ComposeContext,
): ReadonlyMap<string, RailAppOverride> {
	return mapByKey(
		table,
		(entry) => entry.app,
		(app) => `rail app override for "${app}" is contributed twice`,
		report,
	);
}

export function composeAppOpeners(
	table: RegistryTable<readonly RailAppOpener[]>,
	{ report }: ComposeContext,
): ReadonlyMap<ViewId, RailAppOpener> {
	return mapByKey(
		table,
		(entry) => entry.app,
		(app) => `rail app opener for "${app}" is contributed twice`,
		report,
	);
}

function mapByKey<T, K extends string>(
	table: RegistryTable<readonly T[]>,
	keyOf: (entry: T) => K,
	duplicateMessage: (key: K) => string,
	report: ComposeContext["report"],
): ReadonlyMap<K, T> {
	const byKey = new Map<K, { readonly entry: T; readonly plugin: string }>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const key = keyOf(entry);
			const taken = byKey.get(key);
			if (taken === undefined) byKey.set(key, { entry, plugin });
			else report({ message: duplicateMessage(key), plugins: [taken.plugin, plugin] });
		}
	}
	return new Map([...byKey].map(([key, { entry }]) => [key, entry]));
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
