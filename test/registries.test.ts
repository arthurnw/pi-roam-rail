import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComposeContext, KindName, OpensWith, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import type {
	RailAppOpener,
	RailAppOverride,
	RailCollapsedSection,
	RailModeEntry,
	RailRowAction,
	RailRowCustomizer,
} from "../contract.web.ts";
import {
	clampDesktopWidth,
	dispatchRailNewAction,
	filterVisibleChildren,
	filterWorkspaceApps,
	formatDesktopOffset,
	getArchiveOpen,
	isActiveInHiddenChild,
	MAX_DESKTOP_WIDTH,
	MIN_DESKTOP_WIDTH,
	type RailNewThingRequest,
	resolveArchivedRowPermissions,
	resolveChildInheritedOpensWith,
	resolveDefaultApp,
	resolveRailNewAction,
	resolveRowManagementPermissions,
	selectDockApps,
	setArchiveOpen,
} from "../rail-state.ts";
import {
	composeAppOpeners,
	composeAppOverrides,
	composeCollapsedSections,
	composeModes,
	composeRowActions,
	composeRowCustomizers,
} from "../registries.ts";

function makeCtx(): { ctx: ComposeContext; reports: string[] } {
	const reports: string[] = [];
	return {
		reports,
		ctx: {
			report: (entry) => reports.push(entry.message),
		} as ComposeContext,
	};
}

const dummyComponent = () => null;
const dummyMsg = { key: "test" } as unknown as RailModeEntry["label"];

