import type { LayoutServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { storageBrowserEnabled } from '$lib/server/feature-flags.js';
import { listConnectionItems } from '$lib/server/storage/connections-db.js';

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!storageBrowserEnabled) {
    error(404, 'Not found');
  }

  locals.logger.debug('loading storage layout');

  const userId = locals.user?.id;
  if (!userId) {
    return { connected: false, buckets: [] as string[], connectionType: null, connections: [] };
  }

  const connections = await listConnectionItems(userId);

  return {
    connected: false,
    buckets: [] as string[],
    connectionType: null,
    connections,
    activeConnectionId: locals.session?.activeStorageConnectionId ?? null
  };
};
