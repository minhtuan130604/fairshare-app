import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export function createAdminClient(url, key) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function structureOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value !== 'object') return typeof value;
  return Object.keys(value).sort();
}

export function authAdminDiagnostic(result) {
  const error = result?.error;
  return {
    status: error?.status ?? error?.statusCode ?? null,
    errorCode: error?.code ?? null,
    errorMessage: error?.message ?? null,
    responseStructure: { result: structureOf(result), data: structureOf(result?.data), user: structureOf(result?.data?.user), error: structureOf(error) },
  };
}

export function formatAuthAdminFailure(result, context) {
  const diagnostic = authAdminDiagnostic(result);
  return context + ' failed (status=' + (diagnostic.status ?? 'unknown') + ', code=' + (diagnostic.errorCode ?? 'unknown') + ', message=' + (diagnostic.errorMessage ?? 'unknown') + ', response=' + JSON.stringify(diagnostic.responseStructure) + ')';
}

export async function provisionSyntheticAccount({ client, email, password, label, invocationId = randomUUID(), syntheticIdentifier = email, onCreated, log = console.log }) {
  log('ACCOUNT_PROVISION_START invocation=' + invocationId + ' synthetic=' + syntheticIdentifier + ' label=' + label);
  const result = await client.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { fairshare_r72: true, label, syntheticIdentifier, invocationId } });
  const userId = result?.data?.user?.id;
  if (userId) {
    onCreated?.({ id: userId, email, password, label, invocationId, syntheticIdentifier });
    log('ACCOUNT_PROVISION_CREATED invocation=' + invocationId + ' synthetic=' + syntheticIdentifier + ' userId=' + userId);
  }
  if (result?.error) throw new Error(formatAuthAdminFailure(result, 'staging auth.admin.createUser'));
  if (!userId) throw new Error(formatAuthAdminFailure(result, 'staging auth.admin.createUser malformed response'));
  return { id: userId, email, password, label, invocationId, syntheticIdentifier };
}
