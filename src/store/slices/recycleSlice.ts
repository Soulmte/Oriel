import type { RecycleItemDto } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import type { SliceContext } from "../types";

export interface RecycleSlice {
  recycle: {
    items: RecycleItemDto[];
    total: number;
    loading: boolean;
    skippedDrives: string[];
  };
  loadRecycle: () => Promise<void>;
  restoreRecycle: (ids: string[]) => Promise<void>;
  purgeRecycle: (ids: string[]) => Promise<void>;
  emptyRecycle: () => Promise<void>;
}

export function createRecycleSlice({ set, get }: SliceContext): RecycleSlice {
  let recycleSeq = 0;

  return {
    recycle: { items: [], total: 0, loading: false, skippedDrives: [] },

    async loadRecycle() {
      const seq = ++recycleSeq;
      set((state) => ({ recycle: { ...state.recycle, loading: true } }));
      try {
        const response = await api.recycle();
        if (seq !== recycleSeq) return;
        set({
          recycle: {
            items: response.items,
            total: response.total,
            loading: false,
            skippedDrives: response.skippedDrives,
          },
        });
      } catch (error) {
        if (seq !== recycleSeq) return;
        set((state) => ({ recycle: { ...state.recycle, loading: false } }));
        get().notify(errorMessage(error));
      }
    },

    async restoreRecycle(ids) {
      if (ids.length === 0) return;
      try {
        const { restored, skipped } = await api.restoreRecycle(ids);
        await get().loadRecycle();
        get().notify(
          skipped.length > 0
            ? `已还原 ${restored.length} 个项目，${skipped.length} 个跳过`
            : `已还原 ${restored.length} 个项目`,
        );
        if (skipped.length > 0) {
          set({ dialog: { kind: "error", message: skipped.map((item) => item.reason).join("\n") } });
        }
        // A restored item may land in the folder the user was browsing.
        void get().refreshFromWatcher();
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async purgeRecycle(ids) {
      if (ids.length === 0) return;
      try {
        const { purged } = await api.purgeRecycle(ids);
        await get().loadRecycle();
        get().notify(`已永久删除 ${purged} 个项目`);
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async emptyRecycle() {
      try {
        const { purged, skipped } = await api.emptyRecycle();
        await get().loadRecycle();
        get().notify(
          skipped > 0 ? `已清空 ${purged} 个项目，${skipped} 个失败` : `已清空废纸篓（${purged} 个项目）`,
        );
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },
  };
}
