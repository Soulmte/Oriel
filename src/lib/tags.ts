import type { EntryDto } from "@oriel/shared";

/** Tag ids are opaque strings so users can create their own named tags. */
export type TagId = string;

export interface TagDefinition {
  id: TagId;
  name: string;
  color: string;
}

/**
 * Starter library. The ids are stable (old colour assignments keep working),
 * but the names are useful out of the box instead of being just colours.
 */
export const DEFAULT_TAG_DEFINITIONS: readonly TagDefinition[] = [
  { id: "red", name: "重要", color: "#ff453a" },
  { id: "orange", name: "待办", color: "#ff9f0a" },
  { id: "yellow", name: "稍后", color: "#ffd60a" },
  { id: "green", name: "已完成", color: "#30d158" },
  { id: "blue", name: "工作", color: "#0a84ff" },
  { id: "purple", name: "个人", color: "#bf5af2" },
  { id: "gray", name: "归档", color: "#8e8e93" },
];

export const EMPTY_TAGS: TagId[] = [];

export type TagAssignments = Record<string, TagId[]>;

export function isTagId(value: unknown): value is TagId {
  return typeof value === "string" && value.trim().length > 0;
}

export function sortTagIds(
  ids: Iterable<TagId>,
  definitions: readonly TagDefinition[] = DEFAULT_TAG_DEFINITIONS,
): TagId[] {
  const order = new Map(
    definitions.map((tag, index) => [tag.id, index]),
  );
  return [...new Set(ids)].sort(
    (left, right) =>
      (order.get(left) ?? 999) - (order.get(right) ?? 999),
  );
}

/** Windows paths are case-insensitive; the tag store uses lower-case keys. */
export function tagKey(path: string): string {
  return path.replace(/\\/g, "/").toLowerCase();
}

export function tagsForPath(
  assignments: TagAssignments,
  path: string,
): TagId[] {
  return assignments[tagKey(path)] ?? EMPTY_TAGS;
}

export function matchesTagFilter(
  assignments: TagAssignments,
  path: string,
  filter: TagId[],
): boolean {
  if (filter.length === 0) return true;
  const tags = tagsForPath(assignments, path);
  return filter.every((tag) => tags.includes(tag));
}

export function filterEntriesByTags(
  entries: EntryDto[],
  assignments: TagAssignments,
  filter: TagId[],
): EntryDto[] {
  if (filter.length === 0) return entries;
  return entries.filter((entry) =>
    matchesTagFilter(assignments, entry.path, filter),
  );
}

/**
 * Rename/move support: an exact key or a descendant of it follows the new
 * path. External renames cannot be detected, but everything done inside Oriel
 * can.
 */
export function remapTagAssignments(
  assignments: TagAssignments,
  from: string,
  to: string,
): TagAssignments {
  const fromKey = tagKey(from).replace(/\/+$/, "");
  const toKey = tagKey(to).replace(/\/+$/, "");
  if (!fromKey || fromKey === toKey) return assignments;

  let changed = false;
  const next: TagAssignments = {};
  for (const [key, tags] of Object.entries(assignments)) {
    if (key === fromKey) {
      next[toKey] = tags;
      changed = true;
    } else if (key.startsWith(`${fromKey}/`)) {
      next[`${toKey}${key.slice(fromKey.length)}`] = tags;
      changed = true;
    } else {
      next[key] = tags;
    }
  }
  return changed ? next : assignments;
}

/** Pair source paths with the destinations the server actually created. */
export function remapTagPairs(
  assignments: TagAssignments,
  sources: string[],
  destinations: string[],
): TagAssignments {
  let next = assignments;
  const count = Math.min(sources.length, destinations.length);
  for (let index = 0; index < count; index += 1) {
    const source = sources[index];
    const destination = destinations[index];
    if (!source || !destination) continue;
    next = remapTagAssignments(next, source, destination);
  }
  return next;
}

/** Drops assignments for removed paths and, for folders, their descendants. */
export function removeTagPaths(
  assignments: TagAssignments,
  paths: string[],
): TagAssignments {
  let changed = false;
  const keys = paths.map((path) => tagKey(path).replace(/\/+$/, ""));
  const next: TagAssignments = {};
  for (const [key, tags] of Object.entries(assignments)) {
    const removed = keys.some(
      (prefix) => key === prefix || key.startsWith(`${prefix}/`),
    );
    if (removed) changed = true;
    else next[key] = tags;
  }
  return changed ? next : assignments;
}

/** Copies assignments from a source path to a freshly created destination. */
export function copyTagPairs(
  assignments: TagAssignments,
  sources: string[],
  destinations: string[],
): TagAssignments {
  let changed = false;
  const next: TagAssignments = { ...assignments };
  const count = Math.min(sources.length, destinations.length);
  for (let index = 0; index < count; index += 1) {
    const sourceKey = tagKey(sources[index] ?? "");
    const destinationKey = tagKey(destinations[index] ?? "");
    if (!sourceKey || !destinationKey) continue;
    for (const [key, tags] of Object.entries(assignments)) {
      if (key === sourceKey || key.startsWith(`${sourceKey}/`)) {
        next[`${destinationKey}${key.slice(sourceKey.length)}`] = tags;
        changed = true;
      }
    }
  }
  return changed ? next : assignments;
}
