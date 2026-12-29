// Unified workspace/project/session tree for `anw.rail`:
// - Indented project hierarchy with folder icons (FolderOpen when expanded) or custom icons
// - Expand/collapse carets on the right of foldable place names
// - Nested custom rows (e.g. Coordinators) flush-aligned with sibling sessions
// - Persistent 3-state fold state (explicitly collapsed rows stay collapsed)
// - Active highlight, status marks, and extensible row overflow menu

import { IconButton } from "@earendil-works/elanor-react";
import { type ChildRow, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CodeIcon,
	FolderIcon,
	FolderOpenIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	SettingsIcon,
	useAction,
	useKindIcon,
	useLinks,
	useMessages,
	useMessageText,
	usePopup,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, type CSSProperties, useMemo } from "react";
import { type RailRowAction, RailRowActions, type RailRowContext, RailRowCustomizers } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { useWorkspaceFolds, type WorkspaceFolds } from "./rail-state.ts";
import { SessionStatusMark } from "./status-mark.tsx";

const ROOT_READ = ["info", "children"] as const;
const CHILDREN_READ = ["children"] as const;
const SETTINGS_FACE = { kind: "settings" } as const;

export function AllWorkspacesTree({
	root = PI_WORKSPACE,
	activeWorkspace,
	activePath,
	inCoding = false,
	onNavigate,
}: {
	readonly root?: WorkspaceId;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly inCoding?: boolean;
	readonly onNavigate?: () => void;
}) {
	const hold = useWorkspace(root, ROOT_READ);
	const { folds, setFold } = useWorkspaceFolds();
	const activeAncestors = useMemo(
		() => new Set<string>(activePath.length > 1 ? activePath.slice(0, -1) : []),
		[activePath],
	);

	if (hold.kind !== "ready") return null;

	const rootId = hold.held.data.info.workspace;
	return (
		<ul className="anw-rail-tree" data-anw-rail-tree="">
			{hold.held.data.children.rows.map((row) => (
				<TreeNode
					activeAncestors={activeAncestors}
					activeWorkspace={activeWorkspace}
					depth={0}
					folds={folds}
					inCoding={inCoding}
					key={row.workspace}
					onNavigate={onNavigate}
					onSetFold={setFold}
					path={[rootId, row.workspace]}
					row={row}
				/>
			))}
		</ul>
	);
}

