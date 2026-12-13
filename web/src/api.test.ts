import { afterEach, describe, expect, it, vi } from "vitest";
import { askStream, hasToken, login, StaleLoginError, type AskHandlers } from "./api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

afterEach(() => vi.unstubAllGlobals());

describe("login", () => {
  it("a failed login leaves no token, even after an earlier successful one", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json(200, { access_token: "t-staff", role: "staff" })));
    await login("staff");
    expect(hasToken()).toBe(true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json(401, { detail: "invalid credentials" })));
    await expect(login("compliance")).rejects.toThrow("invalid credentials");
    expect(hasToken()).toBe(false);
  });

  it("rejects a token whose role differs from the requested one", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json(200, { access_token: "t", role: "staff" })));
    await expect(login("customer")).rejects.toThrow("expected 'customer'");
    expect(hasToken()).toBe(false);
  });

  it("two quick switches: the last one wins even if the first answers later", async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);
    const a = login("staff");
    const b = login("customer");
    second.resolve(json(200, { access_token: "t-customer", role: "customer" }));
    await expect(b).resolves.toBe("customer");
    first.resolve(json(200, { access_token: "t-staff", role: "staff" }));
    await expect(a).rejects.toBeInstanceOf(StaleLoginError);
    // The token in use must be the customer's: check it on the next authenticated request.
    const probe = vi.fn().mockResolvedValue(json(200, []));
    vi.stubGlobal("fetch", probe);
    const { getSources } = await import("./api");
    await getSources();
    expect(probe.mock.calls[0][1].headers.Authorization).toBe("Bearer t-customer");
  });
});

describe("askStream abort guard", () => {
  it("delivers nothing to the handlers after the request is aborted", async () => {
    const enc = new TextEncoder();
    const gate = deferred<void>();
    const body = new ReadableStream<Uint8Array>({
      async start(c) {
        c.enqueue(enc.encode('event: stage\ndata: {"stage":"pii","status":"done","ms":0,"detail":{}}\n\n'));
        await gate.promise;
        c.enqueue(enc.encode('event: token\ndata: {"text":"late"}\n\nevent: done\ndata: {"answer":"late"}\n\n'));
        c.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const h: AskHandlers = { onStage: vi.fn(), onSources: vi.fn(), onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
    const ctl = new AbortController();
    const run = askStream("q", "hosted", h, ctl.signal);
    await vi.waitFor(() => expect(h.onStage).toHaveBeenCalledTimes(1));
    ctl.abort();
    gate.resolve();
    await run;
    expect(h.onToken).not.toHaveBeenCalled();
    expect(h.onDone).not.toHaveBeenCalled();
    expect(h.onError).not.toHaveBeenCalled();
  });
});
