import { useLayoutEffect, useRef, useState } from 'react';
import { captureIdentitySession } from '../lib/accountIdentity';
import { useAuthStore } from '../store/useAuthStore';

// Admin operations share one lane and discard responses from previous identities or mounts.
export function useAdminOperation(ownerId: string | undefined) {
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const operationRef = useRef(false);
  const liveRef = useRef(false);
  const lifecycleRef = useRef(0);
  useLayoutEffect(() => {
    liveRef.current = true;
    return () => { liveRef.current = false; lifecycleRef.current++; operationRef.current = false; };
  }, []);
  const begin = () => {
    const session = captureIdentitySession();
    if (operationRef.current || !liveRef.current || !ownerId || session.owner !== ownerId || useAuthStore.getState().isTransitioning) return null;
    const lifecycle = lifecycleRef.current;
    operationRef.current = true;
    setBusy(true);
    setActionError('');
    return () => liveRef.current && lifecycleRef.current === lifecycle && session.current() && !useAuthStore.getState().isTransitioning;
  };
  const finish = (current: () => boolean) => {
    if (current()) { operationRef.current = false; setBusy(false); }
  };

  return { actionError, setActionError, busy, begin, finish };
}
