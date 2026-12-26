import { type Handle, type HandleServerError, json, redirect } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { env } from '$env/dynamic/private';
import { db, migrateDb, restoreBootResult } from '$lib/server/db';
import { recoverInterruptedRevisionGroups } from '$lib/server/artwork-revisions/group-recovery';
import { finalizeApplicationRestoreBoot } from '$lib/server/backups/restore-boot';
import { enqueueJobDetailed, markInterruptedJobs } from '$lib/server/jobs/runner';
import {
	configureAutomationScheduler,
	startAutomationScheduler
} from '$lib/server/automation/scheduler-runtime';
import { materializeLegacyServerInstanceAtBoot } from '$lib/server/server-instances/legacy-boot';
import { paraglideMiddleware } from '$lib/paraglide/server';
import { registerServerLocaleStrategy } from '$lib/i18n/strategy.server';
import { getAuthState, resolveConfig } from '$lib/server/config';
import { pruneHttpCache } from '$lib/server/http';
import { httpCachePruneCutoff } from '$lib/server/http/parsed-cache';
import { warnIfKeyFileInsecure } from '$lib/server/secrets/key';
import { bypassesAuthStateLookup, unauthenticatedOutcome } from '$lib/server/auth/guard';
import { decideLocalBypass } from '$lib/server/auth/local-address';
import { verifySessionToken } from '$lib/server/auth/session';
import { getSessionKey, issueSessionCookie, SESSION_COOKIE } from '$lib/server/auth/server';
import { pruneOperationPlans } from '$lib/server/plans/operation-plan-store';
import { maintenanceMode } from '$lib/server/maintenance';
import { maintenanceBlocksRequest } from '$lib/server/maintenance-http';
import { reconcileThumbCacheDisk } from '$lib/server/posters/thumb-cache';
import { rememberKnownTitles } from '$lib/server/jobs/new-titles';
import { getAppearanceState } from '$lib/server/appearance';
import { formatRequestError } from '$lib/server/db/error-detail';

// Run database migrations once at server startup, before any request is handled.
await migrateDb();

// A staged restore is not committed until migrations and local readiness pass.
// On failure the pending marker remains, so the next boot restores rollback state.
await finalizeApplicationRestoreBoot(restoreBootResult);

// Preserve the existing environment/persisted single-server connection as the
// protected default instance before any scoped job or request can resolve it.
await materializeLegacyServerInstanceAtBoot();

// Migration 0008 wiped the thumbnail index (credential-bearing cached URLs must
// not survive) but could not touch the files; drop any bytes with no index row
// before requests or recovered jobs can write new entries.
await reconcileThumbCacheDisk().catch(() => undefined);

// Titles already in the library are not "new"; only ones synced from here on are.
await rememberKnownTitles(db);

// Titles already in the library are not "new"; only ones synced from here on are.
await rememberKnownTitles(db);

// Mutation previews are ephemeral and may freeze sensitive configuration. Remove
// expired plans immediately and consumed plans after a short audit/debug window.
const PLAN_CONSUMED_RETENTION_MS = 24 * 60 * 60 * 1000;
const PLAN_PRUNE_INTERVAL_MS = 60 * 60 * 1000;
async function pruneEphemeralPlans(): Promise<void> {
	await pruneOperationPlans({
		consumedBefore: new Date(Date.now() - PLAN_CONSUMED_RETENTION_MS)
	});
}
await pruneEphemeralPlans();
const operationPlanPruner = setInterval(() => {
	void pruneEphemeralPlans().catch(() => undefined);
}, PLAN_PRUNE_INTERVAL_MS);
operationPlanPruner.unref();

// Cached HTTP responses are only ever overwritten, never removed, so without this the
// cache grows with every title and provider ever looked up. Drop rows past every
// caller's freshness window (see httpCachePruneCutoff) on the same hourly cadence.
async function pruneExpiredHttpCache(): Promise<void> {
	const config = await resolveConfig();
	await pruneHttpCache(httpCachePruneCutoff(new Date(), config.httpCacheTtlDays));
}
await pruneExpiredHttpCache().catch(() => undefined);
const httpCachePruner = setInterval(() => {
	void pruneExpiredHttpCache().catch(() => undefined);
}, PLAN_PRUNE_INTERVAL_MS);
httpCachePruner.unref();

