import { nativeClient } from './nativeClients';

export type Installation = { installation_id: string; client_id: string; epoch: number; created: number; refreshed: number; idle_expires: number; absolute_expires: number; revoked: number | null; scope: 'native:profile'; status: 'active' | 'expired' | 'revoked' };
export function installationList(result: unknown): Installation[] {
  const rows = (result as { installations?: unknown })?.installations;
  if (!Array.isArray(rows) || rows.length > 1000 || rows.some(row => !row || typeof row !== 'object'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(row.installation_id)
      || !nativeClient(row.client_id) || row.scope !== 'native:profile' || !Number.isSafeInteger(row.epoch) || row.epoch < 1
      || !['active','expired','revoked'].includes(row.status)
      || ['created','refreshed','idle_expires','absolute_expires'].some(key => typeof row[key] !== 'number' || !Number.isFinite(row[key]) || row[key] < 0)
      || (row.revoked !== null && (typeof row.revoked !== 'number' || !Number.isFinite(row.revoked))))) throw Error('The connected-app list could not be confirmed.');
  return rows;
}
