export type ConfiguredApplyMethod = 'plex' | 'kometa' | 'both';

/**
 * Where the Staged page writes: the configured default destination, but only when Kometa
 * is bound to the server being browsed. Kometa exports belong to one named Plex server, so
 * on any other server the picks go to the media server alone instead of failing the plan.
 */
export function stagedApplyMethod(
	configured: ConfiguredApplyMethod,
	scope: {
		activeServer: { id: string; type: string } | null;
		kometaServerInstanceId: string | null;
	}
): ConfiguredApplyMethod | 'server' {
	const kometaApplies =
		scope.activeServer?.type === 'plex' && scope.kometaServerInstanceId === scope.activeServer.id;
	return kometaApplies ? configured : 'server';
}
