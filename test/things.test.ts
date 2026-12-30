import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ManagedRow, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { KindGrouping } from "@earendil-works/pi-roam/v1/web";
import {
	classifyLevelThings,
	hasVisibleLevelThings,
	resolveThingManagementPermissions,
	thingDestinationOf,
} from "../rail-things.ts";

const ROOT = "ws-root" as WorkspaceId;
const PROJECT = "ws-project" as WorkspaceId;
const SESSION = "ws-session" as WorkspaceId;

const DOC_KIND = "pi.markdown-documents.document" as KindName;
const WIDGET_KIND = "pi.html-widgets.widget" as KindName;
const BOARD_KIND = "pi.canvas.board" as KindName;
const PROVIDER_KIND = "pi.providers.model-provider" as KindName;
const MCP_KIND = "pi.mcp.server" as KindName;
const AGENT_KIND = "pi.sessions.agent" as KindName;

const VIEW_KINDS = new Set<KindName>([DOC_KIND, WIDGET_KIND, BOARD_KIND]);
const OVERRIDE_KINDS = new Set<KindName>([PROVIDER_KIND]);

const KIND_TITLES: Record<string, string> = {
	[DOC_KIND]: "Document",
	[WIDGET_KIND]: "HTML widget",
	[BOARD_KIND]: "Board",
	[PROVIDER_KIND]: "Model provider",
	[MCP_KIND]: "MCP server",
	[AGENT_KIND]: "Agent",
};

const DummyIcon = () => null;

function makeGrouping(): KindGrouping {
	const groups = new Map<string, ReturnType<KindGrouping["groupOf"]>>();
	return {
		groupOf: (kind) => {
			let group = groups.get(kind);
			if (!group) {
				group = { kind: "kind", key: kind, title: KIND_TITLES[kind] ?? kind, icon: DummyIcon };
				groups.set(kind, group);
			}
			return group;
		},
		override: (kind) => OVERRIDE_KINDS.has(kind),
	};
}

function makeManagedRow(
	overrides: Omit<Partial<ManagedRow>, "thing"> & {
		readonly thing: string;
		readonly kind: KindName;
		readonly name: string;
	},
): ManagedRow {
	return {
		implements: overrides.kind,
		view: null,
		from: null,
		level: 0,
		hidden: false,
		available: true,
		letIn: true,
		fixed: false,
		kept: null,
		blocked: null,
		shares: true,
		ticks: [],
		places: true,
		...overrides,
		thing: overrides.thing as ThingId,
	};
}

const thingName = (kind: KindName, name: string) => (name === "" ? (KIND_TITLES[kind] ?? kind) : name);
const kindTitle = (kind: KindName) => KIND_TITLES[kind] ?? kind;
const hasViews = (kind: KindName) => VIEW_KINDS.has(kind);

