import type { PageServerLoad } from './$types';
import { loadReplacedArtwork } from '$lib/server/replaced-artwork-runtime';

export const load: PageServerLoad = async () => ({ replaced: await loadReplacedArtwork() });
