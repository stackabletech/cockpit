import * as m from '$lib/paraglide/messages.js';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ data }) => ({ ...data, title: m.page_title_trino });
