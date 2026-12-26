const PROVIDER_LABELS: Record<string, string> = {
	mediux: 'MediUX',
	tmdb: 'TMDB',
	fanarttv: 'Fanart.tv',
	theposterdb: 'ThePosterDB'
};

export function providerLabel(id: string, unknown = id): string {
	return PROVIDER_LABELS[id] ?? unknown;
}
