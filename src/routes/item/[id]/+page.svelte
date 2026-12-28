<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto, invalidate, invalidateAll } from '$app/navigation';
	import type { PosterCandidate } from '$lib/server/db/schema';
	import type { SetGroups } from '$lib/posters/season-groups';
	import FavouriteCreatorButton from '$lib/components/FavouriteCreatorButton.svelte';
	import PosterShortlist from '$lib/components/PosterShortlist.svelte';
	import { creatorName, styleTier } from '$lib/posters/matching-style';
	import { isRetiredArtworkUrl } from '$lib/posters/retired-links';
	import {
		hasTitleOn,
		shortlistBackgrounds,
		titledFirst,
		shortlistPosters,
		suggestedStyle,
		type ShortlistEntry
	} from '$lib/posters/shortlist';
	import {
		ALL_PROVIDERS,
		ARTWORK_TABS,
		artworkTabCounts,
		buildSetCards,
		filterCardsByProvider,
		isPortraitArtwork,
		kindTabPanes,
		mosaicRows,
		providerCounts,
		resolveArtworkTab,
		setDetailPanes,
		tabSeasons,
		type ArtworkPane,
		type ArtworkTab,
		type SetCard
	} from '$lib/posters/artwork-tabs';
	import {
		ARTWORK_LANGUAGE_CHOICE_SAVED,
		CANDIDATE_DISCLOSURE_BATCH_SIZE,
		artworkLanguageName,
		availableArtworkLanguages,
		disclosureState,
		isLanguageFallbackCandidate,
		itemArtworkLanguagePolicy,
		nextDisclosureLimit,
		summarizeCandidateLanguages,
		visibleArtworkCandidates,
		type ArtworkLanguageChoice
	} from '$lib/posters/candidate-disclosure';
	import {
		artworkLanguageCode,
		ARTWORK_LANGUAGE_ANY,
		resolveArtworkLanguagePolicy
	} from '$lib/tmdb-artwork-language';
	import {
		findEquivalentStagedArtworkCandidate,
		stagedArtworkMatchesCandidate,
		toggleStagedArtworkCandidate
	} from '$lib/posters/selection-match';
	import { coverageBreakdown, coverageOccurrenceReport } from '$lib/coverage-presentation';
	import { providerLabel } from '$lib/provider-label';
	import { m } from '$lib/paraglide/messages';
	import CoverageBadge from '$lib/components/CoverageBadge.svelte';
	import JobProgress from '$lib/components/JobProgress.svelte';
	import ApplySkipReasons from '$lib/components/ApplySkipReasons.svelte';
	import ManualTmdbMatch from '$lib/components/ManualTmdbMatch.svelte';
	import ArtworkTimeline from '$lib/components/ArtworkTimeline.svelte';
	import ArtworkUndoDialog from '$lib/components/ArtworkUndoDialog.svelte';
	import ArtworkPreviewDialog from '$lib/components/ArtworkPreviewDialog.svelte';
	import type { PublicJobProgress } from '$lib/job-progress';
	import { jobStatusLabel } from '$lib/job-labels';
	import {
		canConfirmApplyAndNext,
		canRetryApplyNextCompletion,
		completesReviewRun,
		isFullySuccessfulApply,
		reviewAdvanceTarget,
		shouldAutoConfirmApply
	} from '$lib/review-apply-next';
	import {
		isEditableReviewTarget,
		reviewShortcutForKey,
		reviewShortcutsBlocked
	} from '$lib/review-shortcuts';

	let { data } = $props();

	// svelte-ignore state_referenced_locally
	let selectedPoster = $state<string | null>(data.item.selectedPosterUrl);
	// svelte-ignore state_referenced_locally
	let selectedPosterCandidateId = $state<number | null>(data.item.selectedPosterCandidateId);
	// svelte-ignore state_referenced_locally
	let selectedPosterProvider = $state<string | null>(data.item.selectedPosterProvider);
	// svelte-ignore state_referenced_locally
	let selectedBackground = $state<string | null>(data.item.selectedBackgroundUrl);
	// svelte-ignore state_referenced_locally
	let selectedBackgroundCandidateId = $state<number | null>(
		data.item.selectedBackgroundCandidateId
	);
	// svelte-ignore state_referenced_locally
	let selectedBackgroundProvider = $state<string | null>(data.item.selectedBackgroundProvider);
	// svelte-ignore state_referenced_locally
	let method = $state<'plex' | 'kometa' | 'both'>(data.defaultApplyMethod);
	let busy = $state(false);
	let jobId = $state<number | null>(null);
	let undoJobId = $state<number | null>(null);
	let historyRefresh = $state(0);
	let message = $state<string | null>(null);
	// Whether the current message is an error (drives role="alert" + red styling).
	let messageError = $state(false);
	let reviewBusy = $state(false);
	let advanceAfterApply = $state(false);
	let advanceTargetHref = $state<string | null>(null);
	let finishingAdvance = $state(false);
	let completionRetry = $state<{ jobId: number; targetHref: string } | null>(null);
	// Set by the Stage button, so its message can link to everything waiting.
	let offerStaged = $state(false);
	function setMessage(text: string, isError = false) {
		offerStaged = false;
		message = text;
		messageError = isError;
	}

	function returnToContext(event: MouseEvent) {
		if (!data.canUseHistoryBack || history.length <= 1) return;
		event.preventDefault();
		history.back();
	}

	// Every destination is confirmation-bearing; the plan below is the source of truth.
	let confirmApply = $state(false);
	let applyPreview = $state<{
		planId: string | null;
		digest: string | null;
		summary: {
			skipCount: number;
			destinations: { server: number; kometa: number };
		};
		items: Array<{ skips: Array<{ code: string }> }>;
	} | null>(null);
	const confirmTarget = $derived(
		method === 'both'
			? `${m.apply_target_server()} + Kometa`
			: method === 'kometa'
				? 'Kometa'
				: m.apply_target_server()
	);

	let posterUrlInput = $state('');
	let backgroundUrlInput = $state('');
	let posterFile = $state<File | null>(null);
	let uploadPreview = $state<{
		planId: string;
		digest: string;
		image: { sizeBytes: number; contentType: string; sha256: string };
		expiresAt: string;
	} | null>(null);

	type UndoUiScope =
		| { kind: 'item' }
		| { kind: 'revision'; revisionId: string }
		| { kind: 'season'; season: number };
	interface UndoPreview {
		planId: string;
		digest: string;
		scope: unknown;
		operations: unknown[];
		summary: {
			operationCount: number;
			actionableCount: number;
			unavailableCount: number;
			targetCount: number;
			slotCount: number;
			destinations: { server: number; kometa: number };
			restoreStates: { present: number; absent: number; unavailable: number };
		};
	}
	let undoPreview = $state<UndoPreview | null>(null);
	let undoContextLabel = $state('');
	let undoBusy = $state(false);
	let undoAvailable = $state(false);

	const isShow = $derived(data.item.type === 'show');

	// ---- Season/episode (child) selection state -------------------------------
	// Keyed `kind:season:episode` (episode empty for season-level slots).
	function childKey(kind: string, season: number, episode: number | null): string {
		return `${kind}:${season}:${episode ?? ''}`;
	}
	function hydrateChildren(rows: typeof data.childSelections): Record<string, string> {
		const out: Record<string, string> = {};
		for (const r of rows) out[childKey(r.kind, r.season, r.episode)] = r.url;
		return out;
	}
	function hydrateChildCandidateIds(
		rows: typeof data.childSelections
	): Record<string, number | null> {
		const out: Record<string, number | null> = {};
		for (const r of rows) out[childKey(r.kind, r.season, r.episode)] = r.candidateId;
		return out;
	}
	function hydrateChildProviders(rows: typeof data.childSelections): Record<string, string | null> {
		const out: Record<string, string | null> = {};
		for (const r of rows) out[childKey(r.kind, r.season, r.episode)] = r.provider;
		return out;
	}
	// svelte-ignore state_referenced_locally
	let childSel = $state<Record<string, string>>(hydrateChildren(data.childSelections));
	// svelte-ignore state_referenced_locally
	let childCandidateIds = $state<Record<string, number | null>>(
		hydrateChildCandidateIds(data.childSelections)
	);
	// svelte-ignore state_referenced_locally
	let childProviders = $state<Record<string, string | null>>(
		hydrateChildProviders(data.childSelections)
	);
	function syncSelectionStateFromData() {
		selectedPoster = data.item.selectedPosterUrl;
		selectedPosterCandidateId = data.item.selectedPosterCandidateId;
		selectedPosterProvider = data.item.selectedPosterProvider;
		selectedBackground = data.item.selectedBackgroundUrl;
		selectedBackgroundCandidateId = data.item.selectedBackgroundCandidateId;
		selectedBackgroundProvider = data.item.selectedBackgroundProvider;
		childSel = hydrateChildren(data.childSelections);
		childCandidateIds = hydrateChildCandidateIds(data.childSelections);
		childProviders = hydrateChildProviders(data.childSelections);
	}
	async function recoverSelectionFailure() {
		try {
			await invalidateAll();
		} catch {
			// Keep the last server-rendered snapshot if revalidation itself is unavailable.
		} finally {
			syncSelectionStateFromData();
			setMessage(m.collection_suggestion_failed(), true);
		}
	}
	function isChildStaged(
		kind: string,
		season: number,
		episode: number | null,
		candidate: PosterCandidate
	) {
		const key = childKey(kind, season, episode);
		return stagedArtworkMatchesCandidate(
			{
				url: childSel[key],
				candidateId: childCandidateIds[key],
				provider: childProviders[key]
			},
			candidate
		);
	}
	function isRootStaged(kind: 'poster' | 'background', candidate: PosterCandidate): boolean {
		return stagedArtworkMatchesCandidate(
			{
				url: kind === 'poster' ? selectedPoster : selectedBackground,
				candidateId: kind === 'poster' ? selectedPosterCandidateId : selectedBackgroundCandidateId,
				provider: kind === 'poster' ? selectedPosterProvider : selectedBackgroundProvider
			},
			candidate
		);
	}
	const stagedSeasons = $derived(
		Object.keys(childSel).filter((k) => k.startsWith('poster:') || k.startsWith('background:'))
			.length
	);
	const stagedEpisodes = $derived(
		Object.keys(childSel).filter((k) => k.startsWith('title_card:')).length
	);
	/** Everything the next apply would write: root artwork plus staged seasons and episodes. */
	const stagedPieces = $derived(
		(selectedPoster ? 1 : 0) + (selectedBackground ? 1 : 0) + stagedSeasons + stagedEpisodes
	);
	const hasStaged = $derived(
		Boolean(selectedPoster) ||
			Boolean(selectedBackground) ||
			stagedSeasons > 0 ||
			stagedEpisodes > 0
	);

	// ---- Scored suggestions ---------------------------------------------------
	// A shortlist of posters with a reason each, plus artwork by one creator for the other
	// slots: whoever is already picked here, else the first of the shortlist. A slot that
	// creator has nothing for gets no suggestion. Empty when suggestions are switched off.
	interface SlotSuggestions {
		ids: Set<number>;
		poster: PosterCandidate | null;
		background: PosterCandidate | null;
		seasonPosters: Map<number, PosterCandidate>;
		titleCards: Map<string, PosterCandidate>;
	}
	// Overridden in place when a star is toggled, so staged picks survive.
	let favouriteCreators = $derived(data.favouriteCreators);
	const favouriteNames = $derived(new Set(favouriteCreators.map(creatorName)));

	function computeSuggestions(
		cands: PosterCandidate[],
		shortlist: readonly ShortlistEntry<PosterCandidate>[]
	): SlotSuggestions {
		const out: SlotSuggestions = {
			ids: new Set(),
			poster: null,
			background: null,
			seasonPosters: new Map(),
			titleCards: new Map()
		};
		if (!data.suggestPreselect) return out;
		const posterPick = findEquivalentStagedArtworkCandidate(
			cands.filter((c) => c.kind === 'poster'),
			{
				url: selectedPoster,
				candidateId: selectedPosterCandidateId,
				provider: selectedPosterProvider
			}
		);
		const backgroundPick = findEquivalentStagedArtworkCandidate(
			cands.filter((c) => c.kind === 'background'),
			{
				url: selectedBackground,
				candidateId: selectedBackgroundCandidateId,
				provider: selectedBackgroundProvider
			}
		);
		const style = suggestedStyle(
			cands,
			[posterPick?.id, backgroundPick?.id, ...Object.values(childCandidateIds)],
			shortlist
		);
		const lead = shortlist[0]?.candidate.id;
		// Strictly-better keeps the first-seen candidate on a tie (stable).
		const better = (a: PosterCandidate | null | undefined, b: PosterCandidate) => {
			if (a == null) return true;
			const match = styleTier(a, style) - styleTier(b, style);
			if (match !== 0) return match > 0;
			if (a.id === lead || b.id === lead) return b.id === lead;
			return (b.score ?? 0) > (a.score ?? 0);
		};
		for (const c of cands) {
			if (styleTier(c, style) === 2 || isRetiredArtworkUrl(c.url)) continue;
			if (c.kind === 'poster') {
				if (better(out.poster, c)) out.poster = c;
			} else if (c.kind === 'background') {
				if (better(out.background, c)) out.background = c;
			} else if (c.kind === 'season' && c.season != null) {
				if (better(out.seasonPosters.get(c.season), c)) out.seasonPosters.set(c.season, c);
			} else if (c.kind === 'title_card' && c.season != null && c.episode != null) {
				const k = childKey('title_card', c.season, c.episode);
				if (better(out.titleCards.get(k), c)) out.titleCards.set(k, c);
			}
		}
		if (posterPick) out.poster = posterPick;
		for (const c of [
			out.poster,
			out.background,
			...out.seasonPosters.values(),
			...out.titleCards.values()
		]) {
			if (c) out.ids.add(c.id);
		}
		return out;
	}
	// ---- Artwork language ------------------------------------------------------
	// The saved preference decides what this page shows by default; the picker
	// below is item-local `$state` and deliberately never writes to
	// /api/settings, so choosing a language for one title cannot change the
	// global default.
	let languageChoice = $state<ArtworkLanguageChoice>(ARTWORK_LANGUAGE_CHOICE_SAVED);
	const preferredLanguagePolicy = $derived(
		resolveArtworkLanguagePolicy(data.tmdbArtworkLanguage, data.locale)
	);
	const languagePolicy = $derived(
		itemArtworkLanguagePolicy(languageChoice, preferredLanguagePolicy)
	);
	const preferredLanguageName = $derived(
		preferredLanguagePolicy.mode === 'preferred'
			? artworkLanguageName(preferredLanguagePolicy.language)
			: ''
	);
	const activeLanguageName = $derived(
		languagePolicy.mode === 'preferred' ? artworkLanguageName(languagePolicy.language) : ''
	);
	const showingAllLanguages = $derived(languagePolicy.mode === 'all');
	// Without a saved preference there is no "saved" entry to show, so the picker
	// reads "All languages" — which is exactly what the saved default resolves to.
	const languagePickerValue = $derived(
		languageChoice === ARTWORK_LANGUAGE_CHOICE_SAVED && preferredLanguagePolicy.mode === 'all'
			? ARTWORK_LANGUAGE_ANY
			: languageChoice
	);
	const languageOptions = $derived(
		availableArtworkLanguages(data.candidates, [
			preferredLanguagePolicy.mode === 'preferred' ? preferredLanguagePolicy.language : null,
			languagePolicy.mode === 'preferred' ? languagePolicy.language : null
		])
	);
	// Covers actually tagged with the active language — untagged artwork still
	// shows, so "nothing in Danish" needs its own signal rather than an empty grid.
	const activeLanguageCount = $derived(
		languagePolicy.mode === 'preferred'
			? (languageOptions.find((option) => option.code === languagePolicy.language)?.count ?? 0)
			: 0
	);
	// A persisted pick stays visible under a restricted policy: an automatic
	// language fallback has to be reviewable (and revocable) rather than hidden by
	// the very preference that produced it. Read from the server payload, not from
	// local staging, so picking artwork never makes a tile vanish mid-session.
	const pinnedCandidateIds = $derived(
		new Set(
			[
				data.item.selectedPosterCandidateId,
				data.item.selectedBackgroundCandidateId,
				...data.childSelections.map((row) => row.candidateId)
			].filter((id): id is number => id !== null)
		)
	);
	function visibleCandidatesOf(candidates: PosterCandidate[]): PosterCandidate[] {
		return visibleArtworkCandidates(candidates, languagePolicy, (candidate) =>
			pinnedCandidateIds.has(candidate.id)
		);
	}
	/**
	 * True for a rendered tile the language filter would otherwise have hidden.
	 *
	 * Only pinned picks survive a filter they fail, so only they can carry the
	 * chip. In show-all mode every foreign tile renders by the user's own choice —
	 * flagging them all would bury the one pinned fallback the badge exists to
	 * surface — so pinned picks are judged against the saved preference there.
	 */
	function isLanguageFallback(candidate: PosterCandidate): boolean {
		if (!pinnedCandidateIds.has(candidate.id)) return false;
		return isLanguageFallbackCandidate(
			candidate,
			showingAllLanguages ? preferredLanguagePolicy : languagePolicy
		);
	}
	function candidateLanguageName(candidate: PosterCandidate): string {
		return candidate.languageProvenance === 'tagged'
			? artworkLanguageName(candidate.language)
			: m.item_language_unverified();
	}
	const visibleCandidates = $derived(visibleCandidatesOf(data.candidates));
	const languageSummary = $derived(summarizeCandidateLanguages(data.candidates, languagePolicy));
	// Provider groups re-derived from the filtered inventory so every set count,
	// every grid and every "load more" total describes what is actually reachable.
	const visibleProviderGroups = $derived(
		data.providerGroups.map((group) => ({
			provider: group.provider,
			sets: group.sets
				.map((set) => ({ ...set, candidates: visibleCandidatesOf(set.candidates) }))
				.filter((set) => set.candidates.length > 0),
			language: summarizeCandidateLanguages(
				group.sets.flatMap((set) => set.candidates),
				languagePolicy
			),
			truncatedKinds: data.truncatedKinds[group.provider] ?? []
		}))
	);

	// ---- Progressive disclosure (per provider × set × artwork kind) -------------
	// Undisclosed tiles are not rendered at all: `loading="lazy"` still mounts the
	// element, and a set can carry hundreds of images.
	let disclosureLimits = $state<Record<string, number>>({});
	let disclosureAnnouncement = $state('');
	function disclosureFor(key: string, total: number) {
		return disclosureState(
			disclosureLimits[key] ?? CANDIDATE_DISCLOSURE_BATCH_SIZE,
			total,
			CANDIDATE_DISCLOSURE_BATCH_SIZE
		);
	}
	function revealMore(key: string, total: number) {
		const next = nextDisclosureLimit(
			disclosureLimits[key] ?? CANDIDATE_DISCLOSURE_BATCH_SIZE,
			total,
			CANDIDATE_DISCLOSURE_BATCH_SIZE
		);
		disclosureLimits = { ...disclosureLimits, [key]: next };
		disclosureAnnouncement = m.item_disclosure_announcement({ shown: next, total });
	}

	// Reactive (recomputes after discovery refreshes the candidate list). Fed the
	// language-filtered list so a suggestion is never hidden by the filter.
	const shortlist = $derived(
		data.suggestPreselect
			? shortlistPosters(visibleCandidates, data.item.id, {
					franchise: data.franchiseStyles,
					favourites: favouriteNames,
					habits: data.creatorHabits
				})
			: []
	);
	const suggestions = $derived(computeSuggestions(visibleCandidates, shortlist));
	// Follows the poster only: following a picked backdrop would reorder the row on click.
	/** The language a title on a backdrop should be in: the one artwork is shown in. */
	const titleLanguage = $derived(
		languagePolicy.mode === 'preferred'
			? languagePolicy.language
			: preferredLanguagePolicy.mode === 'preferred'
				? preferredLanguagePolicy.language
				: artworkLanguageCode(data.locale)
	);
	// Remembered for every title; the local value makes the row follow the switch at once.
	let titledChoice = $state<boolean | null>(null);
	let savingTitled = $state(false);
	const preferTitled = $derived(titledChoice ?? data.preferTitledBackdrops);
	const hasTitledBackdrops = $derived(
		visibleCandidates.some(
			(candidate) =>
				candidate.kind === 'background' &&
				titleLanguage !== null &&
				hasTitleOn(candidate, titleLanguage)
		)
	);

	async function setPreferTitled(next: boolean) {
		titledChoice = next;
		savingTitled = true;
		try {
			const response = await fetch('/api/settings', {
				method: 'POST',
				headers: jsonHeaders,
				body: JSON.stringify({ preferTitledBackdrops: String(next) })
			});
			if (!response.ok) throw new Error('not saved');
		} catch {
			titledChoice = !next;
			setMessage(m.settings_save_failed(), true);
		} finally {
			savingTitled = false;
		}
	}

	const backgroundShortlist = $derived(
		data.suggestPreselect
			? shortlistBackgrounds(
					visibleCandidates,
					suggestedStyle(
						visibleCandidates.filter((candidate) => candidate.kind === 'poster'),
						[suggestions.poster?.id],
						shortlist
					),
					{ favourites: favouriteNames, habits: data.creatorHabits },
					preferTitled ? titleLanguage : null
				)
			: []
	);
	const shortlistSections = $derived(
		[
			{
				kind: 'poster' as const,
				title: m.shortlist_title(),
				hint: m.shortlist_hint(),
				entries: shortlist,
				pick: pickPoster
			},
			{
				kind: 'background' as const,
				title: m.shortlist_background_title(),
				hint: preferTitled ? m.shortlist_background_hint_titled() : m.shortlist_background_hint(),
				entries: backgroundShortlist,
				pick: pickBackground
			}
		].filter((section) => section.entries.length)
	);

	async function showAllBackdrops() {
		providerChoice = ALL_PROVIDERS;
		selectTab('backgrounds');
		await tick();
		const tab = document.querySelector<HTMLElement>('[data-artwork-tab="backgrounds"]');
		tab?.focus({ preventScroll: true });
		tab?.scrollIntoView({ block: 'center' });
	}

	/**
	 * Explicitly stage the suggested pick for every slot the user hasn't already chosen,
	 * persisting exactly like a manual pick (children must be persisted for apply
	 * to read them). Only fills EMPTY slots, so it never overrides a real choice.
	 */
	async function stageSuggestions() {
		if (!data.suggestPreselect || busy || finishingAdvance) return;
		busy = true;
		confirmApply = false;
		applyPreview = null;
		advanceAfterApply = false;
		advanceTargetHref = null;
		completionRetry = null;
		const s = suggestions;
		const rootPatch: RootSelectionPatch = {};
		if (!selectedPoster && s.poster) {
			rootPatch.poster = { url: s.poster.url, candidateId: s.poster.id };
		}
		if (!selectedBackground && s.background) {
			rootPatch.background = { url: s.background.url, candidateId: s.background.id };
		}
		const children: {
			kind: string;
			season: number;
			episode: number | null;
			url: string;
			candidateId: number;
			provider: string;
		}[] = [];
		for (const [season, c] of s.seasonPosters) {
			if (!childSel[childKey('poster', season, null)]) {
				children.push({
					kind: 'poster',
					season,
					episode: null,
					url: c.url,
					candidateId: c.id,
					provider: c.provider
				});
			}
		}
		for (const c of s.titleCards.values()) {
			if (c.season == null || c.episode == null) continue;
			if (!childSel[childKey('title_card', c.season, c.episode)]) {
				children.push({
					kind: 'title_card',
					season: c.season,
					episode: c.episode,
					url: c.url,
					candidateId: c.id,
					provider: c.provider
				});
			}
		}
		try {
			const showChanged = Boolean(rootPatch.poster || rootPatch.background);
			if (showChanged && !(await persistSelection(rootPatch))) {
				throw new Error('selection_failed');
			}
			if (children.length) {
				const res = await postSelection({ children });
				if (!res.ok) throw new Error('selection_failed');
			}
			if (showChanged || children.length) {
				if (rootPatch.poster && s.poster) {
					selectedPoster = s.poster.url;
					selectedPosterCandidateId = s.poster.id;
					selectedPosterProvider = s.poster.provider;
				}
				if (rootPatch.background && s.background) {
					selectedBackground = s.background.url;
					selectedBackgroundCandidateId = s.background.id;
					selectedBackgroundProvider = s.background.provider;
				}
				const add: Record<string, string> = {};
				const addIds: Record<string, number | null> = {};
				const addProviders: Record<string, string | null> = {};
				for (const c of children) {
					const key = childKey(c.kind, c.season, c.episode);
					add[key] = c.url;
					addIds[key] = c.candidateId;
					addProviders[key] = c.provider;
				}
				childSel = { ...childSel, ...add };
				childCandidateIds = { ...childCandidateIds, ...addIds };
				childProviders = { ...childProviders, ...addProviders };
				setMessage(m.review_suggestion_staged());
				if (data.reviewNavigation) {
					void fetch(`/api/review/items/${data.item.id}`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({
							serverId: data.item.serverInstanceId,
							action: 'staged',
							context: { source: 'item_detail' }
						})
					}).catch(() => undefined);
				}
			} else {
				setMessage(m.review_no_suggestion_to_stage());
			}
		} catch {
			await recoverSelectionFailure();
		} finally {
			busy = false;
		}
	}

	// ---- Artwork browser (tabs by kind, sets as cards) -------------------------
	// The model is derived in `$lib/posters/artwork-tabs`; this page only holds what
	// the user picked: a tab, a provider, a season, and the set they opened.
	type Card = SetCard<PosterCandidate>;
	let tabChoice = $state<ArtworkTab | null>(null);
	let providerChoice = $state<string>(ALL_PROVIDERS);
	let seasonChoice = $state<number | null>(null);
	let openSetKey = $state<string | null>(null);

	const setCards = $derived(buildSetCards(visibleProviderGroups, isShow));
	const providerChips = $derived(
		visibleProviderGroups.map((group) => ({
			provider: group.provider,
			sets: providerCounts(setCards).find((entry) => entry.provider === group.provider)?.sets ?? 0
		}))
	);
	// A provider that is no longer in the results (disabled, or a different item)
	// must not leave the browser filtered down to nothing.
	const activeProvider = $derived(
		visibleProviderGroups.some((group) => group.provider === providerChoice)
			? providerChoice
			: ALL_PROVIDERS
	);
	const scopedGroups = $derived(
		activeProvider === ALL_PROVIDERS
			? visibleProviderGroups
			: visibleProviderGroups.filter((group) => group.provider === activeProvider)
	);
	const scopedCards = $derived(filterCardsByProvider(setCards, activeProvider));
	const tabCounts = $derived(artworkTabCounts(scopedCards));
	const allBackdropCount = $derived(artworkTabCounts(setCards).backgrounds);
	const activeTab = $derived(resolveArtworkTab(tabChoice, scopedCards));
	const visibleTabs = $derived(
		ARTWORK_TABS.filter((tab) => isShow || (tab !== 'seasons' && tab !== 'title_cards'))
	);
	const openCard = $derived(
		activeTab === 'sets' ? (scopedCards.find((card) => card.key === openSetKey) ?? null) : null
	);
	const seasonOptions = $derived(
		activeTab === 'seasons' || activeTab === 'title_cards' ? tabSeasons(scopedCards, activeTab) : []
	);
	// Title cards run to dozens per season, so that tab opens on one season rather
	// than on every episode of the show at once.
	const activeSeason = $derived(
		seasonChoice !== null && seasonOptions.includes(seasonChoice)
			? seasonChoice
			: activeTab === 'title_cards'
				? (seasonOptions[0] ?? null)
				: null
	);
	/** Every grid of tiles on screen, in render order. */
	const panes = $derived<ArtworkPane<PosterCandidate>[]>(
		openCard
			? setDetailPanes(openCard)
			: activeTab === 'sets'
				? []
				: kindTabPanes(scopedCards, activeTab, activeSeason).map((pane) =>
						pane.kind === 'background' && preferTitled && titleLanguage
							? { ...pane, items: titledFirst(pane.items, titleLanguage) }
							: pane
					)
	);
	const cardByCandidate = $derived.by(() => {
		const map = new Map<number, Card>();
		for (const card of setCards) {
			for (const pane of setDetailPanes(card)) {
				for (const candidate of pane.items) map.set(candidate.id, card);
			}
		}
		return map;
	});
	/** Providers whose results were cut short for what is on screen. */
	const truncatedProviders = $derived(
		scopedGroups
			.filter((group) => {
				if (openCard) return group.provider === openCard.provider && group.truncatedKinds.length;
				if (activeTab === 'sets') return group.truncatedKinds.length > 0;
				const kind =
					activeTab === 'posters'
						? 'poster'
						: activeTab === 'backgrounds'
							? 'background'
							: activeTab === 'seasons'
								? 'season'
								: 'title_card';
				return group.truncatedKinds.includes(kind);
			})
			.map((group) => group.provider)
	);

	function tabLabel(tab: ArtworkTab): string {
		if (tab === 'sets') return m.item_tab_sets();
		if (tab === 'posters') return m.item_posters();
		if (tab === 'backgrounds') return m.item_backdrops();
		if (tab === 'seasons') return m.item_tab_seasons();
		return m.item_tab_title_cards();
	}
	function selectTab(tab: ArtworkTab) {
		tabChoice = tab;
		openSetKey = null;
	}
	/** Arrow keys move between tabs that have something to show, as a tablist does. */
	function onTabKeydown(event: KeyboardEvent) {
		const enabled = visibleTabs.filter((tab) => tabCounts[tab] > 0);
		const at = enabled.indexOf(activeTab);
		let next: ArtworkTab | undefined;
		if (event.key === 'ArrowRight') next = enabled[(at + 1) % enabled.length];
		else if (event.key === 'ArrowLeft') next = enabled[(at - 1 + enabled.length) % enabled.length];
		else if (event.key === 'Home') next = enabled[0];
		else if (event.key === 'End') next = enabled[enabled.length - 1];
		if (!next) return;
		event.preventDefault();
		selectTab(next);
		void tick().then(() =>
			document.querySelector<HTMLElement>(`[data-artwork-tab="${next}"]`)?.focus()
		);
	}
	function setName(card: Card): string {
		return card.author ?? m.item_set_unattributed();
	}
	/** What a set covers, as "Posters 1 · Backdrops 1 · Seasons 2 · Title cards 16". */
	function coverageLine(card: Card): string {
		const parts: string[] = [];
		if (card.counts.posters) parts.push(`${m.item_posters()} ${card.counts.posters}`);
		if (card.counts.backgrounds) parts.push(`${m.item_backdrops()} ${card.counts.backgrounds}`);
		if (card.counts.seasons) parts.push(`${m.item_tab_seasons()} ${card.counts.seasons}`);
		if (card.counts.titleCards) parts.push(`${m.item_tab_title_cards()} ${card.counts.titleCards}`);
		return parts.join(' · ');
	}
	async function openSet(card: Card) {
		tabChoice = 'sets';
		openSetKey = card.key;
		await tick();
		document.getElementById('artwork-set-detail')?.focus();
	}
	async function closeSet() {
		const key = openSetKey;
		openSetKey = null;
		await tick();
		document.querySelector<HTMLElement>(`[data-set-open="${CSS.escape(key ?? '')}"]`)?.focus();
	}
	/** True when everything "Use this set" would stage from this set is staged. */
	function isSetStaged(groups: SetGroups<PosterCandidate>): boolean {
		const poster = groups.posters[0];
		const background = groups.backgrounds[0];
		if (poster && !isRootStaged('poster', poster)) return false;
		if (background && !isRootStaged('background', background)) return false;
		let pieces = (poster ? 1 : 0) + (background ? 1 : 0);
		for (const season of groups.seasons) {
			const seasonPoster = season.posters[0];
			if (seasonPoster) {
				if (!isChildStaged('poster', season.season, null, seasonPoster)) return false;
				pieces += 1;
			}
			const seen = new Set<number>();
			for (const card of season.titleCards) {
				if (card.episode === null || seen.has(card.episode)) continue;
				seen.add(card.episode);
				if (!isChildStaged('title_card', season.season, card.episode, card)) return false;
				pieces += 1;
			}
		}
		return pieces > 0;
	}

	// ---- Full-size preview -----------------------------------------------------
	// Preview is a sibling action, never a selection side effect: opening, walking
	// and closing the dialog touch no staged slot and persist nothing.
	let previewOpen = $state(false);
	let previewIndex = $state(0);
	let previewTrigger = $state<HTMLElement | null>(null);
	/**
	 * Exactly the candidates on screen, in render order. Both this and the markup
	 * walk the same `panes` list, so previous/next can never reach artwork that the
	 * language filter, the provider filter, another tab or a disclosure limit is
	 * currently hiding. The dialog is handed this sequence rather than re-deriving
	 * visibility for itself.
	 */
	const previewSequence = $derived(
		panes.flatMap((pane) => pane.items.slice(0, disclosureFor(pane.key, pane.items.length).shown))
	);
	/**
	 * Open the dialog at one candidate. Handing the dialog the element that was
	 * activated — rather than letting it read `document.activeElement` — is what
	 * makes focus come back to this exact tile, including after a touch activation
	 * that never focused the button.
	 */
	function openPreview(candidate: PosterCandidate, trigger: HTMLElement) {
		const index = previewSequence.findIndex((entry) => entry.id === candidate.id);
		if (index < 0) return;
		previewTrigger = trigger;
		previewIndex = index;
		previewOpen = true;
	}

	// Re-sync local selection when navigating to a different item.
	// svelte-ignore state_referenced_locally
	let loadedId = data.item.id;
	$effect(() => {
		if (data.item.id !== loadedId) {
			loadedId = data.item.id;
			syncSelectionStateFromData();
			message = null;
			messageError = false;
			confirmApply = false;
			applyPreview = null;
			advanceAfterApply = false;
			advanceTargetHref = null;
			finishingAdvance = false;
			completionRetry = null;
			jobId = null;
			undoJobId = null;
			undoPreview = null;
			undoContextLabel = '';
			undoAvailable = false;
			languageChoice = ARTWORK_LANGUAGE_CHOICE_SAVED;
			disclosureLimits = {};
			disclosureAnnouncement = '';
			tabChoice = null;
			providerChoice = ALL_PROVIDERS;
			seasonChoice = null;
			openSetKey = null;
			previewOpen = false;
			previewIndex = 0;
			previewTrigger = null;
		}
	});

	function formatRuntime(min: number | null): string | null {
		if (!min) return null;
		const h = Math.floor(min / 60);
		const m = min % 60;
		return h ? `${h}h ${m}m` : `${m}m`;
	}

	// Locale-aware rating number (e.g. 8,5 in pt-BR / es).
	const ratingFmt = $derived(
		new Intl.NumberFormat(data.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
	);

	const metaBits = $derived(
		[
			data.item.rating ? `★ ${ratingFmt.format(data.item.rating)}` : null,
			data.item.year?.toString() ?? null,
			isShow
				? [
						data.item.seasonCount ? m.item_seasons({ count: data.item.seasonCount }) : null,
						data.item.episodeCount ? m.item_episodes({ count: data.item.episodeCount }) : null
					]
						.filter(Boolean)
						.join(' · ') || null
				: formatRuntime(data.item.runtime)
		].filter(Boolean) as string[]
	);

	const enriched = $derived(
		Boolean(data.item.backdropUrl || data.item.overview || (data.item.genres?.length ?? 0))
	);

	// One report per destination, always both, each keeping its own slots and counts.
	// Never reduced to a single verdict here or in the markup below: a title verified
	// on the server whose Kometa file carries only some of its slots has to say so.
	const coverageReports = $derived(coverageBreakdown(data.coverage.slots));
	const occurrenceReport = $derived(coverageOccurrenceReport(data.coverage.occurrences));

	// Route REMOTE provider preview images through the on-disk thumbnail cache.
	// Leaves local/relative URLs untouched (the proxy only accepts http/https).
	function thumb(url: string): string {
		return /^https?:\/\//i.test(url) ? `/api/thumb?url=${encodeURIComponent(url)}` : url;
	}
	function stagedRootPreview(
		kind: 'poster' | 'background',
		canonicalUrl: string | null,
		candidateId: number | null
	): string | null {
		if (!canonicalUrl) return null;
		const candidate =
			candidateId === null
				? null
				: data.candidates.find(
						(entry) =>
							entry.id === candidateId &&
							entry.kind === kind &&
							entry.season === null &&
							entry.episode === null &&
							entry.url === canonicalUrl
					);
		// Candidate previews are trusted provider assets and belong in the thumb cache.
		// A staged candidate remains previewable if its provider was disabled after staging;
		// keep direct display only for a custom URL that has no matching candidate row.
		const persistedPreview =
			canonicalUrl ===
			(kind === 'poster' ? data.item.selectedPosterUrl : data.item.selectedBackgroundUrl)
				? data.selectedRootPreviews[kind]
				: null;
		const previewUrl = candidate?.previewUrl ?? candidate?.url ?? persistedPreview;
		return previewUrl ? thumb(previewUrl) : canonicalUrl;
	}
	const selectedPosterPreview = $derived(
		stagedRootPreview('poster', selectedPoster, selectedPosterCandidateId)
	);
	const selectedBackgroundPreview = $derived(
		stagedRootPreview('background', selectedBackground, selectedBackgroundCandidateId)
	);

	const jsonHeaders = { 'content-type': 'application/json' };
	type RootSelectionPatch = {
		poster?: { url: string | null; candidateId: number | null };
		background?: { url: string | null; candidateId: number | null };
	};

	/** Save picks for this title, and keep the count of titles waiting to be applied current. */
	async function postSelection(body: unknown): Promise<Response> {
		const response = await fetch(`/api/items/${data.item.id}/select`, {
			method: 'POST',
			headers: jsonHeaders,
			body: JSON.stringify(body)
		});
		if (response.ok) void invalidate('app:staged');
		return response;
	}

	/** Persist only the root slots changed by this interaction. */
	async function persistSelection(selection: RootSelectionPatch): Promise<boolean> {
		if (finishingAdvance) return false;
		confirmApply = false;
		applyPreview = null;
		advanceAfterApply = false;
		advanceTargetHref = null;
		completionRetry = null;
		const response = await postSelection({
			...(selection.poster
				? {
						posterUrl: selection.poster.url,
						posterCandidateId: selection.poster.candidateId
					}
				: {}),
			...(selection.background
				? {
						backgroundUrl: selection.background.url,
						backgroundCandidateId: selection.background.candidateId
					}
				: {})
		});
		return response.ok;
	}

	async function pickPoster(candidate: PosterCandidate) {
		if (finishingAdvance) return;
		const next = toggleStagedArtworkCandidate(
			{
				url: selectedPoster,
				candidateId: selectedPosterCandidateId,
				provider: selectedPosterProvider
			},
			candidate
		);
		try {
			if (!(await persistSelection({ poster: { url: next.url, candidateId: next.candidateId } }))) {
				throw new Error('selection_failed');
			}
			selectedPoster = next.url;
			selectedPosterCandidateId = next.candidateId;
			selectedPosterProvider = next.provider;
		} catch {
			await recoverSelectionFailure();
		}
	}
	async function pickBackground(candidate: PosterCandidate) {
		if (finishingAdvance) return;
		const next = toggleStagedArtworkCandidate(
			{
				url: selectedBackground,
				candidateId: selectedBackgroundCandidateId,
				provider: selectedBackgroundProvider
			},
			candidate
		);
		try {
			if (
				!(await persistSelection({
					background: { url: next.url, candidateId: next.candidateId }
				}))
			) {
				throw new Error('selection_failed');
			}
			selectedBackground = next.url;
			selectedBackgroundCandidateId = next.candidateId;
			selectedBackgroundProvider = next.provider;
		} catch {
			await recoverSelectionFailure();
		}
	}

	/** Toggle a single season/episode slot and persist it. */
	async function pickChild(
		kind: 'poster' | 'background' | 'title_card',
		season: number,
		episode: number | null,
		candidate: PosterCandidate
	) {
		if (finishingAdvance) return;
		confirmApply = false;
		applyPreview = null;
		completionRetry = null;
		const key = childKey(kind, season, episode);
		const next = toggleStagedArtworkCandidate(
			{
				url: childSel[key],
				candidateId: childCandidateIds[key],
				provider: childProviders[key]
			},
			candidate
		);
		try {
			const response = await postSelection({
				child: {
					kind,
					season,
					episode,
					url: next.url,
					candidateId: next.candidateId
				}
			});
			if (!response.ok) throw new Error('selection_failed');
			if (next.url === null) {
				const copy = { ...childSel };
				const idCopy = { ...childCandidateIds };
				const providerCopy = { ...childProviders };
				delete copy[key];
				delete idCopy[key];
				delete providerCopy[key];
				childSel = copy;
				childCandidateIds = idCopy;
				childProviders = providerCopy;
			} else {
				childSel = { ...childSel, [key]: next.url };
				childCandidateIds = { ...childCandidateIds, [key]: next.candidateId };
				childProviders = { ...childProviders, [key]: next.provider };
			}
		} catch {
			await recoverSelectionFailure();
		}
	}

	/** Stage a whole set: show poster + backdrop and every season/episode slot it covers. */
	async function useSet(g: SetGroups<PosterCandidate>) {
		if (finishingAdvance) return;
		confirmApply = false;
		applyPreview = null;
		const rootPatch: RootSelectionPatch = {};
		if (g.posters[0]) {
			rootPatch.poster = { url: g.posters[0].url, candidateId: g.posters[0].id };
		}
		if (g.backgrounds[0]) {
			rootPatch.background = { url: g.backgrounds[0].url, candidateId: g.backgrounds[0].id };
		}

		const children: {
			kind: string;
			season: number;
			episode: number | null;
			url: string;
			candidateId: number;
			provider: string;
		}[] = [];
		const seenEpisode = new Set<string>();
		for (const sg of g.seasons) {
			if (sg.posters[0]) {
				children.push({
					kind: 'poster',
					season: sg.season,
					episode: null,
					url: sg.posters[0].url,
					candidateId: sg.posters[0].id,
					provider: sg.posters[0].provider
				});
			}
			for (const tc of sg.titleCards) {
				if (tc.episode === null) continue;
				const epKey = `${sg.season}:${tc.episode}`;
				if (seenEpisode.has(epKey)) continue;
				seenEpisode.add(epKey);
				children.push({
					kind: 'title_card',
					season: sg.season,
					episode: tc.episode,
					url: tc.url,
					candidateId: tc.id,
					provider: tc.provider
				});
			}
		}
		try {
			if ((rootPatch.poster || rootPatch.background) && !(await persistSelection(rootPatch))) {
				throw new Error('selection_failed');
			}
			if (children.length) {
				const response = await postSelection({ children });
				if (!response.ok) throw new Error('selection_failed');
			}
			if (g.posters[0]) {
				selectedPoster = g.posters[0].url;
				selectedPosterCandidateId = g.posters[0].id;
				selectedPosterProvider = g.posters[0].provider;
			}
			if (g.backgrounds[0]) {
				selectedBackground = g.backgrounds[0].url;
				selectedBackgroundCandidateId = g.backgrounds[0].id;
				selectedBackgroundProvider = g.backgrounds[0].provider;
			}
			const add: Record<string, string> = {};
			const addIds: Record<string, number | null> = {};
			const addProviders: Record<string, string | null> = {};
			for (const c of children) {
				const key = childKey(c.kind, c.season, c.episode);
				add[key] = c.url;
				addIds[key] = c.candidateId;
				addProviders[key] = c.provider;
			}
			childSel = { ...childSel, ...add };
			childCandidateIds = { ...childCandidateIds, ...addIds };
			childProviders = { ...childProviders, ...addProviders };
			setMessage(m.item_msg_set_staged());
		} catch {
			await recoverSelectionFailure();
		}
	}

	async function useCustomUrl(which: 'poster' | 'background') {
		if (finishingAdvance) return;
		const url = (which === 'poster' ? posterUrlInput : backgroundUrlInput).trim();
		if (!url) return;
		try {
			const persisted = await persistSelection(
				which === 'poster'
					? { poster: { url, candidateId: null } }
					: { background: { url, candidateId: null } }
			);
			if (!persisted) throw new Error('selection_failed');
			if (which === 'poster') {
				selectedPoster = url;
				selectedPosterCandidateId = null;
				selectedPosterProvider = 'custom';
			} else {
				selectedBackground = url;
				selectedBackgroundCandidateId = null;
				selectedBackgroundProvider = 'custom';
			}
		} catch {
			await recoverSelectionFailure();
		}
	}

	async function discover(opts: { providers?: string[]; forceRefresh?: boolean } = {}) {
		if (busy) return;
		busy = true;
		setMessage('');
		try {
			const res = await fetch(`/api/items/${data.item.id}/discover`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					forceRefresh: opts.forceRefresh ?? false,
					providers: opts.providers
				})
			});
			const result = await res.json().catch(() => ({}));
			if (!res.ok || result.error) {
				setMessage(m.item_msg_discovery_failed({ error: m.api_error_generic() }), true);
			} else {
				setMessage(
					result.count === 1
						? m.item_msg_found_cover_one({ count: result.count })
						: m.item_msg_found_covers({ count: result.count })
				);
			}
			await invalidateAll();
		} catch {
			setMessage(m.item_msg_discovery_failed({ error: m.item_error_network() }), true);
		} finally {
			busy = false;
		}
	}

	/** Re-check a single provider, bypassing its normal cache — e.g. "force re-search ThePosterDB". */
	async function refreshProvider(providerId: string) {
		await discover({ providers: [providerId], forceRefresh: true });
	}

	async function uploadPoster() {
		if (!posterFile || busy) return;
		busy = true;
		setMessage('');
		try {
			const fd = new FormData();
			fd.append('file', posterFile);
			if (uploadPreview) {
				fd.append('planId', uploadPreview.planId);
				fd.append('digest', uploadPreview.digest);
			}
			const res = await fetch(`/api/items/${data.item.id}/upload`, {
				method: uploadPreview ? 'PUT' : 'POST',
				body: fd
			});
			const result = await res.json().catch(() => ({}));
			if (res.ok && result.ok && result.preview) {
				uploadPreview = result.preview;
				setMessage(m.item_msg_upload_preview_ready());
			} else if (res.ok && result.ok && result.result) {
				uploadPreview = null;
				posterFile = null;
				setMessage(m.item_msg_uploaded());
				await invalidateAll();
				historyRefresh += 1;
			} else {
				if (result?.error?.code === 'plan_stale') uploadPreview = null;
				setMessage(m.item_msg_upload_failed({ error: m.api_error_generic() }), true);
			}
		} catch {
			setMessage(m.item_msg_upload_failed({ error: m.item_error_network() }), true);
		} finally {
			busy = false;
		}
	}

	async function requestUndo(scope: UndoUiScope, contextLabel: string) {
		if (busy || undoBusy) return;
		undoBusy = true;
		undoPreview = null;
		undoContextLabel = contextLabel;
		setMessage('');
		try {
			const res = await fetch(`/api/items/${data.item.id}/undo`, {
				method: 'POST',
				headers: jsonHeaders,
				body: JSON.stringify({ scope })
			});
			const result = await res.json().catch(() => ({}));
			if (res.ok && result.ok && result.preview) {
				undoPreview = result.preview as UndoPreview;
			} else {
				setMessage(m.item_undo_failed(), true);
			}
		} catch {
			setMessage(m.item_msg_revert_failed({ error: m.item_error_network() }), true);
		} finally {
			undoBusy = false;
		}
	}

	function cancelUndo(): void {
		if (undoBusy) return;
		undoPreview = null;
		undoContextLabel = '';
	}

	async function confirmUndo() {
		if (busy || undoBusy || !undoPreview) return;
		const frozenPreview = undoPreview;
		undoBusy = true;
		setMessage('');
		try {
			const res = await fetch(`/api/items/${data.item.id}/undo`, {
				method: 'PUT',
				headers: jsonHeaders,
				body: JSON.stringify({
					planId: frozenPreview.planId,
					digest: frozenPreview.digest
				})
			});
			const result = await res.json().catch(() => ({}));
			// Confirmation consumes the plan and hands it to the durable worker, so the
			// outcome arrives through job progress rather than from this response.
			if (res.ok && result.job) {
				undoJobId = result.job.jobId as number;
				setMessage(m.item_working());
			} else {
				setMessage(
					result?.error?.code === 'plan_stale' ? m.item_undo_stale() : m.item_undo_failed(),
					true
				);
			}
			undoPreview = null;
			undoContextLabel = '';
		} catch {
			setMessage(m.item_msg_revert_failed({ error: m.item_error_network() }), true);
		} finally {
			undoBusy = false;
		}
	}

	async function onUndoDone(status: string) {
		undoJobId = null;
		if (status === 'completed') setMessage(m.item_undo_success());
		else if (status === 'partial_failed') setMessage(m.item_undo_partial(), true);
		else setMessage(m.item_undo_failed(), true);
		await invalidateAll();
		historyRefresh += 1;
	}

	function previewUndoItem(): void {
		void requestUndo({ kind: 'item' }, data.item.title);
	}

	function previewUndoSeason(season: number): void {
		void requestUndo({ kind: 'season', season }, m.item_season_label({ number: season }));
	}

	function previewUndoRevision(revisionId: string): void {
		void requestUndo(
			{ kind: 'revision', revisionId },
			`${data.item.title} · ${m.item_undo_revision()}`
		);
	}

	async function toggleReviewIgnored() {
		if (!data.reviewNavigation || reviewBusy) return;
		reviewBusy = true;
		try {
			const response = await fetch(`/api/review/items/${data.item.id}`, {
				method: 'POST',
				headers: jsonHeaders,
				body: JSON.stringify({
					serverId: data.item.serverInstanceId,
					action: data.item.ignored ? 'unignored' : 'ignored',
					context: { source: 'item_detail' }
				})
			});
			if (!response.ok) throw new Error('review_action_failed');
			setMessage(m.review_action_done());
			await invalidateAll();
		} catch {
			setMessage(m.review_action_failed(), true);
		} finally {
			reviewBusy = false;
		}
	}

	function focusArtworkComparison() {
		const comparison = document.getElementById('artwork-compare');
		if (!comparison) {
			setMessage(m.review_no_comparison(), true);
			return;
		}
		comparison.focus({ preventScroll: true });
		comparison.scrollIntoView({
			block: 'start',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
		setMessage(m.review_comparison_focused());
	}

	function handleReviewShortcut(event: KeyboardEvent) {
		if (!data.reviewNavigation) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (isEditableReviewTarget(target)) return;
		if (
			reviewShortcutsBlocked({
				busy,
				reviewBusy,
				finishingAdvance,
				confirmationOpen: confirmApply,
				undoBusy,
				undoOpen: undoPreview !== null,
				// Own state first: the artwork preview suspends page shortcuts even if its
				// dialog markup changes shape.
				modalOpen:
					previewOpen || Boolean(document.querySelector('dialog[open], [aria-modal="true"]'))
			})
		)
			return;
		const shortcut = reviewShortcutForKey(event);
		if (!shortcut) return;
		if (shortcut === 'previous' && data.reviewNavigation.previous) {
			event.preventDefault();
			void goto(data.reviewNavigation.previous.href);
		} else if (shortcut === 'next' && data.reviewNavigation.next) {
			event.preventDefault();
			void goto(data.reviewNavigation.next.href);
		} else if (shortcut === 'stage_suggestion') {
			event.preventDefault();
			void stageSuggestions();
		} else if (shortcut === 'ignore') {
			event.preventDefault();
			void toggleReviewIgnored();
		} else if (shortcut === 'compare') {
			event.preventDefault();
			focusArtworkComparison();
		} else if (shortcut === 'apply_next') {
			event.preventDefault();
			void requestApply(true);
		}
	}

	onMount(() => {
		window.addEventListener('keydown', handleReviewShortcut);
		return () => window.removeEventListener('keydown', handleReviewShortcut);
	});

	/** Materialize the exact plan before showing the separate confirmation action. */
	/**
	 * Picks are saved as they are made; this says so, counts what is waiting, and moves on
	 * to the next title during a review.
	 */
	async function stageForLater() {
		if (busy || finishingAdvance || !hasStaged) return;
		busy = true;
		try {
			await invalidate('app:staged');
			if (!data.stagedIds.includes(data.item.id)) {
				setMessage(m.item_stage_already_applied());
				return;
			}
			if (data.reviewNavigation) {
				await goto(reviewAdvanceTarget(data.reviewNavigation, data.returnTo) ?? data.returnTo);
				return;
			}
			setMessage(m.item_stage_done({ count: data.stagedIds.length }));
			offerStaged = true;
		} finally {
			busy = false;
		}
	}

	async function requestApply(shouldAdvance = false) {
		if (!hasStaged) {
			advanceAfterApply = false;
			advanceTargetHref = null;
			setMessage(m.item_msg_stage_first(), true);
			return;
		}
		if (busy || finishingAdvance) return;
		advanceAfterApply = shouldAdvance;
		advanceTargetHref = shouldAdvance
			? reviewAdvanceTarget(data.reviewNavigation, data.returnTo)
			: null;
		completionRetry = null;
		busy = true;
		setMessage('');
		try {
			const res = await fetch(`/api/items/${data.item.id}/apply`, {
				method: 'POST',
				headers: jsonHeaders,
				body: JSON.stringify({ method })
			});
			if (!res.ok) throw new Error(String(res.status));
			const preview = (await res.json()) as typeof applyPreview;
			applyPreview = preview;
			if (!shouldAdvance && shouldAutoConfirmApply(preview)) {
				// Warning-free single-item plan: a second click has nothing to surface.
				// Hand off to apply(), which manages its own busy window.
				busy = false;
				await apply();
				return;
			}
			confirmApply = true;
		} catch {
			advanceAfterApply = false;
			advanceTargetHref = null;
			applyPreview = null;
			confirmApply = false;
			setMessage(
				m.item_msg_apply_failed({ target: confirmTarget, error: m.item_error_network() }),
				true
			);
		} finally {
			busy = false;
		}
	}

	async function apply() {
		if (
			busy ||
			finishingAdvance ||
			!applyPreview?.planId ||
			!applyPreview.digest ||
			(advanceAfterApply && !canConfirmApplyAndNext(applyPreview))
		) {
			return;
		}
		busy = true;
		setMessage('');
		try {
			const res = await fetch(`/api/items/${data.item.id}/apply`, {
				method: 'POST',
				headers: jsonHeaders,
				body: JSON.stringify({
					planId: applyPreview.planId,
					digest: applyPreview.digest
				})
			});
			if (!res.ok) throw new Error(String(res.status));
			const result = (await res.json()) as { jobId: number };
			jobId = result.jobId;
			confirmApply = false;
			applyPreview = null;
			setMessage(m.item_working());
		} catch {
			advanceAfterApply = false;
			advanceTargetHref = null;
			confirmApply = false;
			applyPreview = null;
			setMessage(
				m.item_msg_apply_failed({ target: confirmTarget, error: m.item_error_network() }),
				true
			);
		} finally {
			busy = false;
		}
	}

	async function completeReviewAndAdvance(job: number, targetHref: string): Promise<void> {
		finishingAdvance = true;
		completionRetry = null;
		setMessage(m.review_apply_next_finishing());
		try {
			const response = await fetch(`/api/review/items/${data.item.id}/apply-next-complete`, {
				method: 'POST',
				headers: jsonHeaders,
				body: JSON.stringify({ jobId: job })
			});
			const body = (await response.json().catch(() => ({}))) as {
				state?: string;
				error?: { code?: string };
			};
			if (!response.ok || body.state !== 'completed') {
				const code = body.error?.code ?? 'internal_error';
				if (canRetryApplyNextCompletion(code)) completionRetry = { jobId: job, targetHref };
				setMessage(
					code === 'selection_changed'
						? m.review_apply_next_selection_changed()
						: code === 'job_not_verified' || code === 'review_not_completed'
							? m.review_apply_next_not_verified()
							: m.review_apply_next_completion_failed(),
					true
				);
				return;
			}
			selectedPoster = null;
			selectedPosterCandidateId = null;
			selectedPosterProvider = null;
			selectedBackground = null;
			selectedBackgroundCandidateId = null;
			selectedBackgroundProvider = null;
			childSel = {};
			childCandidateIds = {};
			childProviders = {};
			setMessage(
				completesReviewRun(data.reviewNavigation)
					? m.review_apply_finish_completed()
					: m.review_apply_next_completed()
			);
			await invalidateAll();
			historyRefresh += 1;
			await goto(targetHref);
		} catch {
			completionRetry = { jobId: job, targetHref };
			setMessage(m.review_apply_next_completion_failed(), true);
		} finally {
			finishingAdvance = false;
		}
	}

	async function onApplyDone(status: string, progress: PublicJobProgress) {
		const shouldAdvance = advanceAfterApply;
		const targetHref = advanceTargetHref;
		advanceAfterApply = false;
		advanceTargetHref = null;
		if (shouldAdvance && targetHref) {
			if (isFullySuccessfulApply(status, progress.resultSummary)) {
				await completeReviewAndAdvance(progress.jobId, targetHref);
				return;
			}
			completionRetry = null;
			setMessage(
				progress.resultSummary.skipped > 0
					? m.review_apply_next_skipped({ count: progress.resultSummary.skipped })
					: m.review_apply_next_stayed({ status: jobStatusLabel(status) }),
				true
			);
		} else if (status === 'completed') {
			setMessage(
				progress.previewOnlyCount > 0
					? `${m.item_msg_applied()}. ${m.jobs_preview_only({ count: progress.previewOnlyCount })}`
					: m.item_msg_applied(),
				progress.previewOnlyCount > 0
			);
		} else {
			setMessage(
				m.item_msg_apply_failed({ target: confirmTarget, error: jobStatusLabel(status) }),
				true
			);
		}
		await invalidateAll();
		historyRefresh += 1;
	}
</script>

<svelte:head><title>{data.item.title} · PosterPilot</title></svelte:head>

<!-- Every tile is a non-interactive wrapper holding two sibling controls: the image
     button stages the slot, the footer button only enlarges it. Nesting the second
     inside the first would be invalid HTML and unreachable to assistive tech. The
     staged ring and the hover affordance move to the wrapper so the whole tile still
     reads as one selectable unit. -->
{#snippet candidateTile(
	c: PosterCandidate,
	kind: string,
	staged: boolean,
	aspect: string,
	stage: () => void
)}
	<!-- Clipping stays on the image button, not on the wrapper: the shared
	     `:focus-visible` outline is drawn 2px outside its control, and a wrapper with
	     `overflow-hidden` would cut the keyboard focus ring off both siblings. -->
	<div
		class="relative flex flex-col rounded-surface border-2 transition-colors {staged
			? 'border-accent-500'
			: 'border-transparent hover:border-border-hover'}"
	>
		<button
			type="button"
			data-artwork-select
			onclick={stage}
			aria-pressed={staged}
			aria-label={m.item_candidate_label({ kind, provider: c.provider })}
			class="block overflow-hidden rounded-t-control"
		>
			<!-- `block` matters: an inline image leaves baseline space beneath it, which
			     showed up as a gap between the artwork and the preview strip below. -->
			<img
				src={thumb(c.previewUrl ?? c.url)}
				alt=""
				loading="lazy"
				class="{aspect} block w-full object-cover"
			/>
		</button>
		{#if suggestions.ids.has(c.id)}{@render suggestedChip()}{/if}
		{#if isLanguageFallback(c)}{@render languageChip(c)}{/if}
		{@render previewControl(c, kind)}
	</div>
{/snippet}

{#snippet previewControl(c: PosterCandidate, kind: string)}
	{@const label = m.item_preview_open({ kind, provider: c.provider })}
	<!-- Always rendered and always a 44px target: a hover-only control would be
	     unreachable by touch and invisible to a keyboard user. It sits below the
	     image rather than over it so it never covers the selection control. -->
	<button
		type="button"
		data-artwork-preview
		onclick={(event) => openPreview(c, event.currentTarget)}
		aria-label={label}
		title={label}
		class="flex h-11 w-full shrink-0 items-center justify-center rounded-b-control border-t border-border bg-surface text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-bright"
	>
		<span aria-hidden="true" class="text-base leading-none">⤢</span>
	</button>
{/snippet}

{#snippet posterTile(c: PosterCandidate)}
	{@render candidateTile(
		c,
		m.item_poster(),
		isRootStaged('poster', c),
		'aspect-[2/3]',
		() => void pickPoster(c)
	)}
{/snippet}

{#snippet backdropTile(c: PosterCandidate)}
	{@render candidateTile(
		c,
		m.item_backdrop(),
		isRootStaged('background', c),
		'aspect-video',
		() => void pickBackground(c)
	)}
{/snippet}

{#snippet seasonPosterTile(c: PosterCandidate, season: number)}
	{@render candidateTile(
		c,
		`${m.item_season_label({ number: season })} · ${m.item_poster()}`,
		isChildStaged('poster', season, null, c),
		'aspect-[2/3]',
		() => void pickChild('poster', season, null, c)
	)}
{/snippet}

{#snippet titleCardTile(c: PosterCandidate, season: number)}
	{@render candidateTile(
		c,
		`${m.item_season_label({ number: season })} · ${m.item_episode_label({ number: c.episode ?? 0 })} · ${m.item_title_card()}`,
		isChildStaged('title_card', season, c.episode, c),
		'aspect-video',
		() => void pickChild('title_card', season, c.episode, c)
	)}
{/snippet}

{#snippet suggestedChip()}
	<!-- Top-scored pick for this slot. Icon + label (never color alone); overridable. -->
	<span
		class="pointer-events-none absolute top-1.5 left-1.5 z-10 inline-flex items-center gap-1 rounded-full bg-accent-500/90 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm ring-1 ring-black/30"
	>
		<span aria-hidden="true">✦</span>{m.item_suggested()}
	</span>
{/snippet}

{#snippet languageChip(c: PosterCandidate)}
	<!-- Artwork the language preference would hide, kept because it is the staged pick.
	     Icon + language name (never color alone) so the fallback is legible as such. -->
	<span
		class="pointer-events-none absolute top-1.5 right-1.5 z-10 inline-flex items-center gap-1 rounded-full bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 shadow-sm ring-1 ring-black/30"
		aria-label={m.item_language_fallback({ language: candidateLanguageName(c) })}
	>
		<span aria-hidden="true">⚑</span>{candidateLanguageName(c)}
	</span>
{/snippet}

{#snippet disclosureFooter(key: string, total: number)}
	{#if total > CANDIDATE_DISCLOSURE_BATCH_SIZE}
		{@const disclosure = disclosureFor(key, total)}
		<div class="mt-1 flex flex-wrap items-center gap-2">
			<p class="text-[11px] text-text-muted">
				{m.item_disclosure_count({
					shown: disclosure.shown,
					total,
					remaining: disclosure.remaining
				})}
			</p>
			<button
				type="button"
				class="btn btn-ghost min-h-11 px-2 py-1 text-xs"
				disabled={disclosure.remaining === 0}
				aria-controls={key}
				onclick={() => revealMore(key, total)}
			>
				{disclosure.remaining > 0
					? m.item_load_more({ count: disclosure.next, remaining: disclosure.remaining })
					: m.item_all_shown({ total })}
			</button>
		</div>
	{/if}
{/snippet}

{#snippet truncatedNotice(provider: string)}
	<p class="mt-1 text-[11px] text-amber-300">
		<span aria-hidden="true">⚠</span>
		{m.item_truncated_pane({ provider: providerLabel(provider) })}
	</p>
{/snippet}

{#snippet comparePair(label: string, current: string | null, next: string, size: string)}
	<div>
		<p class="mb-1 text-[11px] text-text-muted">{label}</p>
		<div class="flex items-center gap-2">
			<figure class="text-center">
				<div
					class="{size} overflow-hidden rounded-control border {current
						? 'border-border-strong'
						: 'border-dashed border-border-hover'} flex items-center justify-center bg-surface"
				>
					{#if current}<img src={current} alt="" class="h-full w-full object-cover" />{:else}<span
							class="px-1 text-[10px] text-text-muted">{m.item_compare_none()}</span
						>{/if}
				</div>
				<figcaption class="mt-1 text-[10px] text-text-muted">{m.item_compare_current()}</figcaption>
			</figure>
			<span aria-hidden="true" class="pb-4 text-text-muted">→</span>
			<figure class="text-center">
				<div class="{size} overflow-hidden rounded-control border-2 border-accent-500 bg-surface">
					<img src={next} alt="" class="h-full w-full object-cover" />
				</div>
				<figcaption class="mt-1 text-[10px] font-medium text-text-strong">
					{m.item_compare_new()}
				</figcaption>
			</figure>
		</div>
	</div>
{/snippet}

<!-- A tile plus, where the grid mixes sets, a line saying whose artwork it is. -->
{#snippet paneTile(c: PosterCandidate, pane: ArtworkPane<PosterCandidate>, attributed: boolean)}
	<div class="min-w-0">
		{#if pane.kind === 'poster'}{@render posterTile(c)}
		{:else if pane.kind === 'background'}{@render backdropTile(c)}
		{:else if pane.kind === 'season'}{@render seasonPosterTile(c, pane.season ?? 0)}
		{:else}{@render titleCardTile(c, pane.season ?? 0)}{/if}
		{#if attributed}
			{@const owner = cardByCandidate.get(c.id)}
			{#if owner}
				<p class="mt-1 truncate text-[11px] text-text-muted" title={setName(owner)}>
					{owner.author ?? providerLabel(owner.provider)}
					{#if owner.author}<span class="text-text-faint">· {providerLabel(owner.provider)}</span
						>{/if}
				</p>
			{/if}
		{/if}
	</div>
{/snippet}

{#snippet paneGrid(pane: ArtworkPane<PosterCandidate>, attributed: boolean)}
	<div
		id={pane.key}
		class="grid gap-3 {isPortraitArtwork(pane.kind)
			? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8'
			: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}"
	>
		{#each pane.items.slice(0, disclosureFor(pane.key, pane.items.length).shown) as c (c.id)}
			{@render paneTile(c, pane, attributed)}
		{/each}
	</div>
	{@render disclosureFooter(pane.key, pane.items.length)}
{/snippet}

<!-- A set as a card: a mosaic of what it looks like, who made it, where it came
     from and what it covers. The mosaic opens the set; nothing is staged by looking. -->
{#snippet setCard(card: Card)}
	{@const staged = isSetStaged(card.groups)}
	<article
		class="surface flex flex-col overflow-hidden transition-colors {staged
			? 'border-accent-500'
			: 'hover:border-border-hover'}"
	>
		<button
			type="button"
			data-set-open={card.key}
			onclick={() => openSet(card)}
			aria-label={m.item_set_open_label({ name: setName(card) })}
			class="relative flex aspect-[16/10] w-full flex-col gap-0.5 overflow-hidden bg-well"
		>
			{#each mosaicRows(card.mosaic) as row, rowIndex (rowIndex)}
				<span class="flex min-h-0 flex-1 gap-0.5">
					{#each row as tile (tile.id)}
						<img
							src={thumb(tile.previewUrl ?? tile.url)}
							alt=""
							loading="lazy"
							style="flex: {isPortraitArtwork(tile.kind) ? 2 : 5} 1 0"
							class="h-full min-w-0 {card.mosaic.length === 1 && isPortraitArtwork(tile.kind)
								? 'object-contain'
								: 'object-cover'}"
						/>
					{/each}
				</span>
			{/each}
			<span
				class="badge badge-muted absolute top-2 right-2 backdrop-blur-sm"
				aria-label={m.item_set_total({ count: card.total })}>{card.total}</span
			>
		</button>
		<div class="flex flex-1 flex-col gap-2 p-3">
			<div class="flex items-center gap-2">
				<p class="min-w-0 truncate text-sm text-text-secondary">
					{#if card.author}{m.item_set_by()}
						<span class="font-semibold text-text-bright">{card.author}</span>{:else}<span
							class="text-text-muted">{m.item_set_unattributed()}</span
						>{/if}
				</p>
				{#if card.author}
					<FavouriteCreatorButton
						name={card.author}
						favourite={favouriteNames.has(creatorName(card.author))}
						onChange={(next) => (favouriteCreators = next)}
					/>
				{/if}
				<span
					class="badge {card.provider === 'mediux'
						? 'badge-mediux'
						: 'badge-info'} ml-auto shrink-0">{providerLabel(card.provider)}</span
				>
			</div>
			<p class="text-xs text-text-muted">{coverageLine(card)}</p>
			<div class="mt-auto flex items-center gap-2 pt-1">
				<button
					type="button"
					onclick={() => useSet(card.groups)}
					class="btn {staged ? 'btn-subtle' : 'btn-accent'} flex-1 px-3 py-1 text-xs"
				>
					{#if staged}<span aria-hidden="true">✓</span
						>&nbsp;{m.item_set_staged()}{:else}{m.item_use_set()}{/if}
				</button>
				<button type="button" onclick={() => openSet(card)} class="btn btn-ghost px-3 py-1 text-xs">
					{m.item_set_open()}
					<span aria-hidden="true">&nbsp;›</span>
				</button>
			</div>
		</div>
	</article>
{/snippet}

{#snippet setDetail(card: Card)}
	{@const root = panes.filter((pane) => pane.season === null)}
	{#if root.length}
		<div class="mt-4 flex flex-col gap-4 sm:flex-row">
			{#each root as pane (pane.key)}
				<div class="min-w-0 {pane.kind === 'poster' ? 'sm:w-1/3' : 'flex-1'}">
					<p class="mb-1 text-[11px] text-text-muted">
						{pane.kind === 'poster'
							? pane.items.length > 1
								? m.item_posters()
								: m.item_poster()
							: pane.items.length > 1
								? m.item_backdrops()
								: m.item_backdrop()}
					</p>
					<div
						id={pane.key}
						class="grid gap-2 {pane.kind === 'poster' ? 'grid-cols-3' : 'grid-cols-2'}"
					>
						{#each pane.items.slice(0, disclosureFor(pane.key, pane.items.length).shown) as c (c.id)}
							{@render paneTile(c, pane, false)}
						{/each}
					</div>
					{@render disclosureFooter(pane.key, pane.items.length)}
				</div>
			{/each}
		</div>
	{/if}
	{#each card.groups.seasons as season (season.season)}
		{@const seasonPanes = panes.filter((pane) => pane.season === season.season)}
		<div class="mt-4 rounded-surface border border-border p-3">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h3 class="text-sm font-medium text-text-strong">
					{m.item_season_label({ number: season.season })}
					{#if season.titleCards.length}
						<span class="font-normal text-text-muted"
							>· {m.item_title_cards({ count: season.titleCards.length })}</span
						>
					{/if}
				</h3>
				{#if undoAvailable}
					<button
						type="button"
						onclick={() => previewUndoSeason(season.season)}
						disabled={busy || undoBusy}
						class="btn btn-ghost px-2 py-1 text-xs">{m.item_undo_season()}</button
					>
				{/if}
			</div>
			<!-- The season's poster sits beside its episodes, so a glance shows whether
			     the set carries the whole season. -->
			<div class="mt-2 flex flex-col gap-3 sm:flex-row">
				{#each seasonPanes as pane (pane.key)}
					<div class="min-w-0 {pane.kind === 'season' ? 'sm:w-28 sm:flex-none' : 'flex-1'}">
						<div
							id={pane.key}
							class="grid gap-2 {pane.kind === 'season'
								? 'grid-cols-4 sm:grid-cols-1'
								: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}"
						>
							{#each pane.items.slice(0, disclosureFor(pane.key, pane.items.length).shown) as c (c.id)}
								{@render paneTile(c, pane, false)}
							{/each}
						</div>
						{@render disclosureFooter(pane.key, pane.items.length)}
					</div>
				{/each}
			</div>
		</div>
	{/each}
{/snippet}

<div class="flex flex-wrap items-center justify-between gap-3">
	<a
		href={data.returnTo}
		onclick={returnToContext}
		class="text-sm text-text-muted hover:text-text-strong"
		>{data.isReviewReturn ? m.review_back_to_inbox() : m.item_back_to_library()}</a
	>
	{#if data.reviewNavigation}
		<nav class="flex items-center gap-2" aria-label={m.review_item_navigation()}>
			{#if data.reviewNavigation.previous}
				<a
					class="btn btn-ghost"
					href={data.reviewNavigation.previous.href}
					rel="prev"
					aria-keyshortcuts="K">← {m.review_previous_item()}</a
				>
			{:else}
				<button class="btn btn-ghost" type="button" disabled>← {m.review_previous_item()}</button>
			{/if}
			<span class="hidden text-xs text-text-faint sm:inline">
				{m.review_context_count({ count: data.reviewNavigation.matchingCount })}
			</span>
			{#if data.reviewNavigation.next}
				<a
					class="btn btn-ghost"
					href={data.reviewNavigation.next.href}
					rel="next"
					aria-keyshortcuts="J">{m.review_next_item()} →</a
				>
			{:else}
				<button class="btn btn-ghost" type="button" disabled>{m.review_next_item()} →</button>
			{/if}
		</nav>
	{/if}
</div>
{#if data.reviewNavigation}
	<details class="mt-2 text-xs text-text-faint">
		<summary class="w-fit cursor-pointer hover:text-text-secondary"
			>{m.review_shortcuts_title()}</summary
		>
		<p class="mt-2 flex flex-wrap gap-x-4 gap-y-1" aria-label={m.review_shortcuts_title()}>
			<span><kbd>K</kbd> {m.review_previous_item()}</span>
			<span><kbd>J</kbd> {m.review_next_item()}</span>
			<span><kbd>S</kbd> {m.review_stage_suggestion()}</span>
			<span><kbd>I</kbd> {data.item.ignored ? m.review_restore() : m.review_ignore()}</span>
			<span><kbd>C</kbd> {m.review_compare_action()}</span>
			<span><kbd>A</kbd> {m.review_apply_next()}</span>
		</p>
	</details>
{/if}

<!-- Hero -->
<section class="relative mt-3 overflow-hidden rounded-surface border border-border bg-background">
	{#if data.item.hasCurrentBackground || data.item.backdropUrl}
		<img
			src={data.item.hasCurrentBackground
				? `/api/artwork/${data.item.id}/background?v=${data.item.currentBackgroundFingerprint ?? data.item.artworkVersion}`
				: data.item.backdropUrl}
			alt=""
			class="absolute inset-0 h-full w-full object-cover"
		/>
	{/if}
	<div
		class="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-background/30"
	></div>
	<div class="absolute inset-0 bg-gradient-to-r from-background/90 to-transparent"></div>

	<div class="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:p-7">
		<div
			class="w-32 flex-none overflow-hidden rounded-surface border border-border shadow-2xl sm:w-40"
		>
			{#if data.item.hasCurrentPoster}
				<img
					src={`/api/artwork/${data.item.id}/poster?v=${data.item.currentPosterFingerprint ?? data.item.artworkVersion}`}
					alt={data.item.title}
					class="w-full"
				/>
			{:else}
				<div class="flex aspect-[2/3] items-center justify-center text-text-muted">
					{m.item_no_poster()}
				</div>
			{/if}
		</div>

		<div class="min-w-0 flex-1">
			{#if data.item.logoUrl}
				<img
					src={data.item.logoUrl}
					alt={data.item.title}
					class="max-h-24 max-w-[60%] object-contain drop-shadow-lg"
				/>
			{:else}
				<h1 class="text-3xl font-bold tracking-tight">{data.item.title}</h1>
			{/if}

			{#if data.item.edition}
				<p class="mt-2">
					<span
						class="badge badge-muted"
						title={m.item_edition_label({ edition: data.item.edition })}
						data-item-edition>{data.item.edition}</span
					>
				</p>
			{/if}

			{#if metaBits.length}
				<p class="mt-2 text-sm text-text-secondary">
					{#each metaBits as bit, i (bit)}{#if i > 0}<span class="text-text-muted">
								·
							</span>{/if}<span class={bit.startsWith('★') ? 'font-semibold text-amber-300' : ''}
							>{bit}</span
						>{/each}
				</p>
			{/if}

			{#if data.item.genres?.length}
				<div class="mt-2 flex flex-wrap gap-1.5">
					{#each data.item.genres as g (g)}<span class="chip">{g}</span>{/each}
				</div>
			{/if}

			{#if data.item.tagline}
				<p class="mt-3 text-sm text-text-muted italic">“{data.item.tagline}”</p>
			{/if}
			{#if data.item.overview}
				<p class="mt-2 line-clamp-3 max-w-2xl text-sm text-text-secondary">{data.item.overview}</p>
			{/if}

			<div class="mt-4 flex flex-wrap items-center gap-2">
				<button
					onclick={() => discover()}
					disabled={busy || !data.item.resolved}
					class="btn btn-subtle"
				>
					{busy ? m.item_working() : m.item_find_covers()}
				</button>
				{#if suggestions.ids.size > 0}
					<button
						type="button"
						class="btn btn-accent"
						disabled={busy}
						aria-keyshortcuts="S"
						onclick={stageSuggestions}>{m.review_stage_suggestion()}</button
					>
				{/if}
				{#if data.providerGroups.length > 0}
					<button
						type="button"
						class="btn btn-ghost"
						aria-keyshortcuts="C"
						onclick={focusArtworkComparison}>{m.review_compare_action()}</button
					>
				{/if}
				<a href="#artwork-history-title" class="btn btn-ghost">{m.item_history_title()}</a>
				{#if data.reviewNavigation}
					<button
						type="button"
						class="btn btn-ghost"
						disabled={reviewBusy}
						aria-keyshortcuts="I"
						onclick={toggleReviewIgnored}
						>{data.item.ignored ? m.review_restore() : m.review_ignore()}</button
					>
				{/if}
				{#if undoAvailable}
					<button
						type="button"
						onclick={previewUndoItem}
						disabled={busy || undoBusy}
						class="btn btn-ghost">{m.item_undo_item()}</button
					>
				{/if}
			</div>

			{#if !enriched}
				<p class="mt-3 text-xs text-text-muted">
					{m.item_no_metadata()}
				</p>
			{/if}
		</div>
	</div>
</section>

<ManualTmdbMatch item={data.item} locale={data.locale} />

{#each shortlistSections as section (section.kind)}
	{@const titleId = section.kind === 'poster' ? 'shortlist-title' : 'shortlist-background-title'}
	<section class="mt-6" aria-labelledby={titleId}>
		<div class="mb-1 flex flex-wrap items-center gap-3">
			<h2 id={titleId} class="section-title">{section.title}</h2>
			{#if section.kind === 'background' && allBackdropCount > section.entries.length}
				<button type="button" class="btn btn-ghost px-2 py-1 text-xs" onclick={showAllBackdrops}
					>{m.shortlist_background_all({ count: allBackdropCount })}</button
				>
			{/if}
			{#if section.kind === 'background' && (hasTitledBackdrops || preferTitled)}
				<label class="flex items-center gap-2 text-xs text-text-secondary">
					<input
						type="checkbox"
						checked={preferTitled}
						disabled={savingTitled || data.titledBackdropsLocked}
						onchange={(event) => void setPreferTitled(event.currentTarget.checked)}
					/>
					{m.shortlist_background_titled()}
				</label>
			{/if}
		</div>
		<p class="mb-3 max-w-2xl text-xs text-text-muted">{section.hint}</p>
		<PosterShortlist
			kind={section.kind}
			entries={section.entries.map(({ candidate, reason }) => ({
				id: candidate.id,
				src: thumb(candidate.previewUrl ?? candidate.url),
				author: candidate.setAuthor,
				provider: candidate.provider,
				reason,
				picked: isRootStaged(section.kind, candidate)
			}))}
			disabled={busy || finishingAdvance}
			onPick={(id) => {
				const entry = section.entries.find(({ candidate }) => candidate.id === id);
				if (entry) void section.pick(entry.candidate);
			}}
		/>
	</section>
{/each}

<!-- Destination coverage.
     Sits directly under the hero because "did my artwork actually land" is the
     question this page exists to answer, and the artwork history further down
     answers a different one: what we did, not what is true now.

     Two panels, never one. The media server and the Kometa file are independent
     destinations that never imply one another, so they are counted, badged and
     explained separately — and each slot inside a panel keeps the status the
     reconciler gave it rather than being folded into a panel-level verdict. -->
<section class="mt-6" aria-labelledby="artwork-coverage-title">
	<div class="mb-3 flex flex-wrap items-end justify-between gap-3">
		<h2 id="artwork-coverage-title" class="section-title mb-0">{m.coverage_filter_label()}</h2>
		{#if occurrenceReport.reportable}
			<!-- Only when the title exists more than once. With a single copy there is
			     nothing "across servers and libraries" to report, and the panels below
			     already say what happened to it.
			     Split per destination and never summed: one copy applied to a server
			     plus a different copy exported to Kometa is not "2 of 2 covered", and
			     the slot panels below describe only the copy being viewed, so nothing
			     else on this page would correct the overstatement. -->
			<ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
				{#each occurrenceReport.destinations as entry (entry.destination)}
					<li><span class="text-text-muted">{entry.destinationLabel}:</span> {entry.label}</li>
				{/each}
			</ul>
		{/if}
	</div>
	<div class="grid gap-3 sm:grid-cols-2">
		{#each coverageReports as report (report.destination)}
			<div class="surface p-3">
				<h3 class="text-xs font-semibold tracking-wide text-text-muted uppercase">
					{report.label}
				</h3>
				{#if report.empty}
					<!-- Stated, not omitted. A destination that disappears when it holds no
					     evidence is one the reader never learns to ask about, and its silence
					     would read as coverage. `missing` is the honest wording for it: it says
					     PosterPilot did not apply anything here, which is a claim about what we
					     did — never a claim that the title has no artwork. -->
					<div class="mt-2"><CoverageBadge status="missing" /></div>
				{:else}
					<!-- A show whose every episode was applied has a long slot list, so it
					     scrolls in place rather than burying the rest of the page — the same
					     bounded-list treatment the collection and migration panels use. -->
					<ul class="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
						{#each report.slots as slot (slot.key)}
							<li class="flex flex-wrap items-center justify-between gap-2">
								<span class="text-xs text-text-secondary">{slot.label}</span>
								<CoverageBadge status={slot.status} />
							</li>
						{/each}
					</ul>
				{/if}
				{#if report.note}
					<!-- The line the whole destination split exists for: a Kometa entry is a
					     file on disk, and nothing about writing it proves Kometa ever ran. -->
					<p class="mt-2 text-xs text-text-muted">{report.note}</p>
				{/if}
			</div>
		{/each}
	</div>
</section>

{#if data.item.cast?.length}
	<section class="mt-6">
		<h2 class="section-title">{m.item_cast()}</h2>
		<div class="flex gap-4 overflow-x-auto pb-2">
			{#each data.item.cast as person (person.name)}
				<div class="w-20 flex-none text-center">
					<div
						class="aspect-[2/3] w-20 overflow-hidden rounded-surface border border-border bg-surface"
					>
						{#if person.profileUrl}
							<img
								src={person.profileUrl}
								alt={person.name}
								loading="lazy"
								class="h-full w-full object-cover"
							/>
						{/if}
					</div>
					<p class="mt-1 truncate text-xs font-medium text-text-strong" title={person.name}>
						{person.name}
					</p>
					{#if person.character}<p
							class="truncate text-[10px] text-text-muted"
							title={person.character}
						>
							{person.character}
						</p>{/if}
				</div>
			{/each}
		</div>
	</section>
{/if}

<!-- Artwork browser: tabs by kind, sets as cards -->
<div id="artwork-compare" tabindex="-1" class="scroll-mt-20 focus-visible:outline-none"></div>
{#if selectedPosterPreview || selectedBackgroundPreview}
	<!-- What is on the server now beside what is staged to replace it, so the change
	     is seen before Apply rather than described after it. -->
	<section
		class="surface mt-6 flex flex-wrap items-end gap-x-8 gap-y-3 p-4"
		aria-label={m.item_compare_title()}
		data-artwork-comparison
	>
		{#if selectedPosterPreview}
			{@render comparePair(
				m.item_poster(),
				data.item.hasCurrentPoster
					? `/api/artwork/${data.item.id}/poster?v=${data.item.currentPosterFingerprint ?? data.item.artworkVersion}`
					: null,
				selectedPosterPreview,
				'h-36 w-24'
			)}
		{/if}
		{#if selectedBackgroundPreview}
			{@render comparePair(
				m.item_backdrop(),
				data.item.hasCurrentBackground
					? `/api/artwork/${data.item.id}/background?v=${data.item.currentBackgroundFingerprint ?? data.item.artworkVersion}`
					: data.item.backdropUrl,
				selectedBackgroundPreview,
				'h-[5.625rem] w-40'
			)}
		{/if}
		<p class="pb-5 text-xs text-text-secondary">
			{m.item_compare_total({ count: stagedPieces })}
		</p>
	</section>
{/if}
{#if data.providerGroups.length && (preferredLanguagePolicy.mode === 'preferred' || languageOptions.length)}
	<!-- Item-local language picker. Changing it never touches the saved preference. -->
	<section
		class="mt-8 rounded-surface border border-border bg-background/60 p-3"
		aria-label={m.item_language_filter_title()}
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<p class="text-xs text-text-secondary" aria-live="polite">
				<span aria-hidden="true">🌐</span>
				{#if showingAllLanguages}
					{preferredLanguagePolicy.mode === 'preferred'
						? m.item_language_showing_all()
						: m.item_language_pick_hint()}
				{:else if languageSummary.foreign + languageSummary.unknown > 0}
					{m.item_language_filter_hidden({
						language: activeLanguageName,
						hidden: languageSummary.foreign + languageSummary.unknown
					})}
				{:else}
					{m.item_language_filter_active({ language: activeLanguageName })}
				{/if}
				{#if languageChoice !== ARTWORK_LANGUAGE_CHOICE_SAVED && !showingAllLanguages}
					{m.item_language_choice_note()}
				{/if}
			</p>
			<label class="flex items-center gap-2 text-xs text-text-secondary">
				<span>{m.item_language_filter_title()}</span>
				<select
					class="input min-h-11 w-auto py-1 text-xs"
					value={languagePickerValue}
					onchange={(event) => (languageChoice = event.currentTarget.value)}
				>
					{#if preferredLanguagePolicy.mode === 'preferred'}
						<option value={ARTWORK_LANGUAGE_CHOICE_SAVED}
							>{m.item_language_option_saved({ language: preferredLanguageName })}</option
						>
					{/if}
					<option value={ARTWORK_LANGUAGE_ANY}>{m.item_language_option_all()}</option>
					{#each languageOptions as option (option.code)}
						<option value={option.code}
							>{m.item_language_option({
								language: artworkLanguageName(option.code),
								count: option.count
							})}</option
						>
					{/each}
				</select>
			</label>
		</div>
		{#if languageSummary.emptyForPreference}
			<div class="mt-2 flex flex-wrap items-center gap-2">
				<p class="text-xs text-amber-300">
					<span aria-hidden="true">⚠</span>
					{m.item_language_empty({
						language: activeLanguageName,
						count: languageSummary.foreign + languageSummary.unknown
					})}
				</p>
				<button
					type="button"
					class="btn btn-subtle min-h-11 px-3 text-xs"
					onclick={() => (languageChoice = ARTWORK_LANGUAGE_ANY)}
					>{m.item_language_show_all()}</button
				>
			</div>
		{:else if languagePolicy.mode === 'preferred' && activeLanguageCount === 0}
			<p class="mt-2 text-xs text-amber-300">
				<span aria-hidden="true">⚠</span>
				{m.item_language_none({ language: activeLanguageName })}
			</p>
		{/if}
	</section>
{/if}
<p class="sr-only" aria-live="polite" aria-atomic="true">{disclosureAnnouncement}</p>
{#if data.providerGroups.length}
	<section class="mt-6 pb-4" aria-label={m.item_tabs_label()}>
		<!-- One tab per kind of artwork. A tab with nothing to show stays in place,
		     dimmed, so the row does not rearrange between titles. -->
		<div
			role="tablist"
			tabindex="-1"
			aria-label={m.item_tabs_label()}
			class="flex gap-1 overflow-x-auto border-b border-border"
			onkeydown={onTabKeydown}
		>
			{#each visibleTabs as tab (tab)}
				<button
					type="button"
					role="tab"
					id="artwork-tab-{tab}"
					data-artwork-tab={tab}
					aria-selected={activeTab === tab}
					aria-controls="artwork-panel"
					tabindex={activeTab === tab ? 0 : -1}
					disabled={tabCounts[tab] === 0}
					onclick={() => selectTab(tab)}
					class="-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors disabled:opacity-50 {activeTab ===
					tab
						? 'border-accent-500 text-text-bright'
						: 'border-transparent text-text-muted hover:text-text'}"
				>
					{tabLabel(tab)}
					<span
						class="rounded-full px-1.5 py-0.5 text-[11px] leading-none {activeTab === tab
							? 'bg-accent-600 text-accent-foreground'
							: 'bg-surface-raised text-text-secondary'}">{tabCounts[tab]}</span
					>
				</button>
			{/each}
		</div>

		<!-- Source filter. Each provider keeps its own re-search control beside it. -->
		<div
			role="group"
			aria-label={m.item_provider_filter_label()}
			class="mt-3 flex flex-wrap items-center gap-2"
		>
			<button
				type="button"
				aria-pressed={activeProvider === ALL_PROVIDERS}
				onclick={() => {
					providerChoice = ALL_PROVIDERS;
					openSetKey = null;
				}}
				class="chip min-h-9 gap-1.5 {activeProvider === ALL_PROVIDERS ? 'chip-active' : ''}"
			>
				{m.item_provider_all()}
				<span class="text-text-muted">{setCards.length}</span>
			</button>
			{#each providerChips as chip (chip.provider)}
				<span class="inline-flex">
					<button
						type="button"
						aria-pressed={activeProvider === chip.provider}
						onclick={() => {
							providerChoice = chip.provider;
							openSetKey = null;
						}}
						class="chip min-h-9 gap-1.5 rounded-r-none border-r-0 {activeProvider === chip.provider
							? 'chip-active'
							: ''}"
					>
						{providerLabel(chip.provider)}
						<span class="text-text-muted">{chip.sets}</span>
					</button>
					<button
						type="button"
						onclick={() => refreshProvider(chip.provider)}
						disabled={busy}
						class="chip min-h-9 rounded-l-none px-2 disabled:opacity-50"
						aria-label={m.item_refresh_provider({ provider: providerLabel(chip.provider) })}
						title={m.item_refresh_provider({ provider: providerLabel(chip.provider) })}
					>
						<span aria-hidden="true" class="inline-block {busy ? 'animate-spin' : ''}">⟳</span>
					</button>
				</span>
			{/each}
		</div>

		{#each scopedGroups as group (group.provider)}
			{#if group.language.needsRefresh}
				<!-- Stored before provenance existed: ask for a fresh search instead of
				     guessing that untagged-looking artwork is language-neutral. -->
				<div
					class="mt-3 flex flex-wrap items-center gap-2 rounded-surface border border-amber-900/50 bg-amber-950/20 p-2"
				>
					<p class="text-xs text-amber-200">
						<span aria-hidden="true">⚠</span>
						{m.item_language_unverified_hint({
							provider: providerLabel(group.provider),
							count: group.language.unknown
						})}
					</p>
					<button
						type="button"
						class="btn btn-ghost min-h-11 px-3 text-xs"
						disabled={busy}
						onclick={() => refreshProvider(group.provider)}
						>{m.item_refresh_provider({ provider: providerLabel(group.provider) })}</button
					>
				</div>
			{/if}
			{#if group.sets.length === 0}
				<p class="mt-3 text-xs text-text-muted">
					{m.item_language_provider_empty({
						provider: providerLabel(group.provider),
						language: activeLanguageName
					})}
				</p>
			{/if}
		{/each}
		{#each truncatedProviders as provider (provider)}
			{@render truncatedNotice(provider)}
		{/each}

		<div id="artwork-panel" role="tabpanel" aria-labelledby="artwork-tab-{activeTab}" class="mt-4">
			{#if openCard}
				{@const detail = openCard}
				<!-- One set, laid out the way it will land: the title's poster and
				     backdrop, then each season's poster beside its episodes. -->
				<div class="surface p-4">
					<div class="flex flex-wrap items-center gap-3">
						<button type="button" onclick={closeSet} class="btn btn-ghost px-2.5 py-1 text-xs">
							<span aria-hidden="true">‹&nbsp;</span>{m.item_set_back()}
						</button>
						<div class="min-w-0 flex-1">
							<h2
								id="artwork-set-detail"
								tabindex="-1"
								class="truncate text-base font-semibold text-text-bright focus-visible:outline-none"
							>
								{#if detail.author}<span class="font-normal text-text-secondary"
										>{m.item_set_by()}</span
									>
									{detail.author}{:else}{m.item_set_unattributed()}{/if}
							</h2>
							<p class="mt-0.5 text-xs text-text-muted">
								{providerLabel(detail.provider)} · {coverageLine(detail)}
							</p>
						</div>
						{#if isSetStaged(detail.groups)}
							<span class="badge badge-changed"
								><span aria-hidden="true">✓</span>&nbsp;{m.item_set_staged()}</span
							>
						{/if}
						{#if detail.author}
							<FavouriteCreatorButton
								name={detail.author}
								favourite={favouriteNames.has(creatorName(detail.author))}
								onChange={(next) => (favouriteCreators = next)}
							/>
						{/if}
						<button onclick={() => useSet(detail.groups)} class="btn btn-accent px-3 py-1 text-xs"
							>{m.item_use_set()}</button
						>
					</div>

					{@render setDetail(detail)}
				</div>
			{:else if activeTab === 'sets'}
				<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
					{#each scopedCards as card (card.key)}
						{@render setCard(card)}
					{/each}
				</div>
			{:else}
				{#if seasonOptions.length > 1}
					<div
						role="group"
						aria-label={m.item_tab_seasons()}
						class="mb-3 flex flex-wrap items-center gap-2"
					>
						{#if activeTab === 'seasons'}
							<button
								type="button"
								aria-pressed={activeSeason === null}
								onclick={() => (seasonChoice = null)}
								class="chip min-h-9 {activeSeason === null ? 'chip-active' : ''}"
								>{m.item_season_all()}</button
							>
						{/if}
						{#each seasonOptions as season (season)}
							<button
								type="button"
								aria-pressed={activeSeason === season}
								onclick={() => (seasonChoice = season)}
								class="chip min-h-9 {activeSeason === season ? 'chip-active' : ''}"
								>{m.item_season_label({ number: season })}</button
							>
						{/each}
					</div>
				{/if}
				<div class="space-y-6">
					{#each panes as pane (pane.key)}
						<div>
							{#if pane.season !== null}
								<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
									<h2 class="text-sm font-medium text-text-strong">
										{m.item_season_label({ number: pane.season })}
										{#if pane.card}
											<span class="font-normal text-text-muted"
												>· {setName(pane.card)} · {providerLabel(pane.card.provider)}</span
											>
										{/if}
									</h2>
									<div class="flex items-center gap-2">
										{#if pane.card}
											<button
												type="button"
												class="btn btn-ghost px-2 py-1 text-xs"
												onclick={() => openSet(pane.card!)}>{m.item_set_open()}</button
											>
										{/if}
										{#if undoAvailable && pane.kind === 'season'}
											<button
												type="button"
												onclick={() => previewUndoSeason(pane.season!)}
												disabled={busy || undoBusy}
												class="btn btn-ghost px-2 py-1 text-xs">{m.item_undo_season()}</button
											>
										{/if}
									</div>
								</div>
							{/if}
							{@render paneGrid(pane, pane.card === null)}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</section>
{:else}
	<p class="mt-8 pb-4 text-sm text-text-muted">
		{data.item.resolved ? m.item_no_candidates_resolved() : m.item_no_candidates_unresolved()}
	</p>
{/if}

<div class="pb-28">
	<ArtworkTimeline
		itemId={data.item.id}
		locale={data.locale}
		refreshToken={historyRefresh}
		onUndoItem={previewUndoItem}
		onUndoRevision={previewUndoRevision}
		onUndoAvailabilityChange={(available) => (undoAvailable = available)}
	/>
</div>

{#if jobId !== null}
	<div class="mt-6 pb-28"><JobProgress {jobId} onDone={onApplyDone} /></div>
{/if}

{#if undoJobId}
	<div class="mt-6 pb-28"><JobProgress jobId={undoJobId} onDone={onUndoDone} /></div>
{/if}

<ArtworkUndoDialog
	open={undoPreview !== null}
	busy={undoBusy}
	preview={undoPreview}
	contextLabel={undoContextLabel}
	onConfirm={confirmUndo}
	onCancel={cancelUndo}
/>

<!-- Mounted once for the page and fed the on-screen sequence; it never filters or
     discloses candidates itself, and it never stages one. `open` is two-way so the
     dialog's own Escape, close and backdrop paths dismiss it without a callback
     that could be mistaken for a selection. -->
<ArtworkPreviewDialog
	bind:open={previewOpen}
	sequence={previewSequence}
	index={previewIndex}
	trigger={previewTrigger}
/>

<!-- Sticky custom-set builder -->
<div
	class="fixed inset-x-0 bottom-0 z-30 border-t border-accent-900/40 bg-background/95 backdrop-blur"
>
	<div class="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2.5">
		{#if message}
			<p
				role={messageError ? 'alert' : 'status'}
				aria-live={messageError ? 'assertive' : 'polite'}
				class="basis-full text-xs {messageError ? 'text-red-300' : 'text-text-secondary'}"
			>
				{message}
				{#if offerStaged}<a href="/staged" class="ml-1 font-medium underline"
						>{m.item_stage_open()}</a
					>{/if}
			</p>
		{/if}
		{#if completionRetry}
			<div class="basis-full">
				<button
					type="button"
					class="btn btn-subtle px-3 py-1.5 text-xs"
					disabled={finishingAdvance}
					onclick={() =>
						completeReviewAndAdvance(completionRetry!.jobId, completionRetry!.targetHref)}
				>
					{finishingAdvance
						? m.review_apply_next_finishing()
						: completesReviewRun(data.reviewNavigation)
							? m.review_apply_finish_retry_completion()
							: m.review_apply_next_retry_completion()}
				</button>
			</div>
		{/if}
		{#if confirmApply && advanceAfterApply && applyPreview && !canConfirmApplyAndNext(applyPreview)}
			<p class="basis-full text-xs text-amber-300" role="alert">
				{applyPreview.summary.skipCount > 0
					? m.review_apply_next_preview_skips({ count: applyPreview.summary.skipCount })
					: m.review_apply_next_preview_incomplete()}
			</p>
		{/if}
		<!-- An empty slot is drawn as a dashed outline so it reads as "nothing staged
		     here yet" rather than as a broken or still-loading image. -->
		<div class="flex items-center gap-2">
			<div
				class="h-[51px] w-[34px] flex-none overflow-hidden rounded-control border {selectedPosterPreview
					? 'border-border-strong bg-surface'
					: 'border-dashed border-border-hover'}"
			>
				{#if selectedPosterPreview}<img
						src={selectedPosterPreview}
						alt=""
						class="h-full w-full object-cover"
					/>{/if}
			</div>
			<div
				class="h-[45px] w-20 flex-none overflow-hidden rounded-control border {selectedBackgroundPreview
					? 'border-border-strong bg-surface'
					: 'border-dashed border-border-hover'}"
			>
				{#if selectedBackgroundPreview}<img
						src={selectedBackgroundPreview}
						alt=""
						class="h-full w-full object-cover"
					/>{/if}
			</div>
		</div>
		<span class="text-xs text-text-muted">
			{selectedPoster ? m.item_label_poster() : m.item_label_no_poster()}{selectedBackground
				? m.item_label_backdrop_suffix()
				: ''}{#if stagedSeasons}
				· {m.item_staged_seasons({ count: stagedSeasons })}{/if}{#if stagedEpisodes}
				· {m.item_staged_episodes({ count: stagedEpisodes })}{/if}
		</span>

		<details class="text-xs">
			<summary
				class="btn btn-ghost cursor-pointer list-none px-2.5 py-1 text-xs text-text-secondary [&::-webkit-details-marker]:hidden"
				>{m.item_custom()}</summary
			>
			<!-- Anchored to the tray's top edge, not a fixed offset: on a phone the tray
			     wraps to two rows and a fixed offset left the panel covering it. -->
			<div
				class="absolute inset-x-4 bottom-full mb-2 flex flex-col gap-2 rounded-surface border border-border bg-surface p-3 shadow-xl sm:right-auto"
			>
				<div class="flex gap-1.5">
					<input
						bind:value={posterUrlInput}
						placeholder={m.item_poster_url_placeholder()}
						class="input min-w-0 flex-1 py-1 text-xs sm:w-56 sm:flex-none"
					/>
					<button onclick={() => useCustomUrl('poster')} class="btn btn-subtle px-2 py-1 text-xs"
						>{m.item_set()}</button
					>
				</div>
				<div class="flex gap-1.5">
					<input
						bind:value={backgroundUrlInput}
						placeholder={m.item_backdrop_url_placeholder()}
						class="input min-w-0 flex-1 py-1 text-xs sm:w-56 sm:flex-none"
					/>
					<button
						onclick={() => useCustomUrl('background')}
						class="btn btn-subtle px-2 py-1 text-xs">{m.item_set()}</button
					>
				</div>
				<div class="flex items-center gap-1.5">
					<input
						type="file"
						accept="image/jpeg,image/png,image/webp"
						aria-label={m.item_upload_file_label()}
						onchange={(e) => {
							posterFile = e.currentTarget.files?.[0] ?? null;
							uploadPreview = null;
						}}
						class="max-w-[180px] text-[11px] text-text-muted"
					/>
					<button
						onclick={uploadPoster}
						disabled={busy || !posterFile}
						class={uploadPreview
							? 'btn btn-accent px-2 py-1 text-xs'
							: 'btn btn-subtle px-2 py-1 text-xs'}
						>{uploadPreview ? m.item_upload_confirm() : m.item_upload_preview()}</button
					>
				</div>
				{#if uploadPreview}
					<div
						class="rounded-control border border-border-strong bg-background/70 p-2"
						role="status"
					>
						<p class="text-[11px] text-text-strong">
							{m.item_upload_preview_summary({
								size: (uploadPreview.image.sizeBytes / (1024 * 1024)).toFixed(1)
							})}
						</p>
						<button
							type="button"
							class="mt-1 text-[11px] text-text-muted underline hover:text-text-strong"
							onclick={() => (uploadPreview = null)}>{m.item_upload_cancel()}</button
						>
					</div>
				{/if}
				<p class="text-[10px] text-text-muted">
					{m.item_upload_hint()}
				</p>
			</div>
		</details>

		<div class="ml-auto flex items-center gap-2">
			<select
				bind:value={method}
				disabled={finishingAdvance}
				onchange={() => {
					confirmApply = false;
					applyPreview = null;
					advanceAfterApply = false;
					advanceTargetHref = null;
					completionRetry = null;
				}}
				aria-label={m.library_apply_method_label()}
				class="input py-1 text-xs"
			>
				<option value="both">{m.library_method_both()}</option>
				<option value="plex">{m.library_method_plex()}</option>
				<option value="kometa">{m.library_method_kometa()}</option>
			</select>
			{#if confirmApply}
				<!-- Confirm the exact frozen destination operations. -->
				<span class="hidden text-xs text-text-strong sm:inline"
					>{advanceAfterApply
						? completesReviewRun(data.reviewNavigation)
							? m.review_apply_finish_confirm({ target: confirmTarget })
							: m.review_apply_next_confirm({ target: confirmTarget })
						: m.item_apply_confirm({ target: confirmTarget })}
					{#if applyPreview}
						· {m.library_preview_summary({
							uploads: applyPreview.summary.destinations.server,
							exports: applyPreview.summary.destinations.kometa,
							skipped: applyPreview.summary.skipCount
						})}
					{/if}</span
				>
				<button
					onclick={apply}
					disabled={busy ||
						finishingAdvance ||
						!applyPreview?.planId ||
						!applyPreview.digest ||
						(advanceAfterApply && !canConfirmApplyAndNext(applyPreview))}
					class="btn btn-accent"
				>
					{busy
						? m.item_working()
						: advanceAfterApply
							? completesReviewRun(data.reviewNavigation)
								? m.review_confirm_apply_finish()
								: m.review_confirm_apply_next()
							: m.library_apply_confirm_yes()}
				</button>
				<button
					onclick={() => {
						confirmApply = false;
						applyPreview = null;
						advanceAfterApply = false;
						advanceTargetHref = null;
					}}
					disabled={busy || finishingAdvance}
					class="btn btn-ghost"
				>
					{m.jobs_cancel()}
				</button>
			{:else}
				<button
					onclick={() => requestApply(false)}
					disabled={busy || finishingAdvance || !hasStaged}
					class="btn btn-accent">{busy ? m.item_working() : m.item_apply()}</button
				>
				<button
					type="button"
					class="btn btn-subtle"
					disabled={busy || finishingAdvance || !hasStaged}
					title={m.item_stage_hint()}
					onclick={stageForLater}
					>{data.reviewNavigation ? m.item_stage_next() : m.item_stage()}</button
				>
				{#if data.reviewNavigation}
					<button
						type="button"
						class="btn btn-subtle"
						disabled={busy || finishingAdvance || !hasStaged}
						aria-keyshortcuts="A"
						onclick={() => requestApply(true)}
						>{completesReviewRun(data.reviewNavigation)
							? m.review_apply_finish()
							: m.review_apply_next()}</button
					>
				{/if}
			{/if}
		</div>
		{#if applyPreview}
			<ApplySkipReasons
				codes={applyPreview.items.flatMap((item) => item.skips.map((skip) => skip.code))}
			/>
		{/if}
	</div>
</div>
