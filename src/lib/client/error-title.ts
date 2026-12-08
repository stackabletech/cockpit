import * as m from '$lib/paraglide/messages.js';

/** Translated title for an HTTP error status. */
export function errorTitle(status: number): string {
  if (status === 404) return m.error_not_found_title();
  if (status === 403) return m.error_forbidden_title();
  return m.error_generic_title();
}
