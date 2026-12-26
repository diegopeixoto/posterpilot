async function post(url: string, body: unknown) {
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.ok) throw new Error(String(response.status));
	return response.json();
}

/**
 * Apply every pick saved for these titles. Null when there was nothing to apply. Without
 * `method` the configured default destination is used (media server, Kometa, or both).
 */
export async function applyStoredPicks(
	itemIds: number[],
	method?: 'server'
): Promise<number | null> {
	const plan = await post('/api/apply/preview', {
		itemIds,
		selection: 'stored',
		...(method ? { method } : {})
	});
	if (!plan.planId) return null;
	return (await post('/api/apply', { planId: plan.planId, digest: plan.digest })).jobId;
}

export { post as postJson };
