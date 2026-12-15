import type { ExplorerState } from '../types';

const keys = {
  tagDefinitions: 'oriel:tag-definitions',
  tagAssignments: 'oriel:tag-assignments',
  favoriteFolders: 'oriel:sidebar-favorite-folders',
} as const;

export type LibraryField = keyof typeof keys;
export const fieldLabels: Record<LibraryField, string> = {
  tagDefinitions: '标签定义',
  tagAssignments: '文件标签',
  favoriteFolders: '收藏夹',
};

export function readLibraryField(field: LibraryField) {
  return localStorage.getItem(keys[field]);
}

// 每个窗口只保存自己修改过的字段，失败后始终重试最新快照。
export function persistLibrary(state: ExplorerState, previous?: ExplorerState) {
  const pending = new Set(state.unsavedFields);
  for (const field of Object.keys(keys) as LibraryField[]) {
    if (previous ? previous[field] === state[field] : !pending.has(field)) continue;
    try {
      localStorage.setItem(keys[field], JSON.stringify(state[field]));
      pending.delete(field);
    } catch {
      pending.add(field);
    }
  }
  return [...pending];
}
