"use client";

import InlineText from "./InlineText";
import type { TableCell, TablePartConfig } from "@/lib/quiz/parts";
import type { PartProps } from "./props";

// table — grid with given + blank cells; optional choice pool (matching /
// adjudication). Given cells are static; blank cells are text inputs, or a
// per-cell <select> when a pool is authored. The grid lives in its own
// horizontal-scroll container (.table-scroll) so narrow screens scroll the
// table, never the page. Reveal: per-cell ✓/✗ from the STORED grade + the
// expected value on wrong/empty cells; pool parts list "Unused: …".

const BLOCK_PASTE_MSG = "Pasting is disabled by design — type your own response.";

export default function TablePart({
  part,
  value,
  reveal,
  onChange,
  notify,
}: PartProps<TablePartConfig, Record<string, string>>) {
  const cells = value ?? {};

  const setCell = (blankId: string, v: string) => {
    const next: Record<string, string> = { ...cells };
    // Empty-cell convention: the client omits empty entries entirely.
    if (v.trim() === "") delete next[blankId];
    else next[blankId] = v;
    onChange?.(Object.keys(next).length > 0 ? next : null);
  };

  const renderBlank = (cell: { blank: string }) => {
    const blankId = cell.blank;
    if (reveal) {
      const got = cells[blankId] ?? "";
      const ok = reveal.cells?.[blankId] === true;
      const expected = reveal.expected?.[blankId];
      return (
        <span className={ok ? "cell-mark cell-good" : "cell-mark cell-bad"}>
          <span aria-hidden="true">{ok ? "✓ " : "✗ "}</span>
          {got !== "" ? got : <em className="muted">(empty)</em>}
          {!ok && expected !== undefined && (
            <span className="cell-expected"> → {expected}</span>
          )}
        </span>
      );
    }
    if (part.pool) {
      return (
        <select
          className="cell-select"
          aria-label={`Answer for ${blankId}`}
          value={cells[blankId] ?? ""}
          onChange={(e) => setCell(blankId, e.target.value)}
        >
          <option value="">— pick —</option>
          {part.pool.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      );
    }
    return (
      <input
        type="text"
        className="cell-input"
        aria-label={`Answer for ${blankId}`}
        value={cells[blankId] ?? ""}
        onChange={(e) => setCell(blankId, e.target.value)}
        onPaste={(e) => {
          e.preventDefault();
          notify?.(BLOCK_PASTE_MSG);
        }}
      />
    );
  };

  const renderCell = (cell: TableCell, c: number) =>
    "text" in cell ? (
      <InlineText key={c} text={cell.text} />
    ) : (
      <span key={c}>{renderBlank(cell)}</span>
    );

  return (
    <div>
      <div className="table-scroll part-table">
        <table>
          <thead>
            <tr>
              {part.columns.map((col, i) => (
                <th key={i} style={col.align ? { textAlign: col.align } : undefined}>
                  <InlineText text={col.header} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {part.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td
                    key={c}
                    style={
                      part.columns[c]?.align
                        ? { textAlign: part.columns[c].align }
                        : undefined
                    }
                  >
                    {renderCell(cell, c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {reveal && reveal.unused_pool !== undefined && (
        <p className="small muted part-unused-pool">
          Unused:{" "}
          {reveal.unused_pool.length > 0
            ? reveal.unused_pool.map((p, i) => (
                <span key={p}>
                  {i > 0 && ", "}
                  <InlineText text={p} />
                </span>
              ))
            : "(none — every pool entry is used)"}
        </p>
      )}
    </div>
  );
}
