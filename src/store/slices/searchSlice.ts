import type { EntryDto } from "@oriel/shared";
import { startSearchStream } from "../../services/searchStream";
import { newSavedSearchId, readSavedSearches, writeSavedSearches } from "../../lib/savedSearches";
import type { SavedSearch } from "../../lib/savedSearches";
import { clearFilters } from "../../lib/searchQuery";
import { composeSearchQuery, EMPTY_SEARCH_FILTERS } from "../../lib/searchFilters";
import type { SearchFilters } from "../../lib/searchFilters";
import type { SearchScope, SliceContext } from "../types";
import { readSearchScope, writeSearchScope } from "../persistence";

export interface SearchSlice {
  query: string;
  /** Free text shown in the search field; filters are kept separately. */
  searchText: string;
  /** Filters chosen from the toolbar, composed into `query` for the API. */
  searchFilters: SearchFilters;
  setSearchFilters: (filters: SearchFilters) => void;
  clearSearchFilters: () => void;
  /** Clears the free text, filters and any streamed results. */
  clearSearch: () => void;
  /** How wide search reaches: the open folder, its disk, or every drive. */
  searchScope: SearchScope;
  results: EntryDto[] | null;
  searching: boolean;
  searchTruncated: boolean;
  /** Entries visited by the current search; shown while it is still running. */
  searchScanned: number;
  /** The search stopped on its time budget instead of on its result limit. */
  searchTimedOut: boolean;
  /** The walker hit its safety cap before covering the whole scope. */
  searchScanCapped: boolean;
  /** The result list hit its size cap, or path matches overflowed. */
  searchLimitReached: boolean;
  /** Locally stored searches ("smart folders") replayed from the sidebar. */
  savedSearches: SavedSearch[];
  /** Saves the current search; an existing name is replaced. */
  saveSearch: (name: string) => boolean;
  renameSavedSearch: (id: string, name: string) => void;
  removeSavedSearch: (id: string) => void;
  /** Applies a saved search's scope, filters and text and starts it. */
  runSavedSearch: (id: string) => void;
  /** Starts a library-wide search from the start page. */
  openSearch: (text: string, filters: SearchFilters, scope?: SearchScope) => void;
  setQuery: (query: string) => void;
  /** Stops the running walk and keeps the matches found so far. */
  stopSearch: () => void;
  setSearchScope: (scope: SearchScope) => void;
}

export function createSearchSlice({ set, get, runtime }: SliceContext): SearchSlice {
  return {
    query: "",

    searchText: "",

    searchFilters: EMPTY_SEARCH_FILTERS,

    searchScope: readSearchScope(),

    savedSearches: readSavedSearches(),

    results: null,

    searching: false,

    searchScanned: 0,

    searchTimedOut: false,

    searchTruncated: false,

    searchScanCapped: false,

    searchLimitReached: false,

    setSearchScope(scope) {
      set({ searchScope: scope });
      writeSearchScope(scope);
      // Re-run the current search under the new scope.
      if (get().query.trim()) get().setQuery(get().searchText);
    },

    setSearchFilters(filters) {
      set({ searchFilters: filters });
      // Reuses the debounce, stream teardown and result reset in setQuery.
      get().setQuery(get().searchText);
    },

    clearSearchFilters() {
      const text = clearFilters(get().searchText);
      set({ searchFilters: EMPTY_SEARCH_FILTERS });
      get().setQuery(text);
    },

    clearSearch() {
      runtime.closeSearchStream();
      runtime.searchSeq += 1;
      set({
        searchText: "",
        searchFilters: EMPTY_SEARCH_FILTERS,
        query: "",
        results: null,
        searching: false,
        searchTruncated: false,
        searchScanned: 0,
        searchTimedOut: false,
        searchScanCapped: false,
        searchLimitReached: false,
      });
    },

    stopSearch() {
      runtime.closeSearchStream();
      runtime.searchSeq += 1;
      // Keep what was already found; the header marks it as partial.
      set({
        searching: false,
        searchTruncated: true,
        searchTimedOut: false,
        searchScanCapped: false,
        searchLimitReached: false,
      });
    },

    saveSearch(name) {
      const trimmed = name.trim();
      if (!trimmed) return false;
      const { searchText, searchFilters, searchScope, savedSearches } = get();
      const hasFilters =
        searchFilters.kinds.length > 0 ||
        searchFilters.date !== null ||
        searchFilters.size !== null;
      if (!searchText.trim() && !hasFilters) {
        get().notify("先输入搜索内容或筛选条件");
        return false;
      }

      const existing = savedSearches.find((item) => item.name === trimmed);
      const item: SavedSearch = {
        id: existing?.id ?? newSavedSearchId(),
        name: trimmed,
        query: searchText,
        filters: searchFilters,
        scope: searchScope,
        createdAt: existing?.createdAt ?? Date.now(),
      };
      const next = existing
        ? savedSearches.map((entry) => (entry.id === existing.id ? item : entry))
        : [...savedSearches, item];
      set({ savedSearches: next });
      writeSavedSearches(next);
      get().notify(existing ? `已更新搜索「${trimmed}」` : `已保存搜索「${trimmed}」`);
      return true;
    },

    renameSavedSearch(id, name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const next = get().savedSearches.map((item) =>
        item.id === id ? { ...item, name: trimmed } : item,
      );
      set({ savedSearches: next });
      writeSavedSearches(next);
    },

    removeSavedSearch(id) {
      const next = get().savedSearches.filter((item) => item.id !== id);
      set({ savedSearches: next });
      writeSavedSearches(next);
    },

    runSavedSearch(id) {
      const saved = get().savedSearches.find((item) => item.id === id);
      if (!saved) return;
      // Like a tag, a saved search is a library-wide view: leave any tool page
      // and split layout so the streamed results are actually visible.
      if (get().layout !== "1") get().setLayout("1");
      set({
        route: "files",
        searchScope: saved.scope,
        searchFilters: saved.filters,
        contextMenu: null,
        dialog: null,
        tagFilter: [],
        tagResults: null,
        tagLoading: false,
      });
      writeSearchScope(saved.scope);
      get().setQuery(saved.query);
    },

    openSearch(text, filters, scope = "all") {
      // A smart group is a library-wide view: leave any tool page and the split
      // layout so the streamed results are actually visible.
      if (get().layout !== "1") get().setLayout("1");
      set({
        route: "files",
        searchScope: scope,
        searchFilters: filters,
        contextMenu: null,
        dialog: null,
        tagFilter: [],
        tagResults: null,
        tagLoading: false,
      });
      writeSearchScope(scope);
      get().setQuery(text);
    },

    setQuery(text) {
      const query = composeSearchQuery(text, get().searchFilters);
      set({ searchText: text, query });

      // Typing another character aborts the previous walk on the server: the
      // EventSource is the cancellation channel, not just a delivery channel.
      runtime.closeSearchStream();
      runtime.searchSeq += 1;

      const trimmed = query.trim();
      if (!trimmed) {
        set({
          results: null,
          searching: false,
          searchTruncated: false,
          searchScanned: 0,
          searchTimedOut: false,
          searchScanCapped: false,
          searchLimitReached: false,
        });
        return;
      }

      set({
        searching: true,
        searchTruncated: false,
        searchScanned: 0,
        searchTimedOut: false,
        searchScanCapped: false,
        searchLimitReached: false,
      });

      startSearchStream({ set, get, runtime }, trimmed);
    },
  };
}
