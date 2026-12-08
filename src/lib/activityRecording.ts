// A small session-owned scheduler. Server UTC uniqueness remains authoritative.
export function startActivityRecording({ record, current, visible = () => document.visibilityState === 'visible', now = () => Date.now() }: {
  record: () => Promise<boolean>; current: () => boolean; visible?: () => boolean; now?: () => number;
}) {
  let stopped = false;
  let inFlight = false;
  let day = '';
  let attempts = 0;
  let done = false;
  let nextAttempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    if (stopped || !current() || !visible() || inFlight) return;
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; attempts = 0; done = false; nextAttempt = 0; }
    if (done || attempts >= 2 || now() < nextAttempt) return;
    inFlight = true; attempts++;
    const requestedDay = day;
    try { await record(); if (!stopped && current() && day === requestedDay) done = true; }
    catch (error) {
      if (!stopped && current()) {
        const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
        // Missing migration / authorization is not a transient network failure.
        if (['PGRST202', '42883', '42501', 'STALE_SESSION'].includes(String(code))) attempts = 2;
        nextAttempt = now() + 60_000;
      }
    } finally { inFlight = false; }
  };
  const wake = () => { void run(); };
  const tick = () => { wake(); timer = setTimeout(tick, 60_000); };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  tick();
  return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); };
}
