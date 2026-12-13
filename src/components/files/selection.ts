import type { MouseEvent as ReactMouseEvent } from "react";
import type { EntryDto } from "@oriel/shared";
import { useExplorer } from "../../store/explorer";

type ClickModifiers = Pick<ReactMouseEvent, "shiftKey" | "ctrlKey" | "metaKey">;

/**
 * Shift extends the selection, Ctrl/Cmd toggles one entry, a plain click picks
 * exactly that entry. Shared by every listing that selects from the store.
 */
export function applyEntryClick(event: ClickModifiers, path: string): void {
  const state = useExplorer.getState();
  if (event.shiftKey) state.selectRange(path);
  else if (event.ctrlKey || event.metaKey) state.toggleSelect(path);
  else state.selectOnly(path);
}

/**
 * Paths a drag that starts on `entry` should carry. A drag on an unselected
 * row selects it first, exactly like Explorer.
 */
export function dragPathsFor(entry: EntryDto): string[] {
  const state = useExplorer.getState();
  const paths =
    state.selected.includes(entry.path) && state.selected.length > 0
      ? [...state.selected]
      : [entry.path];
  if (!state.selected.includes(entry.path)) state.selectOnly(entry.path);
  return paths;
}
