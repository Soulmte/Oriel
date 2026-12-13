import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@heroui/react";
import { clsx } from "clsx";
import type { WorkBook } from "xlsx";
import { api, errorMessage } from "../../lib/api";
import { formatBytes } from "../../lib/format";

/** Above this size parsing the zip in the webview costs more than it is worth. */
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_ROWS = 200;
const MAX_COLS = 40;
/** The inspector is only ~300 px wide; a shorter grid keeps it responsive. */
const COMPACT_ROWS = 60;

type XlsxModule = typeof import("xlsx");

interface MergeSpan {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

interface SheetView {
  rows: string[][];
  /** Zero-based coordinates of the first extracted cell in the sheet. */
  startRow: number;
  startCol: number;
  columns: number;
  /** Column widths in pixels, one per extracted column. */
  widths: number[];
  merges: MergeSpan[];
  truncated: boolean;
}

const EMPTY_SHEET: SheetView = {
  rows: [],
  startRow: 0,
  startCol: 0,
  columns: 0,
  widths: [],
  merges: [],
  truncated: false,
};

function columnName(index: number): string {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    const rest = (value - 1) % 26;
    name = String.fromCharCode(65 + rest) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function extractSheet(
  xlsx: XlsxModule,
  workbook: WorkBook,
  name: string,
  maxRows: number,
): SheetView {
  const sheet = workbook.Sheets[name];
  if (!sheet) return EMPTY_SHEET;

  const reference = sheet["!ref"];
  if (!reference) return EMPTY_SHEET;

  const full = xlsx.utils.decode_range(reference);
  const lastRow = Math.min(full.e.r, full.s.r + maxRows - 1);
  const lastCol = Math.min(full.e.c, full.s.c + MAX_COLS - 1);
  const truncated = lastRow < full.e.r || lastCol < full.e.c;
  const range = {
    s: { r: full.s.r, c: full.s.c },
    e: { r: lastRow, c: lastCol },
  };

  const raw = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    // Keep empty rows: they are real positions in the sheet and the row
    // numbers on the left have to match Excel.
    blankrows: true,
    range: xlsx.utils.encode_range(range),
    dateNF: "yyyy-mm-dd",
  });

  const rows = raw.map((row) =>
    row.map((cell) =>
      cell === null || cell === undefined ? "" : String(cell),
    ),
  );
  const columns = lastCol - full.s.c + 1;

  const widths: number[] = [];
  for (let index = 0; index < columns; index += 1) {
    const width = sheet["!cols"]?.[full.s.c + index]?.wch;
    widths.push(
      typeof width === "number" && Number.isFinite(width)
        ? Math.max(52, Math.min(280, Math.round(width * 7.2)))
        : 96,
    );
  }

  const merges: MergeSpan[] = [];
  for (const merge of sheet["!merges"] ?? []) {
    if (merge.e.r < full.s.r || merge.s.r > lastRow) continue;
    if (merge.e.c < full.s.c || merge.s.c > lastCol) continue;
    const row = Math.max(merge.s.r, full.s.r) - full.s.r;
    const col = Math.max(merge.s.c, full.s.c) - full.s.c;
    merges.push({
      row,
      col,
      rowSpan: Math.min(merge.e.r, lastRow) - Math.max(merge.s.r, full.s.r) + 1,
      colSpan: Math.min(merge.e.c, lastCol) - Math.max(merge.s.c, full.s.c) + 1,
    });
  }

  return {
    rows,
    startRow: full.s.r,
    startCol: full.s.c,
    columns,
    widths,
    merges,
    truncated,
  };
}