describe("anw.rail things classification", () => {
	const sampleRows: readonly ManagedRow[] = [
		// Inherited from root (override kind - overridden by a nearer ancestor below)
		makeManagedRow({ thing: "t-prov-root", kind: PROVIDER_KIND, name: "Anthropic", from: ROOT }),
		// Inherited from a nearer parent (in effect for override kind)
		makeManagedRow({
			thing: "t-prov-parent",
			kind: PROVIDER_KIND,
			name: "OpenAI",
			from: "ws-parent" as WorkspaceId,
		}),
		// Inherited non-override config
		makeManagedRow({ thing: "t-mcp-root", kind: MCP_KIND, name: "Linear", from: ROOT }),
		// Disabled inherited config
		makeManagedRow({ thing: "t-mcp-hidden", kind: MCP_KIND, name: "Slack", from: ROOT, hidden: true }),
		// Local content things (kinds with views of their own)
		makeManagedRow({ thing: "t-doc", kind: DOC_KIND, name: "Architecture" }),
		makeManagedRow({ thing: "t-board", kind: BOARD_KIND, name: "Brainstorm" }),
		makeManagedRow({ thing: "t-widget", kind: WIDGET_KIND, name: "Metrics" }),
		// Local non-view config things
		makeManagedRow({ thing: "t-mcp-local", kind: MCP_KIND, name: "GitHub" }),
	];

	it("returns nothing in `none` mode for both places and sessions", () => {
		const grouping = makeGrouping();
		const place = classifyLevelThings({
			workspace: PROJECT,
			path: [ROOT, PROJECT],
			rows: sampleRows,
			grouping,
			level: "place",
			mode: "none",
			thingName,
			kindTitle,
			hasViews,
		});
		assert.equal(hasVisibleLevelThings(place), false);
		assert.deepEqual(place.content, []);
		assert.deepEqual(place.here, []);
		assert.deepEqual(place.above, []);
		assert.equal(place.aboveCount, 0);
		assert.deepEqual(place.hidden, []);

		const session = classifyLevelThings({
			workspace: SESSION,
			path: [ROOT, PROJECT, SESSION],
			rows: sampleRows,
			grouping,
			level: "session",
			mode: "none",
			thingName,
			kindTitle,
			hasViews,
		});
		assert.equal(hasVisibleLevelThings(session), false);
	});

	it("shows only local content things (kinds with views) in `content` mode at places, and nothing at sessions", () => {
		const grouping = makeGrouping();
		const place = classifyLevelThings({
			workspace: PROJECT,
			path: [ROOT, PROJECT],
			rows: sampleRows,
			grouping,
			level: "place",
			mode: "content",
			thingName,
			kindTitle,
			hasViews,
		});

		assert.equal(hasVisibleLevelThings(place), true);
		assert.deepEqual(
			place.content.map((row) => row.name),
			["Architecture", "Brainstorm", "Metrics"],
		);
		assert.deepEqual(place.here, []);
		assert.deepEqual(place.above, []);
		assert.equal(place.aboveCount, 0);
		assert.deepEqual(place.hidden, []);

		const session = classifyLevelThings({
			workspace: SESSION,
			path: [ROOT, PROJECT, SESSION],
			rows: sampleRows,
			grouping,
			level: "session",
			mode: "content",
			thingName,
			kindTitle,
			hasViews,
		});
		assert.equal(hasVisibleLevelThings(session), false);
	});

	it("partitions content, local config, non-overridden inherited, and hidden things in `all` mode", () => {
		const grouping = makeGrouping();
		const place = classifyLevelThings({
			workspace: PROJECT,
			path: [ROOT, PROJECT],
			rows: sampleRows,
			grouping,
			level: "place",
			mode: "all",
			thingName,
			kindTitle,
			hasViews,
		});

		assert.deepEqual(
			place.content.map((row) => row.thing),
			["t-doc", "t-board", "t-widget"],
		);
		assert.equal(place.here.length, 1);
		assert.equal(place.here[0]!.group.key, MCP_KIND);
		assert.deepEqual(
			place.here[0]!.rows.map((row) => row.name),
			["GitHub"],
		);

		// Override kind keeps only the nearer ancestor (`t-prov-parent`), dropping `t-prov-root`.
		assert.equal(place.aboveCount, 2);
		const aboveIds = place.above.flatMap((group) => group.rows.map((row) => row.thing));
		assert.deepEqual(aboveIds, ["t-prov-parent", "t-mcp-root"]);

		// Disabled things are separated into `hidden`.
		assert.deepEqual(
			place.hidden.map((row) => row.thing),
			["t-mcp-hidden"],
		);
	});

	it("lists only local non-fixed things for sessions in `all` mode", () => {
		const grouping = makeGrouping();
		const sessionRows: readonly ManagedRow[] = [
			makeManagedRow({ thing: "t-agent", kind: AGENT_KIND, name: "Agent", fixed: true }),
			makeManagedRow({ thing: "t-inherited", kind: MCP_KIND, name: "Linear", from: ROOT }),
			makeManagedRow({ thing: "t-doc", kind: DOC_KIND, name: "Notes" }),
			makeManagedRow({ thing: "t-mcp", kind: MCP_KIND, name: "Local MCP" }),
		];

		const session = classifyLevelThings({
			workspace: SESSION,
			path: [ROOT, PROJECT, SESSION],
			rows: sessionRows,
			grouping,
			level: "session",
			mode: "all",
			thingName,
			kindTitle,
			hasViews,
		});

		assert.deepEqual(
			session.content.map((row) => row.thing),
			["t-doc"],
		);
		assert.equal(session.content[0]!.inSession, true);
		assert.deepEqual(
			session.here.flatMap((group) => group.rows.map((row) => row.thing)),
			["t-mcp"],
		);
		assert.equal(session.aboveCount, 0);
		assert.deepEqual(session.hidden, []);
	});

	it("disambiguates duplicate thing names with kindTitle unless kindTitle matches the name", () => {
		const grouping = makeGrouping();
		const rows: readonly ManagedRow[] = [
			makeManagedRow({ thing: "t-1", kind: DOC_KIND, name: "Board" }),
			makeManagedRow({ thing: "t-2", kind: BOARD_KIND, name: "board" }),
			makeManagedRow({ thing: "t-3", kind: MCP_KIND, name: "Board", from: ROOT, hidden: true }),
		];

		const place = classifyLevelThings({
			workspace: PROJECT,
			path: [ROOT, PROJECT],
			rows,
			grouping,
			level: "place",
			mode: "all",
			thingName,
			kindTitle,
			hasViews,
		});

		const docRow = place.content.find((row) => row.thing === "t-1")!;
		const boardRow = place.content.find((row) => row.thing === "t-2")!;
		const hiddenRow = place.hidden[0]!;

		assert.equal(docRow.kindTitle, "Document");
		// Board's kindTitle ("Board") matches its name ("board"), so it is omitted.
		assert.equal(boardRow.kindTitle, undefined);
		// Hidden things are disambiguated in their own namespace, so a single hidden "Board" gets no kindTitle.
		assert.equal(hiddenRow.kindTitle, undefined);
	});
});

