import { SFCheckmark } from "sf-symbols-lib/dualtone";

/**
 * Fixed-width left check column. macOS reserves this slot on every row so
 * labels stay aligned whether or not an item is selected.
 */
export function MenuCheck({ checked }: { checked: boolean }) {
  return (
    <span
      className="flex w-3.5 shrink-0 justify-center text-muted"
      aria-hidden="true"
    >
      {checked ? <SFCheckmark size={11} /> : null}
    </span>
  );
}