function SheetTable({ view, compact }: { view: SheetView; compact: boolean }) {
  if (view.rows.length === 0) {
    return (
      <div className="grid h-full place-items-center text-[12px] text-mac-muted">
        空工作表
      </div>
    );
  }

  const covered = new Set<string>();
  const spans = new Map<string, MergeSpan>();
  for (const merge of view.merges) {
    spans.set(`${merge.row}:${merge.col}`, merge);
    for (let row = merge.row; row < merge.row + merge.rowSpan; row += 1) {
      for (let col = merge.col; col < merge.col + merge.colSpan; col += 1) {
        if (row === merge.row && col === merge.col) continue;
        covered.add(`${row}:${col}`);
      }
    }
  }

  const cellClass = clsx(
    "border-b border-r border-mac-line/70 text-left align-top text-mac-text/85",
    compact ? "px-1 py-[2px] text-[10px]" : "px-1.5 py-[3px] text-[11px]",
  );

  return (
    <table className="border-separate border-spacing-0" style={{ width: "max-content" }}>
      <colgroup>
        <col style={{ width: compact ? 30 : 38 }} />
        {view.widths.map((width, index) => (
          <col key={index} style={{ width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th className="sticky left-0 top-0 z-30 border-b border-r border-mac-line/70 bg-mac-chrome px-1 py-[3px] text-center text-[9.5px] font-normal text-mac-muted">
            #
          </th>
          {view.widths.map((_, index) => (
            <th
              key={index}
              className="sticky top-0 z-20 border-b border-r border-mac-line/70 bg-mac-chrome px-1 py-[3px] text-center text-[9.5px] font-normal text-mac-muted"
            >
              {columnName(view.startCol + index)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {view.rows.map((row, rowIndex) => (
          <tr key={rowIndex} className="hover:bg-mac-blue/[0.06]">
            <td className="sticky left-0 z-10 border-b border-r border-mac-line/70 bg-mac-surface px-1 py-[3px] text-right text-[10px] tabular-nums text-mac-muted/70">
              {view.startRow + rowIndex + 1}
            </td>
            {Array.from({ length: view.columns }, (_, colIndex) => {
              if (covered.has(`${rowIndex}:${colIndex}`)) return null;
              const span = spans.get(`${rowIndex}:${colIndex}`);
              const value = row[colIndex] ?? "";
              return (
                <td
                  key={colIndex}
                  rowSpan={span && span.rowSpan > 1 ? span.rowSpan : undefined}
                  colSpan={span && span.colSpan > 1 ? span.colSpan : undefined}
                  className={clsx(cellClass, "overflow-hidden")}
                  title={value || undefined}
                >
                  <span className="block max-w-[26rem] truncate">{value}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Renders the first N rows of an Excel/ODS workbook without loading the whole
 * sheet into the React tree. SheetJS is imported lazily so the initial bundle
 * does not pay for a spreadsheet parser.
 */
export function SpreadsheetPreview({
  path,
  size,
  compact = false,
  className,
}: {
  path: string;
  size: number;
  compact?: boolean;
  className?: string;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState("");
  const [view, setView] = useState<SheetView>(EMPTY_SHEET);
  const xlsxRef = useRef<XlsxModule | null>(null);
  const workbookRef = useRef<WorkBook | null>(null);
  const maxRows = compact ? COMPACT_ROWS : MAX_ROWS;

  const tooLarge = size > MAX_BYTES;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSheetNames([]);
    setActiveSheet("");
    setView(EMPTY_SHEET);
    xlsxRef.current = null;
    workbookRef.current = null;

    if (tooLarge) {
      setLoading(false);
      return;
    }

    void (async () => {
      try {
        const [xlsx, response] = await Promise.all([
          import("xlsx"),
          fetch(api.mediaUrl(path)),
        ]);
        if (!response.ok) throw new Error(`读取表格失败（HTTP ${response.status}）`);
        const buffer = await response.arrayBuffer();
        if (cancelled) return;

        const workbook = xlsx.read(buffer, {
          type: "array",
          cellDates: true,
          cellNF: false,
          cellText: false,
        });
        xlsxRef.current = xlsx;
        workbookRef.current = workbook;
        const names = workbook.SheetNames;
        const first = names[0] ?? "";
        setSheetNames(names);
        setActiveSheet(first);
        setView(
          first
            ? extractSheet(xlsx, workbook, first, maxRows)
            : EMPTY_SHEET,
        );
      } catch (reason) {
        if (!cancelled) setError(errorMessage(reason));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      workbookRef.current = null;
    };
  }, [path, tooLarge, maxRows]);

  const selectSheet = (name: string) => {
    const xlsx = xlsxRef.current;
    const workbook = workbookRef.current;
    if (!xlsx || !workbook || name === activeSheet) return;
    setActiveSheet(name);
    setView(extractSheet(xlsx, workbook, name, maxRows));
  };

  const summary = useMemo(() => {
    if (view.rows.length === 0) return "";
    const lastRow = view.startRow + view.rows.length;
    const lastCol = columnName(view.startCol + view.columns - 1);
    const firstCol = columnName(view.startCol);
    const range = `${firstCol}${view.startRow + 1}:${lastCol}${lastRow}`;
    return view.truncated
      ? `${range} · 仅前 ${view.rows.length} 行 / ${view.columns} 列`
      : `${range} · ${view.rows.length} 行 × ${view.columns} 列`;
  }, [view]);

  return (
    <div
      className={clsx(
        "flex h-full min-h-0 flex-col overflow-hidden bg-mac-surface text-left",
        className,
      )}
    >
      {sheetNames.length > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-1 overflow-x-auto border-b border-mac-line px-1.5">
          {sheetNames.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => selectSheet(name)}
              title={name}
              className={clsx(
                "max-w-[150px] shrink-0 truncate rounded-[4px] px-1.5 py-0.5 text-[10.5px] transition-colors",
                name === activeSheet
                  ? "bg-mac-blue/15 text-mac-text"
                  : "text-mac-muted hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]",
              )}
            >
              {name}
            </button>
          ))}
          {summary && (
            <span className="ml-auto shrink-0 pl-2 text-[10px] tabular-nums text-mac-muted/75">
              {summary}
            </span>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {error ? (
          <div className="grid h-full place-items-center px-4 text-center text-[11.5px] leading-5 text-mac-muted">
            {error}
            <br />
            双击用默认应用打开
          </div>
        ) : tooLarge ? (
          <div className="grid h-full place-items-center px-4 text-center text-[11.5px] leading-5 text-mac-muted">
            表格超过 {formatBytes(MAX_BYTES)}，已跳过预览
            <br />
            双击用默认应用打开
          </div>
        ) : loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-[11.5px] text-mac-muted">
            <Spinner size="sm" />
            正在解析表格…
          </div>
        ) : (
          <SheetTable view={view} compact={compact} />
        )}
      </div>
    </div>
  );
}
