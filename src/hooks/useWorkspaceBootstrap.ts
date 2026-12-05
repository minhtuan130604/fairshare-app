import { useEffect, useRef, useState } from 'react';
import { captureIdentitySession } from '../lib/accountIdentity';
import { supabase } from '../lib/supabase';
import { checkAdminAccountWithQuery, createBootstrapController } from '../appInitialization';
import { useAuthStore } from '../store/useAuthStore';

// Bootstrap remains scoped to the current identity epoch, independent of UI routing.
export function useWorkspaceBootstrap(userId: string | undefined, identityEpoch: number, initializeNewBill: () => void) {
  const [isAdminAccount, setIsAdminAccount] = useState<boolean | null>(null);
  const [adminUserId, setAdminUserId] = useState<string | undefined>();
  const [adminEpoch, setAdminEpoch] = useState<number | undefined>();
  const [bootstrapError, setBootstrapError] = useState(false);
  const bootstrapControllerRef = useRef<ReturnType<typeof createBootstrapController> | null>(null);

  // Admin is optional for the standard workspace and must fail closed.
  useEffect(() => {
    if (!userId) {
      bootstrapControllerRef.current?.invalidate();
      return;
    }

    const session = captureIdentitySession();
    setIsAdminAccount(null);
    setAdminUserId(undefined);
    const controller = createBootstrapController({
      checkAdmin: (accountId) => checkAdminAccountWithQuery(
        (adminUserId) => supabase
          ? supabase.from('app_admins').select('role').eq('user_id', adminUserId).maybeSingle()
          : Promise.resolve({ data: null }),
        accountId,
      ),
      initializeBill: () => initializeNewBill(),
      getCurrentUserId: () => useAuthStore.getState().user?.id,
    });
    bootstrapControllerRef.current = controller;
    setBootstrapError(false);

    void controller.start(userId).then((result) => {
      if (result.status === 'stale' || !session.current() || useAuthStore.getState().user?.id !== userId) return;
      if (result.status === 'error') {
        setBootstrapError(true);
        return;
      }
      setIsAdminAccount(result.isAdmin);
      setAdminUserId(userId);
      setAdminEpoch(session.epoch);
    });

    return () => controller.invalidate();
  }, [initializeNewBill, userId, identityEpoch]);

  const retryBootstrap = () => {
    if (!userId || !bootstrapControllerRef.current) return;
    setBootstrapError(false);
    if (bootstrapError) setIsAdminAccount(null);
    bootstrapControllerRef.current.invalidate();
    const session = captureIdentitySession();
    void bootstrapControllerRef.current.start(userId).then((result) => {
      if (!session.current() || session.owner !== userId) return;
      if (result.status === 'error') setBootstrapError(true);
      else if (result.status === 'ready') {
        setIsAdminAccount(result.isAdmin);
        setAdminUserId(userId);
        setAdminEpoch(session.epoch);
      }
    });
  };
  return { isAdminAccount, adminUserId, adminEpoch, bootstrapError, retryBootstrap };
}
