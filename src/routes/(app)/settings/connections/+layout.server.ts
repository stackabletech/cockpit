import type { LayoutServerLoad } from './$types';
import { listConnectionItems } from '$lib/server/storage/connections-db.js';

// The list page and the edit pages' sidebar share this list.
export const load: LayoutServerLoad = async ({ locals }) => {
  locals.logger.debug('loading storage connections');

  const userId = locals.user?.id;
  return { connections: userId ? await listConnectionItems(userId) : [] };
};
