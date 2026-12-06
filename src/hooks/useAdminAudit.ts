import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { captureIdentitySession } from '../lib/accountIdentity';
import { supabase } from '../lib/supabase';
import { auditRequestError, readRecentAdminAudit, type AdminAuditError, type AdminAuditEvent } from '../lib/adminAuditService';

export function useAdminAudit(isAuthorized: boolean, ownerId: string | undefined) {
  const [events, setEvents] = useState<AdminAuditEvent[]>([]);
  const [error, setError] = useState<AdminAuditError | null>(null);
  const [loading, setLoading] = useState(false);
  const [lastSuccessfulRefresh, setLastSuccessfulRefresh] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const authOwner = useAuthStore((state) => state.user?.id);
  const authToken = useAuthStore((state) => state.session?.access_token);
  const isTransitioning = useAuthStore((state) => state.isTransitioning);
  const epoch = captureIdentitySession().epoch;
  const requestRef = useRef(0);
  const liveRef = useRef(false);
  const flightRef = useRef<{ owner: string; epoch: number; request: Promise<void> } | null>(null);

  const clearState = useCallback(() => {
    requestRef.current += 1;
    setEvents([]);
    setError(null);
    setLoading(false);
    setLastSuccessfulRefresh(null);
    setLatencyMs(null);
  }, []);

  useEffect(() => {
    liveRef.current = true;
    return () => { liveRef.current = false; requestRef.current += 1; flightRef.current = null; };
  }, []);

  useEffect(() => {
    flightRef.current = null;
    clearState();
  }, [authOwner, authToken, isTransitioning, epoch, isAuthorized, clearState]);

  const refresh = useCallback(async () => {
    const currentAuth = useAuthStore.getState();
    const session = captureIdentitySession();
    if (!isAuthorized || !ownerId || !supabase || session.owner !== ownerId || currentAuth.user?.id !== ownerId || currentAuth.isTransitioning || !session.current()) {
      clearState();
      return;
    }
    const existing = flightRef.current;
    if (existing?.owner === ownerId && existing.epoch === session.epoch) return existing.request;
    const requestId = ++requestRef.current;
    const capturedToken = currentAuth.session?.access_token;
    const started = performance.now();
    const valid = () => {
      const current = useAuthStore.getState();
      return liveRef.current
        && requestId === requestRef.current
        && session.owner === ownerId
        && current.user?.id === ownerId
        && current.session?.access_token === capturedToken
        && !current.isTransitioning
        && session.current();
    };
    const request = (async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await readRecentAdminAudit(supabase, valid);
        if (result === null || !valid()) return;
        setEvents(result);
        setLatencyMs(Math.round(performance.now() - started));
        setLastSuccessfulRefresh(Date.now());
      } catch (cause) {
        if (valid()) {
          setEvents([]);
          setError(auditRequestError(cause));
        }
      } finally {
        if (valid()) setLoading(false);
        else if (liveRef.current && requestId === requestRef.current) setLoading(false);
      }
    })();
    flightRef.current = { owner: ownerId, epoch: session.epoch, request };
    void request.finally(() => {
      if (flightRef.current?.request === request) flightRef.current = null;
    });
    return request;
  }, [clearState, isAuthorized, ownerId]);

  useEffect(() => { void refresh(); }, [refresh, epoch, authOwner, authToken, isTransitioning]);

  return { events, error, loading, lastSuccessfulRefresh, latencyMs, refresh };
}
