import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@heroui/react";
import { clsx } from "clsx";
import type { WorkBook } from "xlsx";
import { api, errorMessage } from "../lib/api";
import { formatBytes } from "../lib/format";

/** Above this size parsing the zip in the webview costs more than it is worth. */
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_ROWS = 200;
const MAX_COLS = 40;

type XlsxModule = typeof import("xlsx");

interface SheetView {
  rows: string[][];
  truncated: boolean;
}

function extractSheet(
  xlsx: XlsxModule,
  workbook: WorkBook,
  name: string,
): SheetView {
  const sheet = workbook.Sheets[name];
  if (!sheet) return { rows: [], truncated: false };

  const reference = sheet["!ref"];
  let range = reference ? xlsx.utils.decode_range(reference) : null;
  let truncated = false;
  if (range) {
    const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS - 1);
    const lastCol = Math.min(range.e.c, range.s.c + MAX_COLS - 1);
    truncated = lastRow < range.e.r || lastCol < range.e.c;
    range = { ...range, e: { r: lastRow, c: lastCol } };
  }

  const raw = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: false,
    range: range ? xlsx.utils.encode_range(range) : undefined,
  });

  const rows = raw.map((row) =>
    row.map((cell) =>
      cell === null || cell === undefined ? "" : String(cell),
    ),
  );
  return { rows, truncated };
}

function SheetTable({ rows }: { rows: string[][] }) {
  const header = rows[0] ?? [];
  const body = rows.slice(1);
  const columns = Math.max(header.length, ...body.map((row) => row.length), 0);

  if (rows.length === 0) {
    return (
      <div className="grid h-full place-items-center text-[12px] text-mac-muted">
        空工作表
      </div>
    );
  }

  const cells = (row: string[], tag: "th" | "td", offset: number) => {
    const out = [];
    for (let index = 0; index < columns; index += 1) {
      const value = row[index] ?? "";
      const classes = clsx(
        "max-w-[240px] truncate border-b border-r border-mac-line/70 px-1.5 py-[3px] text-left align-top",
        tag === "th"
          ? "sticky top-0 z-10 bg-[#f4f4f6] font-medium text-mac-text dark:bg-[#2b2b2e]"
          : "text-mac-text/85",
      );
      out.push(
        tag === "th" ? (
          <th key={`h-${offset}-${index}`} className={classes} title={value}>
            {value || " "}
          </th>
        ) : (
          <td key={`c-${offset}-${index}`} className={classes} title={value}>
            {value || " "}
          </td>
        ),
      );
    }
    return out;
  };

  return (
    <table className="border-collapse text-[11px]">
      <thead>
        <tr>
          <th className="sticky left-0 top-0 z-20 min-w-[34px] border-b border-r border-mac-line/70 bg-mac-surface px-1 py-[3px] text-right font-normal text-mac-muted">
            #
          </th>
          {cells(header, "th", 0)}
        </tr>
      </thead>
      <tbody>
        {body.map((row, index) => (
          <tr key={`r-${index}`} className="hover:bg-mac-blue/[0.06]">
            <td className="sticky left-0 z-10 min-w-[34px] border-b border-r border-mac-line/70 bg-mac-surface px-1 py-[3px] text-right tabular-nums text-mac-muted/70">
              {index + 2}
            </td>
            {cells(row, "td", index + 1)}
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
  const [sheet, setSheet] = useState<SheetView>({ rows: [], truncated: false });
  const xlsxRef = useRef<XlsxModule | null>(null);
  const workbookRef = useRef<WorkBook | null>(null);

  const tooLarge = size > MAX_BYTES;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSheetNames([]);
    setActiveSheet("");
    setSheet({ rows: [], truncated: false });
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
        setSheet(first ? extractSheet(xlsx, workbook, first) : { rows: [], truncated: false });
      } catch (reason) {
        if (!cancelled) setError(errorMessage(reason));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [path, tooLarge]);

  const selectSheet = (name: string) => {
    const xlsx = xlsxRef.current;
    const workbook = workbookRef.current;
    if (!xlsx || !workbook || name === activeSheet) return;
    setActiveSheet(name);
    setSheet(extractSheet(xlsx, workbook, name));
  };

  const summary = useMemo(() => {
    if (sheet.rows.length === 0) return "";
    const columns = Math.max(...sheet.rows.map((row) => row.length));
    return `${Math.min(sheet.rows.length, MAX_ROWS)} 行 × ${Math.min(columns, MAX_COLS)} 列`;
  }, [sheet]);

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
          <SheetTable rows={sheet.rows} />
        )}
      </div>

      {!compact && sheet.truncated && (
        <div className="shrink-0 border-t border-mac-line px-2 py-1 text-[10px] text-mac-muted/80">
          仅显示前 {MAX_ROWS} 行 × {MAX_COLS} 列
        </div>
      )}
    </div>
  );
}