// Configure scheduling before durable recovery can resume a sync that emits an
// automation event. The scheduler module deliberately does not import the worker.
configureAutomationScheduler((payload, options) => enqueueJobDetailed(payload, options));

// Re-enter durable pending/retry work and recover only expired worker leases.
await markInterruptedJobs();

// Request-scoped undo/upload groups have no job to recover them: a restart
// mid-execution leaves them `pending` forever. Close them from the outcomes
// recorded before the interruption so history never shows a phantom run.
await recoverInterruptedRevisionGroups(db).catch(() => undefined);

// Poll persisted interval/calendar occurrences after recovery. The timer is
// unreferenced so it never delays process shutdown.
startAutomationScheduler();

// Boot-time hygiene: warn if the encryption key file is group/world-accessible.
warnIfKeyFileInsecure();

// Register the highest-precedence "custom-setting" locale strategy (reads the
// persisted `language` app setting) before any request is handled.
registerServerLocaleStrategy();

/**
 * Optional authentication guard. Runs before Paraglide. Resolves the effective auth
 * mode (env override + fail-open guard live in `getAuthState`), applies the `local`
 * bypass, verifies the session cookie, and enforces the route guard: public routes
 * pass through, other APIs get `401` JSON, other pages redirect to `/login`.
 */
const handleAuth: Handle = async ({ event, resolve }) => {
	// Probes must remain reachable when the settings database is unavailable.
	// Other public routes still need the real auth state: setting `authMode` to
	// disabled for `/login` makes its loader redirect away from the login form.
	if (bypassesAuthStateLookup(event.url.pathname)) {
		event.locals.authMode = 'disabled';
		event.locals.authed = true;
		event.locals.authUser = null;
		return resolve(event);
	}

	const auth = await getAuthState();
	event.locals.authMode = auth.mode;
	event.locals.authed = false;
	event.locals.authUser = null;

	// Auth off → everything is allowed; nothing to check.
	if (auth.mode === 'disabled') {
		event.locals.authed = true;
		return resolve(event);
	}

	// `local` mode: local addresses always win (bypass unconditionally). Fail-closed
	// behind a proxy that isn't explicitly trusted.
	if (auth.mode === 'local') {
		const headers = event.request.headers;
		const hasForwardedHeader = headers.has('x-forwarded-for') || headers.has('forwarded');
		let clientAddress: string | null = null;
		try {
			clientAddress = event.getClientAddress();
		} catch {
			// getClientAddress() can throw; leave clientAddress null (treated as non-local).
		}
		const bypass = decideLocalBypass({
			clientAddress,
			addressHeaderConfigured: !!env.ADDRESS_HEADER && env.ADDRESS_HEADER !== '',
			hasForwardedHeader
		});
		if (bypass) {
			event.locals.authed = true;
			return resolve(event);
		}
	}

	// Verify the session cookie.
	const now = Date.now();
	const token = event.cookies.get(SESSION_COOKIE);
	const verified = verifySessionToken(token, auth.sessionVersion, getSessionKey(), now);
	if (verified) {
		event.locals.authed = true;
		event.locals.authUser = verified.payload.u;
		// Sliding expiry: re-issue an active-but-aging token so the user never expires.
		if (verified.needsRefresh) {
			issueSessionCookie(
				event.cookies,
				verified.payload.u,
				auth.sessionVersion,
				event.url.protocol === 'https:',
				now
			);
		}
		return resolve(event);
	}

	// Unauthenticated — decide how to reject based on the route class.
	const outcome = unauthenticatedOutcome(event.url.pathname, event.url.pathname + event.url.search);
	if (outcome.action === 'pass') return resolve(event);
	if (outcome.action === 'reject') return json({ error: 'unauthorized' }, { status: 401 });
	throw redirect(303, outcome.location);
};

