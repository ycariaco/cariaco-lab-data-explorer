import { ClipboardEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, Plus, Redo2, Trash2, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Grid = string[][];
type GridMode = "table" | "groups";

export const SAVED_DATA_KEY = "cariaco-data-explorer:live-data";
const HISTORY_LIMIT = 100;
const MIN_ROWS = 14;
const MIN_COLS = 6;

function padGrid(grid: Grid): Grid {
  let usedRow = -1;
  let usedCol = -1;
  grid.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value !== "") {
        usedRow = Math.max(usedRow, r);
        usedCol = Math.max(usedCol, c);
      }
    }),
  );
  const rows = Math.max(MIN_ROWS, usedRow + 4, grid.length);
  const cols = Math.max(MIN_COLS, usedCol + 3, ...grid.map((row) => row.length));
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => grid[r]?.[c] ?? ""),
  );
}

function textToGrid(text: string): Grid {
  const lines = text.replace(/\r/g, "").split("\n");
  while (lines.length && lines[lines.length - 1].replaceAll("\t", "").trim() === "") lines.pop();
  return padGrid(lines.map((line) => line.split("\t")));
}

function usedExtent(grid: Grid) {
  let lastRow = -1;
  let lastCol = -1;
  grid.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value.trim() !== "") {
        lastRow = Math.max(lastRow, r);
        lastCol = Math.max(lastCol, c);
      }
    }),
  );
  return { lastRow, lastCol };
}

const cleanCell = (value: string) => value.replace(/[\t\r\n]+/g, " ").trim();

/** Table mode: the grid is the dataset (first row = column names). */
function gridToTable(grid: Grid): string {
  const { lastRow, lastCol } = usedExtent(grid);
  if (lastRow < 0) return "";
  return grid
    .slice(0, lastRow + 1)
    .map((row) =>
      Array.from({ length: lastCol + 1 }, (_, c) => cleanCell(row[c] ?? "")).join("\t"),
    )
    .join("\n");
}

/** Group-columns mode (Prism style): each column is a group, rows are replicates. */
function gridToLong(grid: Grid, groupName: string, valueName: string): string {
  const lines: string[] = [];
  const { lastCol } = usedExtent(grid);
  for (let c = 0; c <= lastCol; c += 1) {
    const name = cleanCell(grid[0]?.[c] ?? "") || `Group ${c + 1}`;
    const values: string[] = [];
    for (let r = 1; r < grid.length; r += 1) {
      const value = cleanCell(grid[r][c] ?? "");
      if (value !== "") values.push(value);
    }
    // Skip text-only columns such as a pasted sample_id column.
    const numeric = values.filter((value) => Number.isFinite(Number(value))).length;
    if (values.length && numeric / values.length < 0.5) continue;
    values.forEach((value) => lines.push(`${name}\t${value}`));
  }
  if (!lines.length) return "";
  return [`${cleanCell(groupName) || "group"}\t${cleanCell(valueName) || "value"}`, ...lines].join(
    "\n",
  );
}

