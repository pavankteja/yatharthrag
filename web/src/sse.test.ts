import { describe, expect, it, vi } from "vitest";
import { dispatchSSE, type AskHandlers } from "./api";
import { SSEParser } from "./sse";

const ev = (event: string, data: unknown) => `event: ${event}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`;

describe("SSEParser", () => {
  it("reassembles an event split across chunk boundaries", () => {
    const p = new SSEParser();
    const raw = ev("stage", { stage: "pii", status: "done", ms: 0.4, detail: {} });
    const pieces = [raw.slice(0, 5), raw.slice(5, 20), raw.slice(20, raw.length - 3), raw.slice(raw.length - 3)];
    const got = pieces.flatMap((c) => p.feed(c));
    expect(got).toHaveLength(1);
    expect(got[0].event).toBe("stage");
    expect(JSON.parse(got[0].data).stage).toBe("pii");
  });

  it("splits the separator itself across chunks (\r\n | \r\n)", () => {
    const p = new SSEParser();
    const raw = ev("token", { text: "a" });
    expect(p.feed(raw.slice(0, -2))).toEqual([]);
    expect(p.feed(raw.slice(-2))).toHaveLength(1);
  });

  it("returns several events from one chunk, in order", () => {
    const p = new SSEParser();
    const got = p.feed(ev("token", { text: "Fraud " }) + ev("token", { text: "must " }) + "event: token\ndata: {\"text\":\"be\"}\n\n");
    expect(got.map((m) => JSON.parse(m.data).text)).toEqual(["Fraud ", "must ", "be"]);
  });

  it("ignores comments / pings and joins multi-line data", () => {
    const p = new SSEParser();
    const got = p.feed(": ping - 2026-12-06\r\n\r\nevent: x\ndata: line1\ndata: line2\n\n");
    expect(got).toEqual([{ event: "x", data: "line1\nline2" }]);
  });

  it("routes an error event to onError", () => {
    const p = new SSEParser();
    const h: AskHandlers = { onStage: vi.fn(), onSources: vi.fn(), onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
    const msgs = p.feed(ev("stage", { stage: "generate", status: "running", ms: null, detail: {} }) +
      ev("error", { backend: "ollama", message: "connection refused" }));
    msgs.forEach((m) => dispatchSSE(m.event, m.data, h));
    expect(h.onStage).toHaveBeenCalledTimes(1);
    expect(h.onError).toHaveBeenCalledWith({ backend: "ollama", message: "connection refused" });
    expect(h.onDone).not.toHaveBeenCalled();
  });

  it("flushes a trailing event without a blank line on end()", () => {
    const p = new SSEParser();
    expect(p.feed("event: done\ndata: {}")).toEqual([]);
    expect(p.end()).toEqual([{ event: "done", data: "{}" }]);
  });
});