// Once a restore is staged (maintenance mode), every write would be silently
// discarded by the boot-time database swap. Individual runtimes assert this
// invariant too, but the blanket gate here means new endpoints inherit it
// instead of each author having to remember `assertMutationsAllowed()`.
const handleMaintenance: Handle = async ({ event, resolve }) => {
	if (maintenanceMode() && maintenanceBlocksRequest(event.url.pathname, event.request.method)) {
		return json({ error: { code: 'maintenance_mode' } }, { status: 503 });
	}
	return resolve(event);
};

/**
 * Baseline security response headers on every response. HSTS only over HTTPS (an
 * HTTP LAN install must not receive it), mirroring the conditional `Secure` cookie.
 */
const handleSecurityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
	response.headers.set('Referrer-Policy', 'same-origin');
	response.headers.set('X-Robots-Tag', 'noindex');
	if (event.url.protocol === 'https:') {
		response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	}
	return response;
};

/**
 * Resolve the active locale per request via Paraglide (custom-setting setting →
 * Accept-Language → English) and make it the ambient locale for SSR. The resolved
 * locale is stashed on `event.locals` for the root layout load.
 */
const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		event.locals.locale = locale;
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) => html.replace('%lang%', locale)
			}
		);
	});

/**
 * Log the whole cause chain for an unhandled request error.
 *
 * SvelteKit's default prints the thrown error alone, which for a database failure
 * is drizzle's `Failed query: <sql>` wrapper — the SQLite code saying *why* sits
 * on `cause` and never reaches the log. Issue #91 arrived as 815 of those with no
 * recoverable code, leaving lock contention and a connection that could not be
 * opened impossible to tell apart from the container's stdout.
 *
 * The returned shape is unchanged, so nothing new is exposed to the client: the
 * detail is written to the server log only.
 */
export const handleError: HandleServerError = ({ error, event, status }) => {
	// 404s are routine and would drown the log; everything else is a real fault.
	if (status !== 404) {
		console.error(formatRequestError(error, event.request.method, event.url.pathname));
	}
	return { message: 'Internal Error' };
};

/**
 * Inject the resolved appearance into the `<html>` tag during SSR (data-theme +
 * inline `--pp-*` overrides via the `%themeattrs%` placeholder in app.html), so
 * the first paint already matches the saved theme — no flash of the default.
 */
const handleTheme: Handle = async ({ event, resolve }) => {
	// Only page responses carry the `%themeattrs%` placeholder; skip API calls.
	if (event.url.pathname.startsWith('/api/')) return resolve(event);
	// One settings read per page request: stashed on locals so the root layout
	// load reuses it instead of querying again.
	const state = await getAppearanceState();
	event.locals.appearance = state;
	const { settings: appearance, resolved } = state;
	const escapeAttr = (value: string) =>
		value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
	const style = Object.entries(resolved.vars)
		.map(([key, value]) => `${key}:${escapeAttr(value)}`)
		.join(';');
	const attrs = ` data-theme="${resolved.dataTheme}"${style ? ` style="${style}"` : ''}`;
	// Theme CSS (from a custom theme) then the user's own customCss escape hatch:
	// both validated on write (size-capped, no `</style>`), injected verbatim in
	// that order so the user's CSS wins the cascade.
	const themeCss = resolved.css ? `<style id="pp-theme-css">${resolved.css}</style>` : '';
	const customCss = appearance.customCss
		? `<style id="pp-custom-css">${appearance.customCss}</style>`
		: '';
	return resolve(event, {
		transformPageChunk: ({ html }) =>
			html.replace('%themeattrs%', attrs).replace('</head>', `${themeCss}${customCss}</head>`)
	});
};

export const handle: Handle = sequence(
	handleSecurityHeaders,
	handleAuth,
	handleMaintenance,
	handleParaglide,
	handleTheme
);
