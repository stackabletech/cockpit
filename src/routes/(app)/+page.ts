import * as m from '$lib/paraglide/messages.js';
import type { PageLoad } from './$types';

export const load: PageLoad = () => ({ title: m.page_title_dashboard });
