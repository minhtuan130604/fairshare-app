// A coordinator belongs to one subscription lifecycle, never to the global store.
export function createRealtimeRefresh(valid: () => boolean, refresh: () => Promise<unknown>) {
  // A single action can emit several table events. Coalesce the resulting
  // full-history refresh without delaying individual realtime notifications.
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshInFlight = false;
  let refreshAgain = false;
  let lastRefreshStartedAt = 0;
  // Pace full bill list reads; first event still refreshes after 500 ms.
  const EVENT_COALESCE_MS = 500;
  const MIN_REFRESH_SPACING_MS = 2_500;
  const queueRefresh = () => {
    if (!valid()) return;
    refreshAgain = true;
    if (refreshTimer || refreshInFlight) return;
    const elapsed = Date.now() - lastRefreshStartedAt;
    const delay = lastRefreshStartedAt === 0
      ? EVENT_COALESCE_MS
      : Math.max(EVENT_COALESCE_MS, MIN_REFRESH_SPACING_MS - elapsed);
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      if (!valid() || !refreshAgain) return;
      refreshAgain = false;
      refreshInFlight = true;
      lastRefreshStartedAt = Date.now();
      void refresh().finally(() => {
        refreshInFlight = false;
        if (refreshAgain && valid()) queueRefresh();
      });
    }, delay);
  };
  return {
    queueRefresh,
    busy: () => Boolean(refreshTimer || refreshInFlight),
    recentlyStarted: (withinMs: number) => lastRefreshStartedAt !== 0 && Date.now() - lastRefreshStartedAt < withinMs,
    dispose: () => { if (refreshTimer) clearTimeout(refreshTimer); },
  };
}
