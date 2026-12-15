import { create } from "zustand";
import { persistLibrary } from "./persistence/library";
import { ExplorerRuntime } from "./runtime";
import type { ExplorerState } from "./types";
import { createNavigationSlice } from "./slices/navigationSlice";
import { createTabsSlice } from "./slices/tabsSlice";
import { createPreferencesSlice } from "./slices/preferencesSlice";
import { createRoutesSlice } from "./slices/routesSlice";
import { createDrivesSlice } from "./slices/drivesSlice";
import { createRecycleSlice } from "./slices/recycleSlice";
import { createTagsSlice } from "./slices/tagsSlice";
import { createSelectionSlice } from "./slices/selectionSlice";
import { createArchivesSlice } from "./slices/archivesSlice";
import { createEntrySlice } from "./slices/entrySlice";
import { createSearchSlice } from "./slices/searchSlice";
import { createClipboardSlice } from "./slices/clipboardSlice";
import { createTransferSlice } from "./slices/transferSlice";
import { createWatcherSlice } from "./slices/watcherSlice";
import { createFilesSlice } from "./slices/filesSlice";
import { createContextMenuSlice } from "./slices/contextMenuSlice";
import { createDragSlice } from "./slices/dragSlice";
import { createMetadataSlice } from "./slices/metadataSlice";
import { createFeedbackSlice } from "./slices/feedbackSlice";

export type * from "./types";
export { TABS_KEY, RECOMMENDED_HIDDEN_SPECIALS } from "./persistence";
export { SHELL_ICON_EXTENSIONS } from "./slices/metadataSlice";

export function createExplorerStore() {
  let runtime: ExplorerRuntime;
  const store = create<ExplorerState>()((set, get) => {
    runtime = new ExplorerRuntime(set, get);
    const context = { set, get, runtime };
    return {
      ...createNavigationSlice(context),
      ...createTabsSlice(context),
      ...createPreferencesSlice(context),
      ...createRoutesSlice(context),
      ...createDrivesSlice(context),
      ...createRecycleSlice(context),
      ...createTagsSlice(context),
      ...createSelectionSlice(context),
      ...createArchivesSlice(context),
      ...createEntrySlice(context),
      ...createSearchSlice(context),
      ...createClipboardSlice(context),
      ...createTransferSlice(context),
      ...createWatcherSlice(context),
      ...createFilesSlice(context),
      ...createContextMenuSlice(context),
      ...createDragSlice(context),
      ...createMetadataSlice(context),
      ...createFeedbackSlice(context),
    };
  });
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.tagAssignments === previous.tagAssignments &&
        state.tagDefinitions === previous.tagDefinitions &&
        state.favoriteFolders === previous.favoriteFolders) return;
    const unsavedFields = persistLibrary(state, previous);
    if (unsavedFields.length || state.unsavedFields.length) store.setState({ unsavedFields });
  });
  return Object.assign(store, { dispose() { unsubscribe(); runtime.dispose(); } });
}

export const useExplorer = createExplorerStore();
if (import.meta.hot) import.meta.hot.dispose(() => useExplorer.dispose());
