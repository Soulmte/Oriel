import { useEffect, useRef, useState } from "react";
import { useExplorer } from "../../store/explorer";

/**
 * In-place rename used by both the grid and the list.
 *
 * Mount it only while `renamingPath === path`; it commits on Enter/blur and
 * cancels on Escape. Text selection starts at the name stem, like Finder, so
 * `report.docx` opens with `report` selected and the extension kept.
 */
export function InlineRenameInput({
  path,
  name,
  className,
}: {
  path: string;
  name: string;
  className?: string;
}) {
  const renameTo = useExplorer((state) => state.renameTo);
  const cancelRename = useExplorer((state) => state.cancelRename);

  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const settled = useRef(false);

  useEffect(() => {
    setDraft(name);
    settled.current = false;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const dot = name.lastIndexOf(".");
    const end = dot > 0 ? dot : name.length;
    input.setSelectionRange(0, end);
  }, [name, path]);

  const commit = () => {
    if (settled.current) return;
    settled.current = true;
    const value = draft.trim();
    if (!value || value === name) {
      cancelRename();
      return;
    }
    void renameTo(path, value).then((ok) => {
      // A rejected name keeps the field editable (the error dialog explains it).
      if (!ok) settled.current = false;
    });
  };

  const stop = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
  };

  return (
    <input
      ref={inputRef}
      value={draft}
      aria-label="重命名"
      spellCheck={false}
      draggable={false}
      onChange={(event) => setDraft(event.target.value)}
      onClick={stop}
      onDoubleClick={stop}
      onPointerDown={stop}
      onDragStart={stop}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          settled.current = true;
          cancelRename();
        }
      }}
      onBlur={commit}
      className={className}
    />
  );
}
