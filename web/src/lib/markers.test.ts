import { describe, expect, it } from "vitest";
import { placeMarkerLabels } from "./markers";

const overlaps = (a: { tx: number; anchor: string; text: string; row: number }, b: typeof a, charW = 8) => {
  const span = (m: typeof a) => (m.anchor === "end" ? [m.tx - m.text.length * charW, m.tx] : [m.tx, m.tx + m.text.length * charW]);
  const [a0, a1] = span(a), [b0, b1] = span(b);
  return a.row === b.row && a0 < b1 && b0 < a1;
};

describe("placeMarkerLabels", () => {
  it("puts close markers on opposite sides of their lines", () => {
    const [p50, p95] = placeMarkerLabels([{ x: 300, text: "p50 1.1 s" }, { x: 310, text: "p95 1.5 s" }], 40, 600);
    expect(p50.anchor).toBe("end");
    expect(p95.anchor).toBe("start");
    expect(overlaps(p50, p95)).toBe(false);
  });

  it("stacks labels when the plot edge forces them to the same side", () => {
    const out = placeMarkerLabels([{ x: 50, text: "p50 0.1 s" }, { x: 58, text: "p95 0.2 s" }], 40, 600);
    expect(out[0].anchor).toBe("start");
    expect(overlaps(out[0], out[1])).toBe(false);
    expect(out.map((o) => o.row)).toContain(1);
  });

  it("keeps a lone marker on one row inside the plot", () => {
    const [m] = placeMarkerLabels([{ x: 590, text: "p95 9.9 s" }], 40, 600);
    expect(m.anchor).toBe("end");
    expect(m.row).toBe(0);
  });
});
