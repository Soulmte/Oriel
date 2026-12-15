import type { EntryDto } from "@oriel/shared";
import type { SliceContext } from "../types";

export interface DragSlice {
  /**
   * Drag bookkeeping. While a drag is in flight the browser cancels it the
   * moment the source element leaves the document, so the listing that owns
   * the source has to stay mounted even after hover-navigation moves on.
   */
  dragging: boolean;
  frozenEntries: EntryDto[] | null;
  frozenPath: string | null;
  /** Folder highlighted by an OS drag hovering over the window. */
  nativeDropPath: string | null;
  setNativeDropPath: (path: string | null) => void;
  beginDrag: () => void;
  endDrag: () => void;
}

export function createDragSlice({ set, get }: SliceContext): DragSlice {
  return {
    dragging: false,

    frozenEntries: null,

    frozenPath: null,

    nativeDropPath: null,

    beginDrag() {
      if (get().dragging) return;
      set({ dragging: true, frozenEntries: get().entries, frozenPath: get().path });
    },

    setNativeDropPath(path) {
      set({ nativeDropPath: path });
    },

    endDrag() {
      if (!get().dragging) return;
      set({ dragging: false, frozenEntries: null, frozenPath: null });
    },
  };
}
