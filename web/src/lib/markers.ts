// Label placement for vertical marker lines (p50 / p95) on a chart, so close values never overlap.

export interface MarkerIn { x: number; text: string }
export interface MarkerOut extends MarkerIn { anchor: "start" | "end"; tx: number; row: number }

/** The lower marker's label goes left of its line and the higher one's right of it; a label that would leave
 *  the plot flips side; any label still overlapping an earlier one drops to the next row. */
export function placeMarkerLabels(markers: MarkerIn[], left: number, right: number, charW = 8, gap = 6): MarkerOut[] {
  const sorted = [...markers].sort((a, b) => a.x - b.x);
  const placed: (MarkerOut & { x0: number; x1: number })[] = [];
  sorted.forEach((m, i) => {
    const w = m.text.length * charW;
    let anchor: "start" | "end" = sorted.length > 1 && i === 0 ? "end" : "start";
    if (anchor === "end" && m.x - gap - w < left) anchor = "start";
    if (anchor === "start" && m.x + gap + w > right) anchor = "end";
    const tx = anchor === "end" ? m.x - gap : m.x + gap;
    const x0 = anchor === "end" ? tx - w : tx;
    const x1 = x0 + w;
    let row = 0;
    while (placed.some((p) => p.row === row && x0 < p.x1 + gap && x1 > p.x0 - gap)) row++;
    placed.push({ ...m, anchor, tx, row, x0, x1 });
  });
  return placed.map(({ x0: _a, x1: _b, ...rest }) => rest);
}
