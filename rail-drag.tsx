// Manual drag-and-drop sibling reordering controller and grip icon for `anw.rail`.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { reorderSiblings } from "./rail-sort.ts";

const DRAG_THRESHOLD_PX = 6;

export type DragPayload = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly parentId: WorkspaceId;
	readonly siblingIds: readonly WorkspaceId[];
};

export type DropTarget = {
	readonly parentId: WorkspaceId;
	readonly targetId: WorkspaceId;
	readonly edge: "before" | "after";
};

export type DragController = {
	readonly enabled: boolean;
	readonly draggingId: WorkspaceId | null;
	readonly dropTarget: DropTarget | null;
	readonly suppressClick: RefObject<boolean>;
	readonly start: (payload: DragPayload) => (event: ReactPointerEvent<HTMLElement>) => void;
};

export function useManualReorderDrag(
	enabled: boolean,
	onReorder: (parentId: WorkspaceId, orderedIds: readonly WorkspaceId[]) => void,
): { readonly controller: DragController; readonly ghost: ReactNode } {
	const [drag, setDrag] = useState<{ readonly payload: DragPayload; readonly x: number; readonly y: number } | null>(
		null,
	);
	const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
	const suppressClick = useRef(false);
	const onReorderRef = useRef(onReorder);
	onReorderRef.current = onReorder;
	const activeCleanupRef = useRef<(() => void) | null>(null);

	useEffect(() => () => activeCleanupRef.current?.(), []);

	const start = useCallback(
		(payload: DragPayload) => (down: ReactPointerEvent<HTMLElement>) => {
			if (!enabled) return;
			if (down.button !== 0 || down.pointerType === "touch") return;
			const targetEl = down.target as HTMLElement | null;
			if (targetEl?.closest("button, [data-anw-rail-more], .anw-rail-fold")) return;

			activeCleanupRef.current?.();
			suppressClick.current = false;
			const origin = { x: down.clientX, y: down.clientY };
			let started = false;
			let rafId: number | undefined;
			let latestX = origin.x;
			let latestY = origin.y;

			const findDropTarget = (x: number, y: number): DropTarget | null => {
				const element = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-rail-item]");
				if (!element) return null;
				const targetParent = element.dataset.railParent as WorkspaceId | undefined;
				const targetId = element.dataset.railItem as WorkspaceId | undefined;
				if (!targetParent || !targetId) return null;
				if (targetParent !== payload.parentId || targetId === payload.workspace) return null;
				const rect = element.getBoundingClientRect();
				const edge: "before" | "after" = y < rect.top + rect.height / 2 ? "before" : "after";
				return { parentId: targetParent, targetId, edge };
			};

			const finish = () => {
				if (rafId !== undefined) {
					cancelAnimationFrame(rafId);
					rafId = undefined;
				}
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				window.removeEventListener("pointercancel", finish);
				window.removeEventListener("keydown", onKeyDown);
				if (activeCleanupRef.current === finish) activeCleanupRef.current = null;
				setDrag(null);
				setDropTarget(null);
			};

			const move = (event: PointerEvent) => {
				latestX = event.clientX;
				latestY = event.clientY;
				if (!started && Math.hypot(latestX - origin.x, latestY - origin.y) < DRAG_THRESHOLD_PX) {
					return;
				}
				started = true;
				if (rafId !== undefined) return;
				rafId = requestAnimationFrame(() => {
					rafId = undefined;
					setDrag({ payload, x: latestX, y: latestY });
					const nextTarget = findDropTarget(latestX, latestY);
					setDropTarget((prev) => {
						if (prev === null && nextTarget === null) return prev;
						if (
							prev !== null &&
							nextTarget !== null &&
							prev.parentId === nextTarget.parentId &&
							prev.targetId === nextTarget.targetId &&
							prev.edge === nextTarget.edge
						) {
							return prev;
						}
						return nextTarget;
					});
				});
			};

			const up = (event: PointerEvent) => {
				if (started) {
					suppressClick.current = true;
					// Clear suppressClick after the click event loop tick in case pointerup occurred off-link.
					setTimeout(() => {
						suppressClick.current = false;
					}, 0);
					const target = findDropTarget(event.clientX, event.clientY);
					if (target !== null) {
						const next = reorderSiblings(payload.siblingIds, payload.workspace, target.targetId, target.edge);
						if (next !== null) onReorderRef.current(payload.parentId, next);
					}
				}
				finish();
			};

			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key === "Escape") finish();
			};

			activeCleanupRef.current = finish;
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
			window.addEventListener("pointercancel", finish);
			window.addEventListener("keydown", onKeyDown);
		},
		[enabled],
	);

	const controller: DragController = useMemo(
		() => ({
			enabled,
			draggingId: drag?.payload.workspace ?? null,
			dropTarget,
			suppressClick,
			start,
		}),
		[enabled, drag?.payload.workspace, dropTarget, start],
	);

	const ghost =
		drag !== null && typeof document !== "undefined"
			? createPortal(
					<div aria-hidden className="anw-rail-drag-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
						{drag.payload.name}
					</div>,
					document.body,
				)
			: null;

	return { controller, ghost };
}

export function DragGripIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="12" viewBox="0 0 12 12" width="12">
			<title>Drag to reorder</title>
			<circle cx="4" cy="2.5" r="1" />
			<circle cx="8" cy="2.5" r="1" />
			<circle cx="4" cy="6" r="1" />
			<circle cx="8" cy="6" r="1" />
			<circle cx="4" cy="9.5" r="1" />
			<circle cx="8" cy="9.5" r="1" />
		</svg>
	);
}
