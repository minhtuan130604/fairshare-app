import { useShallow } from 'zustand/react/shallow';
import { useEffect, useRef, useState } from 'react';
import { billSaveRevision, useBillStore } from '../store/useBillStore';
import { useAuthStore } from '../store/useAuthStore';
import { isVersionedBill } from '../utils/billFinancialLifecycle';

type SaveStatus = 'idle' | 'unsaved' | 'queued' | 'saving' | 'saved' | 'error' | 'cancelled' | 'superseded';

export function useAutoSaveBill(debounceMs = 1000) {
  const { currentBill, saveBillToCloud, cloudSave, cloudSaves } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    saveBillToCloud: state.saveBillToCloud,
    cloudSave: state.cloudSave,
    cloudSaves: state.cloudSaves,
  })));
  const { user } = useAuthStore();
  const [status, setStatus] = useState<SaveStatus>('idle');
  const baseline = useRef({ identity: '', revision: '' });
  useEffect(() => {
    let active = true;
    let hide: ReturnType<typeof setTimeout> | undefined;
    if (!user || !currentBill || isVersionedBill(currentBill) || currentBill.isSharedBill ||
        (!currentBill.items?.length && !currentBill.members?.length && !currentBill.expenses?.length)) {
      baseline.current = { identity: '', revision: '' };
      setStatus('idle');
      return;
    }
    const identity = user.id + ':' + currentBill.id;
    const revision = billSaveRevision(currentBill);
    if (baseline.current.identity !== identity) {
      // Hydration is a comparison baseline, never an acknowledgement.
      baseline.current = { identity, revision };
      setStatus('idle');
      return;
    }
    if (baseline.current.revision === revision) return;
    setStatus('unsaved');
    const timer = setTimeout(async () => {
      setStatus('queued');
      try {
        const result = await saveBillToCloud(currentBill);
        if (!active || useAuthStore.getState().user?.id !== user.id ||
            useBillStore.getState().currentBill?.id !== currentBill.id ||
            billSaveRevision(useBillStore.getState().currentBill!) !== revision) return;
        if (result.status === 'saved') {
          baseline.current.revision = revision;
          setStatus('saved');
          hide = setTimeout(() => setStatus('idle'), 1800);
        } else {
          setStatus(result.status === 'skipped' ? 'idle' : result.status);
        }
      } catch {
        if (active) setStatus('error');
      }
    }, debounceMs);
    return () => { active = false; clearTimeout(timer); clearTimeout(hide); };
  }, [currentBill, user, debounceMs, saveBillToCloud]);
  const scopedSave = user && currentBill ? cloudSaves?.[user.id + ':' + currentBill.id] || cloudSave : cloudSave;
  const matchingSave = user && currentBill && !isVersionedBill(currentBill) && scopedSave?.ownerId === user.id &&
    scopedSave.billId === currentBill.id && scopedSave.revision === billSaveRevision(currentBill) ? scopedSave : null;
  // Reconnect recovery can acknowledge the current draft outside this hook.
  // Do not continue showing its earlier error after an exact scoped success.
  const recovered = import.meta.env.MODE === 'financial-staging' && import.meta.env.VITE_LEGACY_CAS_R22 === 'true' &&
    matchingSave?.status === 'saved' && ['error', 'queued', 'saving', 'unsaved'].includes(status);
  const visibleStatus = isVersionedBill(currentBill) || recovered ? 'idle' : matchingSave && ['queued', 'saving', 'error'].includes(matchingSave.status)
    ? matchingSave.status as SaveStatus : status;
  return { status: visibleStatus, syncError: matchingSave?.error || null };
}