export function DataGrid({
  text,
  onTextChange,
}: {
  text: string;
  onTextChange: (text: string) => void;
}) {
  const [mode, setMode] = useState<GridMode>("table");
  const [grid, setGrid] = useState<Grid>(() => textToGrid(text));
  const [groupName, setGroupName] = useState("group");
  const [valueName, setValueName] = useState("value");
  const [expanded, setExpanded] = useState(false);
  const lastEmitted = useRef(text);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const past = useRef<Grid[]>([]);
  const future = useRef<Grid[]>([]);
  const lastEdit = useRef<{ key: string; time: number } | null>(null);
  const [historySize, setHistorySize] = useState({ undo: 0, redo: 0 });

  function syncHistory() {
    setHistorySize({ undo: past.current.length, redo: future.current.length });
  }

  function resetHistory() {
    past.current = [];
    future.current = [];
    lastEdit.current = null;
    syncHistory();
  }

  // Dataset replaced from outside (file upload, example data): reload the grid.
  useEffect(() => {
    if (text !== lastEmitted.current) {
      lastEmitted.current = text;
      setMode("table");
      setGrid(textToGrid(text));
      resetHistory();
    }
  }, [text]);

  function apply(next: Grid, nextMode = mode, group = groupName, value = valueName) {
    const padded = padGrid(next);
    setGrid(padded);
    const output =
      nextMode === "table" ? gridToTable(padded) : gridToLong(padded, group, value);
    if (output !== "" && output !== lastEmitted.current) {
      lastEmitted.current = output;
      onTextChange(output);
    }
  }

  // Every user edit goes through here so it can be undone. Consecutive keystrokes in the
  // same cell (or the same name field) within a second count as one undo step.
  function commit(
    next: Grid,
    nextMode = mode,
    group = groupName,
    value = valueName,
    coalesceKey?: string,
  ) {
    const now = Date.now();
    const coalesce =
      coalesceKey !== undefined &&
      lastEdit.current?.key === coalesceKey &&
      now - lastEdit.current.time < 1000;
    if (!coalesce) {
      past.current.push(grid);
      if (past.current.length > HISTORY_LIMIT) past.current.shift();
    }
    future.current = [];
    lastEdit.current = coalesceKey === undefined ? null : { key: coalesceKey, time: now };
    syncHistory();
    apply(next, nextMode, group, value);
  }

  function undo() {
    const previous = past.current.pop();
    if (!previous) return;
    future.current.push(grid);
    lastEdit.current = null;
    syncHistory();
    apply(previous);
  }

  function redo() {
    const following = future.current.pop();
    if (!following) return;
    past.current.push(grid);
    lastEdit.current = null;
    syncHistory();
    apply(following);
  }

  function setCell(r: number, c: number, value: string) {
    commit(
      grid.map((row, ri) => (ri === r ? row.map((v, ci) => (ci === c ? value : v)) : row)),
      mode,
      groupName,
      valueName,
      `${r},${c}`,
    );
  }

  function focusCell(r: number, c: number) {
    const target = inputs.current.get(`${Math.max(0, r)},${Math.max(0, c)}`);
    target?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>, r: number, c: number) {
    const input = event.currentTarget;
    const length = input.value.length;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    if (event.key === "ArrowDown" || (event.key === "Enter" && !event.shiftKey)) {
      event.preventDefault();
      focusCell(r + 1, c);
    } else if (event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey)) {
      event.preventDefault();
      focusCell(r - 1, c);
    } else if (event.key === "ArrowRight" && end === length && (start === length || start === 0)) {
      event.preventDefault();
      focusCell(r, c + 1);
    } else if (event.key === "ArrowLeft" && start === 0 && (end === 0 || end === length)) {
      event.preventDefault();
      focusCell(r, c - 1);
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>, r: number, c: number) {
    const pasted = event.clipboardData.getData("text");
    if (!/[\t\n\r]/.test(pasted) && !(pasted.includes(",") && pasted.includes(";"))) return;
    event.preventDefault();
    const lines = pasted.replace(/\r/g, "").replace(/\n+$/, "").split("\n");
    const delimiter = lines.every((line) => line.includes("\t"))
      ? "\t"
      : lines.every((line) => line.includes(","))
        ? ","
        : "\t";
    let block = lines.map((line) => line.split(delimiter).map((cell) => cell.trim()));
    if (mode === "groups" && block.length > 1) {
      // Drop text-only columns (e.g. sample_id) when pasting replicate data.
      const width = Math.max(...block.map((row) => row.length));
      const keep = Array.from({ length: width }, (_, col) => {
        const values = block.slice(1).map((row) => row[col] ?? "").filter((value) => value !== "");
        const numeric = values.filter((value) => Number.isFinite(Number(value))).length;
        return !values.length || numeric / values.length >= 0.5;
      });
      block = block.map((row) => row.filter((_, col) => keep[col]));
    }
    const next = grid.map((row) => [...row]);
    block.forEach((blockRow, dr) => {
      while (next.length <= r + dr) next.push([]);
      blockRow.forEach((value, dc) => {
        while (next[r + dr].length <= c + dc) next[r + dr].push("");
        next[r + dr][c + dc] = value.replace(/^"(.*)"$/, "$1");
      });
    });
    commit(next);
  }

  function switchMode(nextMode: GridMode) {
    if (nextMode === mode) return;
    resetHistory();
    setMode(nextMode);
    if (nextMode === "table") {
      setGrid(textToGrid(text));
    } else {
      // Start a fresh replicate sheet; the current dataset stays until values are typed.
      setGrid(padGrid([]));
    }
  }

  function addColumn() {
    setGrid((current) => current.map((row) => [...row, ""]));
  }

  function addRows() {
    setGrid((current) => [
      ...current,
      ...Array.from({ length: 10 }, () => Array.from({ length: current[0]?.length ?? MIN_COLS }, () => "")),
    ]);
  }

  function clearAll() {
    commit(padGrid([]));
    try {
      localStorage.removeItem(SAVED_DATA_KEY);
    } catch {
      // Storage may be unavailable; nothing to clear.
    }
  }

  const cols = grid[0]?.length ?? MIN_COLS;
  const headerPlaceholder = mode === "groups" ? "Group name" : "Column name";

  const content = (
    <div
      className={cn(
        "space-y-2",
        expanded && "fixed inset-3 z-50 flex flex-col rounded-xl border bg-white p-4 shadow-2xl",
      )}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded) setExpanded(false);
        const shortcut = event.metaKey || event.ctrlKey;
        const key = event.key.toLowerCase();
        if (shortcut && key === "z") {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
        } else if (shortcut && key === "y") {
          event.preventDefault();
          redo();
        }
      }}
    >
      <div className="flex items-center gap-1.5">
        <div className="flex flex-1 rounded-lg border bg-white p-0.5 text-[11px] font-medium">
          {(
            [
              ["table", "Table"],
              ["groups", "Group columns"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => switchMode(value)}
              className={cn(
                "flex-1 rounded-md px-2 py-1 transition-colors",
                mode === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={expanded ? "Shrink data table" : "Expand data table"}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </Button>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {mode === "table" ? (
          <>
            One observation per row. Type column names in the <strong>top row</strong>, then fill
            in values below. You can also paste a block straight from Excel or Sheets into any
            cell.
          </>
        ) : (
          <>
            Prism-style: name each group at the top of its column and enter the replicates
            underneath. They are converted to a two-column table (group, value) for the plots.
          </>
        )}
      </p>

      {mode === "groups" ? (
        <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
          <label className="space-y-0.5">
            Group column name
            <input
              className="h-7 w-full rounded-md border bg-white px-2 text-xs text-foreground"
              value={groupName}
              onChange={(event) => {
                setGroupName(event.target.value);
                commit(grid, "groups", event.target.value, valueName, "group-name");
              }}
            />
          </label>
          <label className="space-y-0.5">
            Value column name
            <input
              className="h-7 w-full rounded-md border bg-white px-2 text-xs text-foreground"
              value={valueName}
              onChange={(event) => {
                setValueName(event.target.value);
                commit(grid, "groups", groupName, event.target.value, "value-name");
              }}
            />
          </label>
        </div>
      ) : null}

      <div
        className={cn(
          "overflow-auto rounded-lg border bg-white",
          expanded ? "min-h-0 flex-1" : "max-h-72",
        )}
      >
        <table className="border-collapse text-xs" aria-label="Data entry table">
          <tbody>
            {grid.map((row, r) => (
              <tr key={r}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 w-8 min-w-8 border-b border-r bg-muted px-1 text-center text-[10px] font-normal text-muted-foreground"
                >
                  {r === 0 ? "" : r}
                </th>
                {row.map((value, c) => (
                  <td key={c} className="border-b border-r p-0">
                    <input
                      ref={(element) => {
                        const key = `${r},${c}`;
                        if (element) inputs.current.set(key, element);
                        else inputs.current.delete(key);
                      }}
                      aria-label={r === 0 ? `Column ${c + 1} name` : `Row ${r}, column ${c + 1}`}
                      className={cn(
                        "h-7 w-24 bg-transparent px-1.5 outline-none focus:bg-primary/10 focus:ring-2 focus:ring-inset focus:ring-primary",
                        r === 0
                          ? "bg-muted/70 font-semibold placeholder:font-normal placeholder:text-muted-foreground/60"
                          : "font-mono",
                      )}
                      placeholder={r === 0 ? headerPlaceholder : ""}
                      spellCheck={false}
                      value={value}
                      onChange={(event) => setCell(r, c, event.target.value)}
                      onKeyDown={(event) => onKeyDown(event, r, c)}
                      onPaste={(event) => onPaste(event, r, c)}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="outline"
          size="xs"
          aria-label="Undo"
          disabled={!historySize.undo}
          onClick={undo}
        >
          <Undo2 aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          size="xs"
          aria-label="Redo"
          disabled={!historySize.redo}
          onClick={redo}
        >
          <Redo2 aria-hidden="true" />
        </Button>
        <Button variant="outline" size="xs" onClick={addColumn}>
          <Plus aria-hidden="true" /> Column
        </Button>
        <Button variant="outline" size="xs" onClick={addRows}>
          <Plus aria-hidden="true" /> 10 rows
        </Button>
        <Button variant="outline" size="xs" onClick={clearAll}>
          <Trash2 aria-hidden="true" /> Clear
        </Button>
        <span className="ml-auto self-center text-[10px] text-muted-foreground">
          {cols} cols · Enter/arrows move · Tab next cell
        </span>
      </div>
      <p className="text-[10px] text-muted-foreground">
        Typed data is kept in this browser only, so it is still here after a refresh. Clear
        removes it.
      </p>
    </div>
  );

  return expanded ? (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setExpanded(false)} />
      {content}
    </>
  ) : (
    content
  );
}
