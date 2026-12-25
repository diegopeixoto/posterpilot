/**
 * A permanent HTTP failure (a 4xx other than 429), carrying the status so callers can tell
 * "not found" apart from "blocked" without parsing the message. Kept in its own module so
 * tests that mock the HTTP layer can still throw the real class.
 */
export class HttpStatusError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'HttpStatusError';
	}
}
