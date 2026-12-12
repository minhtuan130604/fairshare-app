// Build-time guard, not a database authorization boundary.
export const FINANCIAL_FLAGS = Object.freeze([
  'VITE_FINANCIAL_SAVE_V2',
  'VITE_FINANCIAL_EDIT_V2',
  'VITE_FINANCIAL_AUTOSAVE_V2',
  'VITE_FINANCIAL_PAYMENT_V2_PREVIEW',
  'VITE_FINANCIAL_PAYMENT_V2_ACTIONS',
]);
const LEGACY_FLAG = 'VITE_LEGACY_CAS_R22';
const PRODUCTION_HOST = 'rywxyndbvsruvmzyvqsj.supabase.co';

function originOf(raw) {
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      if (!['http:', 'https:'].includes(url.protocol)) return null;
    } else if (url.protocol !== 'https:' || url.port || !/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname)) {
      return null;
    }
    if (url.hostname === PRODUCTION_HOST) return null;
    return url.origin;
  } catch { return null; }
}

function reject(reason) {
  // Never include environment values, URLs or keys in errors.
  throw new Error(`[FairShare release guard] ${reason}`);
}

export function assertFinancialReleaseEnvironment({ mode, env, deployment, stagingOrigin }) {
  for (const flag of [...FINANCIAL_FLAGS, LEGACY_FLAG]) {
    const value = env[flag];
    if (value !== undefined && value !== '' && value !== 'false' && value !== 'true') {
      reject(`Invalid boolean for ${flag}`);
    }
  }
  const enabled = flag => env[flag] === 'true';
  if (enabled(LEGACY_FLAG)) {
    if (mode !== 'financial-staging' || deployment === 'production' ||
        (deployment && deployment !== 'development' && deployment !== 'preview') ||
        !originOf(env.VITE_SUPABASE_URL) || originOf(env.VITE_SUPABASE_URL) !== originOf(stagingOrigin) ||
        FINANCIAL_FLAGS.some(enabled)) {
      reject('Legacy CAS requires an approved isolated staging origin and V2 flags off');
    }
  }
  if (!FINANCIAL_FLAGS.some(enabled)) return;
  if (deployment === 'production' || mode !== 'financial-staging') {
    reject('Financial V2 requires explicit financial-staging mode and a non-production deployment');
  }
  if (deployment && deployment !== 'preview' && deployment !== 'development') {
    reject('Unknown deployment environment');
  }
  const actual = originOf(env.VITE_SUPABASE_URL);
  const expected = originOf(stagingOrigin);
  if (!actual || !expected || actual !== expected) {
    reject('Financial staging requires an exact approved isolated Supabase origin');
  }
  if (enabled('VITE_FINANCIAL_EDIT_V2') && !enabled('VITE_FINANCIAL_SAVE_V2')) {
    reject('Financial edit requires save');
  }
  if (enabled('VITE_FINANCIAL_AUTOSAVE_V2') && !enabled('VITE_FINANCIAL_EDIT_V2')) {
    reject('Financial autosave requires edit');
  }
  if (enabled('VITE_FINANCIAL_PAYMENT_V2_ACTIONS') && !enabled('VITE_FINANCIAL_PAYMENT_V2_PREVIEW')) {
    reject('Financial payment actions require preview');
  }
}
