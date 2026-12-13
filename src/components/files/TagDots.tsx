import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import { tagsForPath } from "../../lib/tags";

/**
 * Colour dots for one path. The selector returns the shared empty array when
 * an entry has no tags, so only rows whose tags actually changed re-render.
 */
export function TagDots({
  path,
  size = 6,
  max = 3,
  className,
}: {
  path: string;
  size?: number;
  max?: number;
  className?: string;
}) {
  const definitions = useExplorer((state) => state.tagDefinitions);
  const tags = useExplorer((state) =>
    tagsForPath(state.tagAssignments, path),
  );
  if (tags.length === 0) return null;

  return (
    <span
      aria-label={tags
        .map((id) => definitions.find((tag) => tag.id === id)?.name)
        .filter(Boolean)
        .join("、")}
      className={clsx(
        "pointer-events-none inline-flex shrink-0 items-center gap-0.5",
        className,
      )}
    >
      {tags.slice(0, max).map((id) => {
        const definition = definitions.find((tag) => tag.id === id);
        if (!definition) return null;
        return (
          <span
            key={id}
            className="block rounded-full ring-1 ring-black/10 dark:ring-white/20"
            style={{
              width: size,
              height: size,
              backgroundColor: definition.color,
            }}
            title={definition.name}
          />
        );
      })}
    </span>
  );
}
