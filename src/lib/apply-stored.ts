async function post(url: string, body: unknown) {
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.ok) throw new Error(String(response.status));
	return response.json();
}

/** Apply every pick saved for these titles. Null when there was nothing to apply. */
export async function applyStoredPicks(itemIds: number[]): Promise<number | null> {
	const plan = await post('/api/apply/preview', { itemIds, method: 'server', selection: 'stored' });
	if (!plan.planId) return null;
	return (await post('/api/apply', { planId: plan.planId, digest: plan.digest })).jobId;
}

export { post as postJson };
