/**
 * The name a title goes by in a list: its title, with the year and the edition
 * that tell it apart from another copy of the same film.
 *
 * "Blade Runner (1982, Final Cut)", "Blade Runner (1982)", "Blade Runner (Final Cut)".
 */
export function itemDisplayName(item: {
	title: string;
	year?: number | null;
	edition?: string | null;
}): string {
	const details = [item.year, item.edition].filter(Boolean).join(', ');
	return details ? `${item.title} (${details})` : item.title;
}
