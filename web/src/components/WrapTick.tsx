import { TICK } from "@/lib/chart";

interface TickProps { x?: number | string; y?: number | string; payload?: { value: unknown } }

/** An x-axis tick that wraps a long category label onto lines of at most `max` characters. */
export function wrapTick(max: number, fontSize = 14) {
  return function WrapTick({ x = 0, y = 0, payload }: TickProps) {
    const px = Number(x), py = Number(y);
    const lines: string[] = [];
    for (const w of String(payload?.value ?? "").split(" ")) {
      const last = lines[lines.length - 1];
      if (last !== undefined && (last + " " + w).length <= max) lines[lines.length - 1] = last + " " + w;
      else lines.push(w);
    }
    return (
      <text x={px} y={py + 8} textAnchor="middle" fill={TICK.fill} fontSize={fontSize}>
        {lines.map((l, i) => <tspan key={i} x={px} dy={i === 0 ? fontSize : fontSize + 2}>{l}</tspan>)}
      </text>
    );
  };
}
