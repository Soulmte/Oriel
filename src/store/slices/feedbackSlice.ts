import type { DialogState, ToastMessage, SliceContext } from "../types";

import { persistLibrary, type LibraryField } from "../persistence/library";

export interface FeedbackSlice {
  unsavedFields: LibraryField[];
  retrySave: () => void;
  dialog: DialogState;
  toasts: ToastMessage[];
  openDialog: (dialog: DialogState) => void;
  closeDialog: () => void;
  notify: (message: string) => void;
  dismissToast: (id: number) => void;
}

export function createFeedbackSlice({ set, get }: SliceContext): FeedbackSlice {
  return {
    unsavedFields: [],
    retrySave() {
      const unsavedFields = persistLibrary(get());
      set({ unsavedFields });
      get().notify(unsavedFields.length ? "保存失败，请检查存储空间或权限" : "保存成功");
    },
    dialog: null,

    toasts: [],

    openDialog(dialog) {
      set({ dialog });
    },

    closeDialog() {
      set({ dialog: null });
    },

    notify(message) {
      const id = Date.now() + Math.random();
      set((state) => ({
        // Keep the stack short: three notices is already a crowd.
        toasts: [...state.toasts.slice(-2), { id, message }],
      }));
      setTimeout(() => {
        if (get().toasts.some((item) => item.id === id)) get().dismissToast(id);
      }, 2400);
    },

    dismissToast(id) {
      set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
    },
  };
}
