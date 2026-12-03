import { useCallback, useEffect, useState } from 'react';

interface State<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
}

/**
 * Minimal data hook. Deliberately not react-query — this module only ever
 * reads a handful of views, and a dependency that the rest of the monorepo
 * does not use is a cost on everyone.
 */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []): State<T> & {
  refetch: () => void;
} {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);

  const refetch = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    fn()
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((error) => !cancelled && setState({ data: null, error, loading: false }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  return { ...state, refetch };
}
