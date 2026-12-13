import { useCallback, useEffect, useState } from "react";

export interface AsyncState<T> {
  data: T | null;
  error: { status: number; message: string } | null;
  loading: boolean;
  reload: () => void;
}

/** Run `fn` whenever `deps` change; exposes data / error / loading and a reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<Omit<AsyncState<T>, "reload">>({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    // Never show the previous result while reloading: it may belong to another role or another run.
    setState({ data: null, error: null, loading: true });
    fn().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e: { status?: number; message?: string }) =>
        live && setState({ data: null, error: { status: e.status ?? 0, message: e.message ?? String(e) }, loading: false }),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload };
}
