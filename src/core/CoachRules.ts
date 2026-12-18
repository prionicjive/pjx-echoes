import type { MomentKey, TagSubject, TeachStyle } from '../config/OnboardingConfig.ts';

/**
 * What the game says to teach itself, and when (#256): name tags the first time something is in sight, one line at
 * a few moments (light low, first sting, first Stalker hit, the map reveal, the fade), and in the guided style a note
 * at the start of each tutorial room. Everything is said once per device (`SeenStore`), and the quiet style says
 * nothing. The DOM `Coach` shows the cues; World feeds it a `CoachFrame` while playing.
 *
 * Pure: no DOM, no PIXI. The copy is passed in (`OnboardingConfig`), so tests can use their own.
 */

/** Keys already said (`tag:Torch`, `moment:sting`, `note:2`). Persisted per device, or kept in memory under `?debug`. */
export interface SeenStore {
    has(key: string): boolean;
    add(key: string): void;
}

export interface CoachCopy {
    tags: Readonly<Record<TagSubject, { name: string; brief: string; more: string }>>;
    moments: Readonly<Record<MomentKey, { brief: string; guided: string }>>;
    roomNotes: readonly { title: string; text: string; covers: readonly MomentKey[] }[];
    lowLightRadius: number;
}

/** One cue for the `Coach`: a tag on a thing, a line under the player, or a room note. */
export type Cue =
    | { kind: 'tag'; subject: TagSubject; name: string; line: string; more: string | null }
    | { kind: 'line'; key: MomentKey; text: string }
    | { kind: 'note'; title: string; text: string };

/** The state the moments are judged from, once per frame while playing. */
export interface CoachFrame {
    /** The player's light (health), meters. */
    lightRadius: number;
    /** Stings taken by this cave's player. */
    stings: number;
    /** LIDAR hits landed on this cave's Stalkers (kills included). */
    stalkerHits: number;
    /** Sentry progress toward the map reveal (target 0: this cave has no reveal). */
    sentriesCollected: number;
    sentryTarget: number;
}

export class CoachRules {
    constructor(
        readonly style: TeachStyle,
        private readonly copy: CoachCopy,
        private readonly seen: SeenStore,
    ) {}

    /**
     * A cave or tutorial room is in play (the card has faded): the guided room note, and the fade line where the light
     * fades. `tutorialIndex` null = a procedural cave.
     */
    enterCave(tutorialIndex: number | null, fading: boolean): Cue[] {
        const cues: Cue[] = [];
        if (this.style === 'quiet') return cues;
        if (this.style === 'guided' && tutorialIndex !== null) {
            const note = this.copy.roomNotes[tutorialIndex];
            if (note && this.once(`note:${tutorialIndex}`)) {
                cues.push({ kind: 'note', title: note.title, text: note.text });
                for (const key of note.covers) this.seen.add(`moment:${key}`);
            }
        }
        if (fading) this.moment('fading', cues);
        return cues;
    }

    /** The moments this frame crosses (each once). */
    frame(f: Readonly<CoachFrame>): Cue[] {
        const cues: Cue[] = [];
        if (this.style === 'quiet') return cues;
        // The sting line explains a light that just shrank, so it goes before the low-light one
        if (f.stings > 0) this.moment('sting', cues);
        if (f.lightRadius > 0 && f.lightRadius < this.copy.lowLightRadius) this.moment('lowLight', cues);
        if (f.stalkerHits > 0) this.moment('stalkerHit', cues);
        if (f.sentryTarget > 0 && f.sentriesCollected >= f.sentryTarget) this.moment('mapped', cues);
        return cues;
    }

    /** A thing came into sight: its tag, the first time only. */
    sighted(subject: TagSubject): Cue | null {
        if (this.style === 'quiet' || !this.once(`tag:${subject}`)) return null;
        const tag = this.copy.tags[subject];
        return { kind: 'tag', subject, name: tag.name, line: tag.brief, more: this.style === 'guided' ? tag.more : null };
    }

    /** True when `subject`'s tag is still to come (World skips the sight test otherwise). */
    wantsTag(subject: TagSubject): boolean {
        return this.style !== 'quiet' && !this.seen.has(`tag:${subject}`);
    }

    private moment(key: MomentKey, out: Cue[]): void {
        if (!this.once(`moment:${key}`)) return;
        const m = this.copy.moments[key];
        out.push({ kind: 'line', key, text: this.style === 'guided' ? m.guided : m.brief });
    }

    private once(key: string): boolean {
        if (this.seen.has(key)) return false;
        this.seen.add(key);
        return true;
    }
}

/** A `SeenStore` in memory (tests, and `?debug`, so every reload teaches again). */
export function memorySeenStore(initial: Iterable<string> = []): SeenStore {
    const set = new Set(initial);
    return { has: key => set.has(key), add: key => { set.add(key); } };
}

/**
 * Whether Play must lead into the tutorial rooms: a forced first run (`?debug&firstrun`) until tutorial is finished
 * this session, or, when the policy requires it, a player with no cave completed who never finished tutorial.
 */
export function tutorialRequired(o: {
    policy: boolean;
    forced: boolean;
    levelsCompleted: number;
    tutorialDone: boolean;
    doneThisSession: boolean;
}): boolean {
    if (o.doneThisSession) return false;
    if (o.forced) return true;
    return o.policy && o.levelsCompleted === 0 && !o.tutorialDone;
}
