import { bounded } from './store/saveQueue';

export const ADMIN_CHECK_TIMEOUT_MS = 5_000;

type AdminClient = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => PromiseLike<{ data: unknown }>
      }
    }
  }
};

type AdminQuery = (userId: string) => PromiseLike<{ data: unknown }>;

async function runAdminCheck(query: AdminQuery, userId: string): Promise<boolean> {
  try {
    const { data } = await bounded(query(userId), ADMIN_CHECK_TIMEOUT_MS);
    return Boolean(data);
  } catch {
    // Admin access is fail-closed. A temporary outage must not block regular users.
    return false;
  }
}

export function checkAdminAccount(client: AdminClient | null, userId: string): Promise<boolean> {
  if (!client) return Promise.resolve(false);
  return runAdminCheck(
    (accountId) => client.from('app_admins').select('role').eq('user_id', accountId).maybeSingle(),
    userId,
  );
}

export function checkAdminAccountWithQuery(query: AdminQuery, userId: string): Promise<boolean> {
  return runAdminCheck(query, userId);
}

export type BootstrapResult =
  | { status: 'ready'; isAdmin: boolean }
  | { status: 'stale' }
  | { status: 'error'; error: unknown };

export function createBootstrapController(dependencies: {
  checkAdmin: (userId: string) => Promise<boolean>;
  initializeBill: () => void;
  getCurrentUserId: () => string | undefined;
}) {
  let generation = 0;
  let pendingKey: string | undefined;
  let pending: Promise<BootstrapResult> | undefined;

  const start = (userId: string): Promise<BootstrapResult> => {
    if (pendingKey === userId && pending) return pending;
    const requestGeneration = ++generation;
    pendingKey = userId;
    pending = (async () => {
      const isAdmin = await dependencies.checkAdmin(userId);
      if (requestGeneration !== generation || dependencies.getCurrentUserId() !== userId) {
        return { status: 'stale' };
      }
      if (!isAdmin) {
        try {
          dependencies.initializeBill();
        } catch (error) {
          return { status: 'error', error };
        }
      }
      return { status: 'ready', isAdmin };
    })();
    return pending;
  };

  const invalidate = () => {
    generation += 1;
    pendingKey = undefined;
    pending = undefined;
  };

  return { start, invalidate };
}