describe("anw.rail registries", () => {
	it("orders modes by order and deduplicates by id", () => {
		const { ctx, reports } = makeCtx();
		const m1: RailModeEntry = { id: "b", label: dummyMsg, order: 20, component: dummyComponent };
		const m2: RailModeEntry = { id: "a", label: dummyMsg, order: 10, component: dummyComponent };
		const mDup: RailModeEntry = { id: "a", label: dummyMsg, order: 5, component: dummyComponent };

		const result = composeModes(
			[
				{ plugin: "p1", version: 1, value: [m1, m2] },
				{ plugin: "p2", version: 1, value: [mDup] },
			],
			ctx,
		);

		assert.deepEqual(
			result.map((m) => m.id),
			["a", "b"],
		);
		assert.equal(reports.length, 1);
	});

	it("maps row customizers by kind and reports duplicates", () => {
		const { ctx, reports } = makeCtx();
		const c1: RailRowCustomizer = { kind: "pi.coding.project" as KindName, autoExpandActive: true };
		const c2: RailRowCustomizer = { kind: "anw.coordinators.workspace" as KindName, autoExpandActive: false };
		const cDup: RailRowCustomizer = { kind: "pi.coding.project" as KindName, autoExpandActive: false };

		const result = composeRowCustomizers(
			[
				{ plugin: "p1", version: 1, value: [c1, c2] },
				{ plugin: "p2", version: 1, value: [cDup] },
			],
			ctx,
		);

		assert.equal(result.get("pi.coding.project" as KindName)?.autoExpandActive, true);
		assert.equal(result.get("anw.coordinators.workspace" as KindName)?.autoExpandActive, false);
		assert.equal(reports.length, 1);
	});

	it("orders global row actions by order", () => {
		const { ctx } = makeCtx();
		const a1: RailRowAction = { id: "late", title: dummyMsg, order: 80, run: async () => {} };
		const a2: RailRowAction = { id: "early", title: dummyMsg, order: 20, run: async () => {} };
		const result = composeRowActions([{ plugin: "p1", version: 1, value: [a1, a2] }], ctx);
		assert.deepEqual(
			result.map((a) => a.id),
			["early", "late"],
		);
	});

	it("maps app overrides by app id", () => {
		const { ctx, reports } = makeCtx();
		const o1: RailAppOverride = { app: "acme.app", mode: "opt-out" };
		const oDup: RailAppOverride = { app: "acme.app", mode: "custom", component: dummyComponent };
		const result = composeAppOverrides(
			[
				{ plugin: "p1", version: 1, value: [o1] },
				{ plugin: "p2", version: 1, value: [oDup] },
			],
			ctx,
		);
		assert.equal(result.get("acme.app")?.mode, "opt-out");
		assert.equal(reports.length, 1);
	});

	it("clamps desktop sidebar width within bounds", () => {
		assert.equal(clampDesktopWidth(50), MIN_DESKTOP_WIDTH);
		assert.equal(clampDesktopWidth(999), MAX_DESKTOP_WIDTH);
		assert.equal(clampDesktopWidth(300.6), 301);
	});

	it("formats desktop offset to match CSS width rules in collapsed, default, and resized states", () => {
		assert.equal(formatDesktopOffset(true, 320), "var(--anw-rail-collapsed-width)");
		assert.equal(
			formatDesktopOffset(false, undefined),
			"clamp(var(--anw-rail-min-width), var(--anw-rail-default-width), var(--anw-rail-max-width))",
		);
		assert.equal(
			formatDesktopOffset(false, 310),
			"clamp(var(--anw-rail-min-width), 310px, var(--anw-rail-max-width))",
		);
	});

	it("maps app openers by app id and reports duplicates", () => {
		const { ctx, reports } = makeCtx();
		const app = "acme.desk.app" as ViewId;
		const o1: RailAppOpener = { app, canOpen: () => true };
		const oDup: RailAppOpener = { app, canOpen: () => false };
		const result = composeAppOpeners(
			[
				{ plugin: "p1", version: 1, value: [o1] },
				{ plugin: "p2", version: 1, value: [oDup] },
			],
			ctx,
		);
		assert.equal(result.get(app)?.canOpen?.({} as never), true);
		assert.equal(reports.length, 1);
	});

	it("resolves default app by priority: userDefault > ownOpensWith > customizer > parentOpensWith > fallback", () => {
		const coding = "pi.coding.app" as ViewId;
		const coord = "anw.coordinators.app" as ViewId;
		const desk = "anw.desk.app" as ViewId;
		const uninstalled = "gone.app" as ViewId;
		const installed = new Set<ViewId>([coding, coord, desk]);
		const deskOpensWith: OpensWith = { kind: "app", app: desk };

		assert.equal(
			resolveDefaultApp({
				userDefault: coding,
				ownOpensWith: deskOpensWith,
				customizerApp: coord,
				parentOpensWith: desk,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			coding,
		);
		assert.equal(
			resolveDefaultApp({
				userDefault: uninstalled,
				ownOpensWith: deskOpensWith,
				customizerApp: coord,
				parentOpensWith: undefined,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			desk,
		);
		assert.equal(
			resolveDefaultApp({
				userDefault: undefined,
				ownOpensWith: null,
				customizerApp: coord,
				parentOpensWith: desk,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			coord,
		);
		assert.equal(
			resolveDefaultApp({
				userDefault: undefined,
				ownOpensWith: null,
				customizerApp: undefined,
				parentOpensWith: desk,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			desk,
		);
		assert.equal(
			resolveDefaultApp({
				userDefault: undefined,
				ownOpensWith: null,
				customizerApp: undefined,
				parentOpensWith: undefined,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			coding,
		);
	});

	it("stops parentOpensWith inheritance onto child rows when inheritAppToChildren is false", () => {
		const coding = "pi.coding.app" as ViewId;
		const coord = "anw.coordinators.app" as ViewId;
		const desk = "anw.desk.app" as ViewId;
		const installed = new Set<ViewId>([coding, coord, desk]);
		const deskOpensWith: OpensWith = { kind: "app", app: desk };
		const coordOpensWith: OpensWith = { kind: "app", app: coord };

		// Default (undefined / true): parent's ownOpensWith or ancestor parentOpensWith cascades to children.
		const coordChildParent = resolveChildInheritedOpensWith({
			ownOpensWith: coordOpensWith,
			parentOpensWith: undefined,
		});
		assert.equal(coordChildParent, coord);
		assert.equal(
			resolveDefaultApp({
				userDefault: undefined,
				ownOpensWith: null,
				customizerApp: undefined,
				parentOpensWith: coordChildParent,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			coord,
		);

		// inheritAppToChildren: false stops both ownOpensWith and ancestor parentOpensWith from cascading,
		// so child SessionWorkspaces (ownOpensWith: null) resolve cleanly to fallbackApp (CodingApp).
		const deskChildParent = resolveChildInheritedOpensWith({
			ownOpensWith: deskOpensWith,
			parentOpensWith: coord,
			inheritAppToChildren: false,
		});
		assert.equal(deskChildParent, undefined);
		assert.equal(
			resolveDefaultApp({
				userDefault: undefined,
				ownOpensWith: null,
				customizerApp: undefined,
				parentOpensWith: deskChildParent,
				installedAppIds: installed,
				fallbackApp: coding,
			}),
			coding,
		);
	});

	it("filters hidden child rows while preserving visible siblings", () => {
		const own = "ws-own" as WorkspaceId;
		const thread1 = "ws-t1" as WorkspaceId;
		const thread2 = "ws-t2" as WorkspaceId;
		const rows = [{ workspace: own }, { workspace: thread1 }, { workspace: thread2 }];

		assert.deepEqual(
			filterVisibleChildren(rows, new Set([own])).map((r) => r.workspace),
			[thread1, thread2],
		);
		assert.deepEqual(
			filterVisibleChildren(rows, undefined).map((r) => r.workspace),
			[own, thread1, thread2],
		);
		assert.deepEqual(filterVisibleChildren([{ workspace: own }], new Set([own])), []);
	});

	it("detects when the active workspace or path is inside a hidden child", () => {
		const root = "ws-root" as WorkspaceId;
		const coord = "ws-coord" as WorkspaceId;
		const own = "ws-own" as WorkspaceId;
		const thread = "ws-thread" as WorkspaceId;
		const hidden = new Set<WorkspaceId>([own]);

		assert.equal(isActiveInHiddenChild(hidden, own, [root, coord, own]), true);
		assert.equal(
			isActiveInHiddenChild(hidden, "ws-nested" as WorkspaceId, [root, coord, own, "ws-nested" as WorkspaceId]),
			true,
		);
		assert.equal(isActiveInHiddenChild(hidden, thread, [root, coord, thread]), false);
		assert.equal(isActiveInHiddenChild(hidden, coord, [root, coord]), false);
		assert.equal(isActiveInHiddenChild(undefined, own, [root, coord, own]), false);
	});

	it("filters out non-workspace apps (e.g. Home, Spend) while respecting explicit RailAppOpeners", () => {
		const coding = "pi.coding.app" as ViewId;
		const desk = "anw.desk.app" as ViewId;
		const coord = "anw.coordinators.app" as ViewId;
		const spend = "anw.spend.app" as ViewId;
		const home = "pi.home.app" as ViewId;
		const hidden = "pi.onboarding.app" as ViewId;
		const custom = "acme.custom.app" as ViewId;

		const apps = [
			{ id: coding, listed: true, route: {} },
			{ id: desk, listed: true, route: {} },
			{ id: coord, listed: true, route: {} },
			{ id: spend, listed: true, route: undefined },
			{ id: home, listed: true, route: undefined },
			{ id: hidden, listed: false, route: {} },
			{ id: custom, listed: true, route: undefined },
		];

		// Without openers, only listed apps with a workspace route are kept.
		assert.deepEqual(
			filterWorkspaceApps(apps, undefined, { kind: "session" }).map((a) => a.id),
			[coding, desk, coord],
		);

		// Explicit openers can opt a routeless app in or hide a routed app per-row.
		const openers = new Map<ViewId, { readonly canOpen?: (row: { kind: string }) => boolean }>([
			[custom, {}],
			[desk, { canOpen: (row) => row.kind === "desk" }],
		]);
		assert.deepEqual(
			filterWorkspaceApps(apps, openers, { kind: "session" }).map((a) => a.id),
			[coding, coord, custom],
		);
		assert.deepEqual(
			filterWorkspaceApps(apps, openers, { kind: "desk" }).map((a) => a.id),
			[coding, desk, coord, custom],
		);
	});

	it("resolves workspace/session management permissions matching pi.coding rules", () => {
		// Inert row: nothing offered even if flags were true.
		assert.deepEqual(
			resolveRowManagementPermissions({
				isPresent: false,
				isRoot: false,
				isPiKind: false,
				hasParent: true,
				ownCanRename: true,
				ownCanShare: true,
				parentCanMove: true,
			}),
			{ canRename: false, canMove: false, canArchive: false, canDelete: false },
		);

		// Root workspace (pi.pi): cannot rename, move, archive, or delete.
		assert.deepEqual(
			resolveRowManagementPermissions({
				isPresent: true,
				isRoot: true,
				isPiKind: true,
				hasParent: false,
				ownCanRename: true,
				ownCanShare: true,
				parentCanMove: true,
			}),
			{ canRename: false, canMove: false, canArchive: false, canDelete: false },
		);

		// Full permissions on a child workspace/session.
		assert.deepEqual(
			resolveRowManagementPermissions({
				isPresent: true,
				isRoot: false,
				isPiKind: false,
				hasParent: true,
				ownCanRename: true,
				ownCanShare: true,
				parentCanMove: true,
			}),
			{ canRename: true, canMove: true, canArchive: true, canDelete: true },
		);

		// Parent allows move, but reader cannot share this workspace: Archive & Delete allowed, Move denied.
		assert.deepEqual(
			resolveRowManagementPermissions({
				isPresent: true,
				isRoot: false,
				isPiKind: false,
				hasParent: true,
				ownCanRename: false,
				ownCanShare: false,
				parentCanMove: true,
			}),
			{ canRename: false, canMove: false, canArchive: true, canDelete: true },
		);

		// Own rename/share allowed, but parent denies move: only Rename allowed.
		assert.deepEqual(
			resolveRowManagementPermissions({
				isPresent: true,
				isRoot: false,
				isPiKind: false,
				hasParent: true,
				ownCanRename: true,
				ownCanShare: true,
				parentCanMove: false,
			}),
			{ canRename: true, canMove: false, canArchive: false, canDelete: false },
		);
	});

	it("orders collapsed rail sections by order and reports duplicates", () => {
		const { ctx, reports } = makeCtx();
		const sections: readonly {
			readonly plugin: string;
			readonly version: number;
			readonly value: readonly RailCollapsedSection[];
		}[] = [
			{ plugin: "plugin.b", version: 1, value: [{ id: "b", order: 50, component: dummyComponent }] },
			{
				plugin: "plugin.a",
				version: 1,
				value: [
					{ id: "a", order: 10, component: dummyComponent },
					{ id: "b", order: 20, component: dummyComponent },
				],
			},
		];
		const composed = composeCollapsedSections(sections, ctx);
		assert.deepEqual(
			composed.map((s) => s.id),
			["a", "b"],
		);
		assert.equal(reports.length, 1);
		assert.match(reports[0]!, /"b"/);
	});

	it("selects listed apps for the collapsed dock switcher while skipping Home and unlisted apps", () => {
		const coding = "pi.coding.app" as ViewId;
		const coord = "anw.coordinators.app" as ViewId;
		const desk = "anw.desk.app" as ViewId;
		const spend = "anw.spend.app" as ViewId;
		const hidden = "pi.onboarding.app" as ViewId;

		const apps = [
			{ id: HomeApp, listed: true },
			{ id: coding, listed: true },
			{ id: coord, listed: true },
			{ id: desk, listed: true },
			{ id: spend, listed: true },
			{ id: hidden, listed: false },
		];
		assert.deepEqual(
			selectDockApps(apps).map((a) => a.id),
			[coding, coord, desk, spend],
		);
	});

	it("gates archived row Restore and Delete on parent move permission", () => {
		assert.deepEqual(resolveArchivedRowPermissions({ parentCanMove: true }), {
			canRestore: true,
			canDelete: true,
		});
		assert.deepEqual(resolveArchivedRowPermissions({ parentCanMove: false }), {
			canRestore: false,
			canDelete: false,
		});
	});

	it("starts Archive collapsed by default and toggles in-memory open state", () => {
		assert.equal(getArchiveOpen(), false);
		setArchiveOpen(true);
		assert.equal(getArchiveOpen(), true);
		setArchiveOpen(false);
		assert.equal(getArchiveOpen(), false);
	});

	it("resolves rail `+` action across All, workspaceKind modes, and custom run modes", () => {
		const piWs = "ws-pi" as WorkspaceId;
		const coordKind = "anw.coordinators.workspace" as KindName;
		let ran = false;

		assert.deepEqual(resolveRailNewAction(undefined, piWs), {
			kind: "add-thing",
			request: { workspace: piWs },
		});
		assert.equal(resolveRailNewAction(undefined, undefined), undefined);
		assert.deepEqual(resolveRailNewAction({ onNew: { label: dummyMsg, workspaceKind: coordKind } }, piWs), {
			kind: "add-thing",
			request: { workspace: piWs, startKind: coordKind },
		});

		const runAction = resolveRailNewAction(
			{
				onNew: {
					label: dummyMsg,
					run: () => {
						ran = true;
					},
				},
			},
			undefined,
		);
		assert.equal(runAction?.kind, "run");
		if (runAction?.kind === "run") runAction.run();
		assert.equal(ran, true);
	});

	it("closes the drawer before opening hoisted AddThing, and preserves drawer mount for local fallback", () => {
		const piWs = "ws-pi" as WorkspaceId;
		const coordKind = "anw.coordinators.workspace" as KindName;
		const action = resolveRailNewAction({ onNew: { label: dummyMsg, workspaceKind: coordKind } }, piWs);

		// MobileRailDrawer / DesktopRailSidebar / CodingRailView hoist AddThing via onNewThing:
		// drawer closes cleanly and hoisted AddThing receives the request.
		const hoistedEvents: string[] = [];
		let hoistedReq: RailNewThingRequest | undefined;
		assert.equal(
			dispatchRailNewAction(action, {
				onNavigate: () => hoistedEvents.push("close-drawer"),
				onNewThing: (req) => {
					hoistedEvents.push("open-hoisted");
					hoistedReq = req;
				},
				onLocalNewThing: () => hoistedEvents.push("open-local"),
			}),
			true,
		);
		assert.deepEqual(hoistedEvents, ["close-drawer", "open-hoisted"]);
		assert.deepEqual(hoistedReq, { workspace: piWs, startKind: coordKind });

		// Without a hoisted onNewThing host, do not call onNavigate (which could unmount the local dialog).
		const localEvents: string[] = [];
		let localReq: RailNewThingRequest | undefined;
		assert.equal(
			dispatchRailNewAction(action, {
				onNavigate: () => localEvents.push("close-drawer"),
				onLocalNewThing: (req) => {
					localEvents.push("open-local");
					localReq = req;
				},
			}),
			true,
		);
		assert.deepEqual(localEvents, ["open-local"]);
		assert.deepEqual(localReq, { workspace: piWs, startKind: coordKind });

		// Custom `run` mode always closes the drawer and invokes `run`.
		const runEvents: string[] = [];
		const runAction = resolveRailNewAction(
			{
				onNew: {
					label: dummyMsg,
					run: () => runEvents.push("custom-run"),
				},
			},
			piWs,
		);
		assert.equal(
			dispatchRailNewAction(runAction, {
				onNavigate: () => runEvents.push("close-drawer"),
				onLocalNewThing: () => runEvents.push("open-local"),
			}),
			true,
		);
		assert.deepEqual(runEvents, ["close-drawer", "custom-run"]);
	});
});
