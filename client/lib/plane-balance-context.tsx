/**
 * Plane balance from the server (`/v1/me.planesRemaining`), with
 * optimistic adjustments so sending feels instant.
 *
 *   count = max(0, base - inFlightSpends)
 *   base  = latest server count from a send response (`setServerCount`)
 *           while the auth user's value hasn't changed since; otherwise
 *           `useAuth().user.planesRemaining`.
 *
 * The override is keyed by the auth value at the time it was set, so a
 * later `refreshUser()` (new auth value) silently supersedes it — no
 * effect / auth-context changes needed.
 *
 * Economy (server rules): 3 planes on signup; when the balance hits 0 a
 * 24h timer starts, then 2 planes arrive; uncaught (expired) planes are
 * refunded. `nextRefillAt` is when those 2 land — derived from the server's
 * "seconds remaining", so a wrong phone clock can't skew it.
 */

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useAuth } from '@/lib/auth-context';
import { onRealtime } from '@/lib/realtime-ws';

export type PlaneSpend = {
  /** Give the plane back (send failed). Idempotent. */
  rollback: () => void;
  /** Send succeeded; optionally adopt the server's fresh count. Idempotent. */
  commit: (serverCount?: number, refillAt?: number) => void;
};

type PlaneBalance = {
  count: number;
  /** When the next refill lands, if known. */
  nextRefillAt: Date | null;
  refresh: () => Promise<void>;
  /** Decrement immediately; settle later with `commit` / `rollback`. */
  spendOptimistic: () => PlaneSpend;
  /** Adopt a server-reported count until the auth user value changes. */
  setServerCount: (n: number, refillAt?: number) => void;
};

type Override = { authAt: number | undefined; count: number; refillAt?: number };

const PlaneBalanceContext = createContext<PlaneBalance | null>(null);

export function PlaneBalanceProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const authCount = user?.planesRemaining;
  const authRefillAt = user?.planesRefillAt;
  const [override, setOverride] = useState<Override | null>(null);
  const [inFlight, setInFlight] = useState(0);

  const setServerCount = useCallback(
    (n: number, refillAt?: number) => {
      if (!Number.isFinite(n)) return;
      setOverride({ authAt: authCount, count: Math.max(0, Math.floor(n)), refillAt });
    },
    [authCount],
  );

  const spendOptimistic = useCallback((): PlaneSpend => {
    let settled = false;
    setInFlight((n) => n + 1);
    const release = () => {
      if (settled) return false;
      settled = true;
      setInFlight((n) => Math.max(0, n - 1));
      return true;
    };
    return {
      rollback: () => {
        release();
      },
      commit: (serverCount?: number, refillAt?: number) => {
        if (!release()) return;
        if (typeof serverCount === 'number') setServerCount(serverCount, refillAt);
      },
    };
  }, [setServerCount]);

  const refresh = useCallback(async () => {
    await refreshUser();
  }, [refreshUser]);

  // Server says the 24h refill landed → fetch the new balance right away.
  useEffect(
    () =>
      onRealtime((type) => {
        if (type === 'planes.refilled') void refresh();
      }),
    [refresh],
  );

  const useOverride = override !== null && override.authAt === authCount;
  const base = useOverride ? override.count : (authCount ?? 0);
  const count = Math.max(0, base - inFlight);
  const refillMs = useOverride ? override.refillAt : authRefillAt;
  const nextRefillAt = useMemo(
    () => (typeof refillMs === 'number' ? new Date(refillMs) : null),
    [refillMs],
  );

  const value = useMemo<PlaneBalance>(
    () => ({ count, nextRefillAt, refresh, spendOptimistic, setServerCount }),
    [count, nextRefillAt, refresh, spendOptimistic, setServerCount],
  );

  return (
    <PlaneBalanceContext.Provider value={value}>
      {children}
    </PlaneBalanceContext.Provider>
  );
}

export function usePlaneBalance(): PlaneBalance {
  const ctx = useContext(PlaneBalanceContext);
  if (!ctx) {
    throw new Error('usePlaneBalance must be used inside <PlaneBalanceProvider>');
  }
  return ctx;
}
