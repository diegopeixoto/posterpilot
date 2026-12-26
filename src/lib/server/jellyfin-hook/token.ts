import { createHmac, timingSafeEqual } from 'node:crypto';

const PURPOSE = 'posterpilot:jellyfin-hook:v1';

/** The secret part of the address Jellyfin calls: stable, and derived so it needs no storage. */
export function hookToken(masterKey: Buffer): string {
	return createHmac('sha256', masterKey).update(PURPOSE).digest('base64url');
}

export function isHookToken(token: string, masterKey: Buffer): boolean {
	const expected = Buffer.from(hookToken(masterKey));
	const given = Buffer.from(token);
	return given.length === expected.length && timingSafeEqual(given, expected);
}