function TreeChildren({
	workspace,
	depth,
	path,
	activeWorkspace,
	activeAncestors,
	folds,
	inCoding,
	onSetFold,
	onNavigate,
}: {
	readonly workspace: WorkspaceId;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly inCoding: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(workspace, CHILDREN_READ);
	if (hold.kind !== "ready") return null;
	const rows = hold.held.data.children.rows;
	if (rows.length === 0) {
		return (
			<li className="anw-rail-quiet" style={{ "--rail-depth": depth } as CSSProperties}>
				{t("emptyPlace")}
			</li>
		);
	}
	return (
		<>
			{rows.map((row) => (
				<TreeNode
					activeAncestors={activeAncestors}
					activeWorkspace={activeWorkspace}
					depth={depth}
					folds={folds}
					inCoding={inCoding}
					key={row.workspace}
					onNavigate={onNavigate}
					onSetFold={onSetFold}
					path={[...path, row.workspace]}
					row={row}
				/>
			))}
		</>
	);
}

type ResolvedAction = {
	readonly id: string;
	readonly title: string;
	readonly icon?: ComponentType;
	readonly order: number;
	readonly run: () => Promise<void>;
};

function TreeNode({
	row,
	depth,
	path,
	activeWorkspace,
	activeAncestors,
	folds,
	inCoding,
	onSetFold,
	onNavigate,
}: {
	readonly row: ChildRow;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly inCoding: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onNavigate?: () => void;
}) {
	const links = useLinks();
	const customizers = useRegistry(RailRowCustomizers);
	const globalActions = useRegistry(RailRowActions);
	const codingRows = useRegistry(CodingRailRows);
	const codingActions = useRegistry(CodingRailActions);
	const iconOf = useKindIcon();

	const isSession = row.kind === SessionWorkspace.name;
	const customizer = customizers?.get(row.kind);
	const codingRow = codingRows?.get(row.kind);
	const foldable = !isSession && row.presence.kind === "present";

	// Respect explicit user fold first; otherwise expand only if kind allows auto-expanding active ancestors.
	const autoExpand = customizer?.autoExpandActive ?? true;
	const explicit = folds[row.workspace];
	const isOpen = foldable && (explicit !== undefined ? explicit : autoExpand && activeAncestors.has(row.workspace));
	const active = activeWorkspace === row.workspace;

	const rowContext: RailRowContext = useMemo(
		() => ({
			workspace: row.workspace,
			workspaceKind: row.kind,
			name: row.name,
			path,
			depth,
			open: isOpen,
			active,
		}),
		[row.workspace, row.kind, row.name, path, depth, isOpen, active],
	);

	const codingRailRow: RailRow = useMemo(
		() => ({
			kind: "workspace",
			workspace: row.workspace,
			workspaceKind: row.kind,
			name: row.name,
			path,
			presence: row.presence,
			access: row.presence.kind === "present" ? row.presence.access : undefined,
		}),
		[row, path],
	);

	const targetApp = customizer?.app ?? CodingApp;
	const href = links.href({ kind: "workspace", workspace: row.workspace }, { kind: "app", app: targetApp });

	const status =
		isSession && row.presence.kind === "present"
			? row.presence.attention === "working"
				? ("working" as const)
				: row.presence.attention === "failed"
					? ("failed" as const)
					: row.presence.attention === "needs-you"
						? ("unread" as const)
						: undefined
			: undefined;

	const CustomIcon = customizer?.icon;
	const CodingFallbackIcon = !CustomIcon && !isSession ? codingRow?.icon : undefined;
	const BaseKindIcon = !CustomIcon && !CodingFallbackIcon && !isSession ? iconOf(row.kind) : undefined;
	const ResolvedKindIcon = BaseKindIcon === FolderIcon && isOpen ? FolderOpenIcon : BaseKindIcon;
	const CustomEnd = customizer?.end;

	const rowClasses = ["anw-rail-row", customizer?.rowClass].filter(Boolean).join(" ");

	return (
		<li>
			<div
				className={rowClasses}
				data-active={active ? "true" : undefined}
				data-anw-rail-kind={row.kind}
				data-foldable={foldable ? "true" : undefined}
				style={{ "--rail-depth": depth } as CSSProperties}
			>
				<a
					aria-current={active ? "page" : undefined}
					className="anw-rail-link"
					data-active={active ? "" : undefined}
					data-coding-row={row.workspace}
					href={href}
					onClick={() => onNavigate?.()}
				>
					{CustomIcon ? (
						<span className="anw-rail-icon">
							<CustomIcon row={rowContext} />
						</span>
					) : CodingFallbackIcon ? (
						<span className="anw-rail-icon">
							<CodingFallbackIcon row={codingRailRow} />
						</span>
					) : ResolvedKindIcon ? (
						<span className="anw-rail-icon">
							<ResolvedKindIcon />
						</span>
					) : null}
					<span className="anw-rail-name">{row.name}</span>
				</a>
				{foldable ? (
					<button
						aria-expanded={isOpen}
						aria-label={row.name}
						className="anw-rail-fold"
						onClick={(event) => {
							event.stopPropagation();
							onSetFold(row.workspace, !isOpen);
						}}
						type="button"
					>
						<KeyboardArrowDownIcon />
					</button>
				) : null}
				<span className="anw-rail-end">
					{CustomEnd ? <CustomEnd row={rowContext} /> : status ? <SessionStatusMark status={status} /> : null}
					<RowOverflowMenu
						codingActions={codingActions}
						codingRailRow={codingRailRow}
						codingRowActions={codingRow?.actions}
						customizerActions={customizer?.actions}
						globalActions={globalActions}
						inCoding={inCoding}
						onNavigate={onNavigate}
						rowContext={rowContext}
					/>
				</span>
			</div>
			{isOpen ? (
				<ul className="anw-rail-tree">
					<TreeChildren
						activeAncestors={activeAncestors}
						activeWorkspace={activeWorkspace}
						depth={depth + 1}
						folds={folds}
						inCoding={inCoding}
						onNavigate={onNavigate}
						onSetFold={onSetFold}
						path={path}
						workspace={row.workspace}
					/>
				</ul>
			) : null}
		</li>
	);
}

function RowOverflowMenu({
	rowContext,
	codingRailRow,
	customizerActions,
	globalActions,
	codingRowActions,
	codingActions,
	inCoding,
	onNavigate,
}: {
	readonly rowContext: RailRowContext;
	readonly codingRailRow: RailRow;
	readonly customizerActions: readonly RailRowAction[] | undefined;
	readonly globalActions: readonly RailRowAction[] | undefined;
	readonly codingRowActions:
		| readonly {
				readonly id: string;
				readonly title: RailRowAction["title"];
				readonly icon?: ComponentType;
				readonly order: number;
				readonly appliesTo?: (row: RailRow) => boolean;
				readonly run: (
					row: RailRow,
					ctx: Parameters<RailRowAction["run"]>[1],
					links: Parameters<RailRowAction["run"]>[2],
				) => Promise<void>;
		  }[]
		| undefined;
	readonly codingActions:
		| readonly {
				readonly id: string;
				readonly title: RailRowAction["title"];
				readonly icon?: ComponentType;
				readonly order: number;
				readonly appliesTo?: (row: RailRow) => boolean;
				readonly run: (
					row: RailRow,
					ctx: Parameters<RailRowAction["run"]>[1],
					links: Parameters<RailRowAction["run"]>[2],
				) => Promise<void>;
		  }[]
		| undefined;
	readonly inCoding: boolean;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const { overlap } = useAction();
	const popup = usePopup();

	const items = useMemo((): readonly ResolvedAction[] => {
		const seen = new Set<string>();
		const list: ResolvedAction[] = [];

		const addRailAction = (action: RailRowAction) => {
			if (seen.has(action.id)) return;
			if (action.appliesTo && !action.appliesTo(rowContext)) return;
			seen.add(action.id);
			list.push({
				id: action.id,
				title: text(action.title),
				icon: action.icon,
				order: action.order,
				run: async () => {
					await overlap((ctx) => action.run(rowContext, ctx, links));
				},
			});
		};

		for (const action of customizerActions ?? []) addRailAction(action);
		for (const action of globalActions ?? []) addRailAction(action);

		const addCodingAction = (action: NonNullable<typeof codingActions>[number]) => {
			if (seen.has(action.id)) return;
			if (action.appliesTo && !action.appliesTo(codingRailRow)) return;
			seen.add(action.id);
			list.push({
				id: action.id,
				title: text(action.title),
				icon: action.icon,
				order: action.order,
				run: async () => {
					await overlap((ctx) => action.run(codingRailRow, ctx, links));
				},
			});
		};

		for (const action of codingRowActions ?? []) addCodingAction(action);
		for (const action of codingActions ?? []) addCodingAction(action);

		if (!inCoding) {
			list.push({
				id: "anw.rail.open-coding",
				title: t("openInCoding"),
				icon: CodeIcon,
				order: 85,
				run: async () => {
					onNavigate?.();
					links.open({ kind: "workspace", workspace: rowContext.workspace }, { kind: "app", app: CodingApp });
				},
			});
		}

		list.push({
			id: "anw.rail.settings",
			title: t("settings"),
			icon: SettingsIcon,
			order: 90,
			run: async () => {
				onNavigate?.();
				links.open({ kind: "workspace", workspace: rowContext.workspace }, SETTINGS_FACE);
			},
		});

		return list.sort((a, b) => a.order - b.order);
	}, [
		codingActions,
		codingRailRow,
		codingRowActions,
		customizerActions,
		globalActions,
		inCoding,
		links,
		onNavigate,
		overlap,
		rowContext,
		t,
		text,
	]);

	if (items.length === 0) return null;

	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("rowActions", rowContext.name)}
						className="anw-rail-more"
						data-anw-rail-more=""
						density="compact"
						hierarchy="tertiary"
						onClick={(event) => event.stopPropagation()}
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className="anw-rail-menu">
						{items.map((item) => {
							const Icon = item.icon;
							return (
								<Menu.Item
									key={item.id}
									onClick={() => {
										void item.run();
									}}
								>
									<span className="anw-rail-menu-item">
										{Icon ? (
											<span className="anw-rail-menu-icon">
												<Icon />
											</span>
										) : null}
										<span>{item.title}</span>
									</span>
								</Menu.Item>
							);
						})}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
