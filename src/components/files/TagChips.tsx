import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import { tagsForPath } from "../../lib/tags";

/**
 * Name-bearing tag pills for the list's dedicated tag column. Grid and column
 * views keep the compact dots; a list row has room for the actual names.
 */
export function TagChips({
  path,
  max = 2,
  selected = false,
}: {
  path: string;
  max?: number;
  selected?: boolean;
}) {
  const definitions = useExplorer((state) => state.tagDefinitions);
  const tags = useExplorer((state) => tagsForPath(state.tagAssignments, path));

  const known: Array<{ id: string; name: string; color: string }> = [];
  for (const id of tags) {
    const definition = definitions.find((tag) => tag.id === id);
    if (definition) known.push(definition);
  }
  if (known.length === 0) return null;

  const shown = known.slice(0, max);
  const extra = known.length - shown.length;
  const title = known.map((tag) => tag.name).join("、");

  return (
    <span
      className="flex min-w-0 items-center gap-1 overflow-hidden"
      title={title}
    >
      {shown.map((tag) => (
        <span
          key={tag.id}
          className={clsx(
            "inline-flex min-w-0 max-w-[72px] shrink items-center gap-1 rounded-[4px] border px-1 py-px text-[10px] leading-[14px]",
            selected
              ? "border-white/30 bg-white/15 text-white"
              : "border-transparent text-mac-text/85",
          )}
          style={
            selected
              ? undefined
              : {
                  backgroundColor: `${tag.color}22`,
                  borderColor: `${tag.color}55`,
                }
          }
        >
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: tag.color }}
          />
          <span className="min-w-0 truncate">{tag.name}</span>
        </span>
      ))}
      {extra > 0 && (
        <span
          className={clsx(
            "shrink-0 rounded-[4px] px-1 text-[10px] leading-[14px]",
            selected ? "bg-white/15 text-white" : "text-mac-muted",
          )}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
