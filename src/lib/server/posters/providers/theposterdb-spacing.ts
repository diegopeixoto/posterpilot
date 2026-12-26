import { createRequestSpacing } from './request-spacing';

/**
 * ThePosterDB publishes no limits, so searches and downloads share one queue: requests
 * that reach the site are a second apart.
 */
export const thePosterDbSpacing = createRequestSpacing(1_000);
