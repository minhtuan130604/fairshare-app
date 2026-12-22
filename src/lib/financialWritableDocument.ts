const serverManagedKeys = new Set(['transfer_confirmations','settled_transfers','isSharedBill',
  '__historyProjection','save_revision_token','sharedBy','shareId']);
function orderedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedJson);
  if (value !== null && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(row).sort().map(key => [key, orderedJson(row[key])]));
  }
  return value;
}
export function writableDocument(value: Readonly<Record<string, unknown>>, owner: string, bill: string, title: string) {
  const clean = Object.fromEntries(Object.entries(value).filter(([key]) => !serverManagedKeys.has(key)));
  return JSON.stringify(orderedJson({ ...clean, id: bill, title, user_id: owner }));
}
