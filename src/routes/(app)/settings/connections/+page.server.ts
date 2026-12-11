import { redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import { deleteConnectionAction } from '$lib/server/storage/delete-connection-action.js';

export const actions: Actions = {
  deleteConnection: async (event) => {
    const failure = await deleteConnectionAction(event);
    if (failure) return failure;
    redirect(303, '/settings/connections');
  }
};