describe("anw.rail thing permissions and navigation", () => {
	it("resolves thing row menu permissions matching pi.coding rules", () => {
		const allCan = { canRename: true, canMove: true, canHide: true };

		// Local movable thing
		const local = resolveThingManagementPermissions(
			{ from: null, fixed: false, kept: false, letIn: true, shares: true, places: true, hidden: false },
			allCan,
		);
		assert.deepEqual(local, {
			canRename: true,
			canMove: true,
			canHide: false,
			canShow: false,
			canDelete: true,
		});

		// Fixed local thing cannot be moved or deleted
		const fixed = resolveThingManagementPermissions(
			{ from: null, fixed: true, kept: false, letIn: true, shares: true, places: true, hidden: false },
			allCan,
		);
		assert.equal(fixed.canRename, true);
		assert.equal(fixed.canMove, false);
		assert.equal(fixed.canDelete, false);

		// Local thing reader is not let in on cannot be moved, but can be deleted if places + move
		const notLetIn = resolveThingManagementPermissions(
			{ from: null, fixed: false, kept: false, letIn: false, shares: true, places: true, hidden: false },
			allCan,
		);
		assert.equal(notLetIn.canMove, false);
		assert.equal(notLetIn.canDelete, true);

		// Inherited visible thing can only be hidden
		const inherited = resolveThingManagementPermissions(
			{ from: ROOT, fixed: false, kept: false, letIn: true, shares: true, places: true, hidden: false },
			allCan,
		);
		assert.deepEqual(inherited, {
			canRename: false,
			canMove: false,
			canHide: true,
			canShow: false,
			canDelete: false,
		});

		// Inherited hidden thing can only be shown
		const hidden = resolveThingManagementPermissions(
			{ from: ROOT, fixed: false, kept: false, letIn: true, shares: true, places: true, hidden: true },
			allCan,
		);
		assert.deepEqual(hidden, {
			canRename: false,
			canMove: false,
			canHide: false,
			canShow: true,
			canDelete: false,
		});
	});

	it("computes navigation targets for place things, non-letIn things, and session things", () => {
		const placeLetIn = thingDestinationOf(
			{ workspace: PROJECT, thing: "t-1" as ThingId, inSession: false, letIn: true },
			false,
		);
		assert.deepEqual(placeLetIn, {
			target: { kind: "thing", workspace: PROJECT, thing: "t-1" },
			destination: undefined,
		});

		const placeNotLetIn = thingDestinationOf(
			{ workspace: PROJECT, thing: "t-2" as ThingId, inSession: false, letIn: false },
			true,
		);
		assert.deepEqual(placeNotLetIn, {
			target: { kind: "thing", workspace: PROJECT, thing: "t-2" },
			destination: { kind: "settings" },
		});

		const sessionInCoding = thingDestinationOf(
			{ workspace: SESSION, thing: "t-3" as ThingId, inSession: true, letIn: true },
			true,
		);
		assert.deepEqual(sessionInCoding, {
			target: { kind: "workspace", workspace: SESSION },
			destination: { kind: "piece", piece: ["~thing", "t-3"] },
		});

		const sessionOutsideCoding = thingDestinationOf(
			{ workspace: SESSION, thing: "t-3" as ThingId, inSession: true, letIn: true },
			false,
		);
		assert.deepEqual(sessionOutsideCoding, {
			target: { kind: "workspace", workspace: SESSION },
			destination: { kind: "app", app: CodingApp, piece: ["~thing", "t-3"] },
		});
	});
});
