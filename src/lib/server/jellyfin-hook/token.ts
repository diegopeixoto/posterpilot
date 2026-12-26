import { createHmac, timingSafeEqual } from 'node:crypto';

/** What a secret opens. Each address gets its own, so leaking one does not open the others. */
type Purpose = 'jellyfin-hook' | 'jellyfin-picker' | `picker-image:${number}`;

/** The secret part of an address Jellyfin calls: stable, and derived so it needs no storage. */
export function hookToken(masterKey: Buffer, purpose: Purpose = 'jellyfin-hook'): string {
	return createHmac('sha256', masterKey).update(`posterpilot:${purpose}:v1`).digest('base64url');
}

export function isHookToken(
	token: string,
	masterKey: Buffer,
	purpose: Purpose = 'jellyfin-hook'
): boolean {
	const expected = Buffer.from(hookToken(masterKey, purpose));
	const given = Buffer.from(token);
	return given.length === expected.length && timingSafeEqual(given, expected);
}
