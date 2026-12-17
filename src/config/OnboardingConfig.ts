// How the game explains itself (#256): the teaching style, its copy, and whether a first-time player must play
// the practice rooms. Read by the pure `CoachRules` (what to say, when) and the DOM `Coach` (how it looks).
//
// Three styles, compared on the preview with `?debug&teach=quiet|brief|guided` (the `?debug` Teach button):
//   quiet  : no words beyond the Room 1 pulse hint and the room cards; the rooms alone teach.
//   brief  : a one-line name tag the first time you see each thing, and one line at a few key moments.
//   guided : brief, plus a short note at the start of each practice room and a second line on each tag.

export type TeachStyle = 'quiet' | 'brief' | 'guided';
export const TEACH_STYLES: readonly TeachStyle[] = ['quiet', 'brief', 'guided'];

export function isTeachStyle(value: unknown): value is TeachStyle {
    return typeof value === 'string' && (TEACH_STYLES as readonly string[]).includes(value);
}

/** What a tag names, once, the first time it is in the player's light (and in sight). */
export type TagSubject = 'Torch' | 'Sentry' | 'Switch' | 'Gate' | 'Stalker' | 'Exit';
export const TAG_SUBJECTS: readonly TagSubject[] = ['Torch', 'Sentry', 'Switch', 'Gate', 'Stalker', 'Exit'];

/** A moment that earns one line, once. */
export type MomentKey = 'lowLight' | 'sting' | 'stalkerHit' | 'mapped' | 'fading';

interface TagCopy {
    /** The name, shown on every tag. */
    name: string;
    /** brief: one short line beside the name. */
    brief: string;
    /** guided: a second line under it. */
    more: string;
}

export const OnboardingConfig = {
    /** The style without `?debug&teach=`. */
    defaultStyle: 'brief' as TeachStyle,

    /**
     * A first-time player (no cave completed, practice never finished) goes into the practice rooms when they press
     * Play ("Begin"), with no Skip practice until they finish them. Off: Practice stays optional (the v0.7 flow).
     * `?debug&firstrun` (the `?debug` First run button) plays it as a brand-new player whatever this says.
     */
    requirePracticeFirst: false,

    /** Boot Play label for a first-time player when practice is required. */
    beginLabel: 'Begin',

    tags: {
        Torch: { name: 'Torch', brief: 'feeds your light', more: 'Your light is your life. Touch a torch to grow it.' },
        Sentry: { name: 'Sentry', brief: 'catch them all', more: 'Each one lengthens your trail. All of them map the cave.' },
        Switch: { name: 'Switch', brief: 'opens its gate', more: 'Touch it to open the gate of the same colour.' },
        Gate: { name: 'Gate', brief: 'find its switch', more: 'Somewhere nearby, a switch of the same colour opens it.' },
        Stalker: { name: 'Stalker', brief: 'pulse to wound it', more: 'It hunts in the dark and steals light. Three pulses end it.' },
        Exit: { name: 'Exit', brief: 'go deeper', more: 'It leads down into the next cave.' },
    } satisfies Record<TagSubject, TagCopy>,

    /** One line each (brief), or a longer one (guided). */
    moments: {
        lowLight: {
            brief: 'Your light is your life.',
            guided: 'Your light is your life. When it goes out, the cave starts over. Torches feed it.',
        },
        sting: {
            brief: 'Stung. Stalkers steal light.',
            guided: 'A Stalker’s touch steals light. The third sting puts it out.',
        },
        stalkerHit: {
            brief: 'It’s hurt. Pulse again.',
            guided: 'Your pulse hurts it. Two more hits and it’s gone.',
        },
        mapped: {
            brief: 'Every Sentry: the cave is mapped.',
            guided: 'Every Sentry caught: the cave’s walls are mapped for you.',
        },
        fading: {
            brief: 'Your light fades as you go.',
            guided: 'Out here your light slowly fades. Find torches, and find the exit.',
        },
    } satisfies Record<MomentKey, { brief: string; guided: string }>,

    /**
     * guided: a note at the start of each practice room (index = room), with a heading. `covers`: the moment lines the
     * note already says, so they don't repeat it a moment later.
     */
    roomNotes: [
        { title: 'Light', text: 'You are a light in the dark. Your light is your life: it shrinks when hurt. Torches grow it.', covers: ['lowLight'] },
        { title: 'Sentries', text: 'Sentries drift through the caves. Catch every one to map the cave.', covers: [] },
        { title: 'Gates', text: 'A gate blocks the way. Touch the switch of the same colour to open it.', covers: [] },
        { title: 'Stalkers', text: 'Stalkers hunt in the dark and steal your light. Your pulse wounds them: three hits.', covers: [] },
        { title: 'The caves', text: 'From here on your light fades as you explore. Everything you know, together.', covers: ['fading'] },
    ] satisfies readonly { title: string; text: string; covers: readonly MomentKey[] }[],

    /** Meters: a thing is "seen" inside this share of the light radius, in line of sight. */
    seenRadiusShare: 1,
    /** Below this light radius (meters) the low-light line plays once (the colour starts to drain at 3.2 m). */
    lowLightRadius: 3.2,
    /** Seconds between "seen" scans (the tag search is cheap, but needn't run every frame). */
    scanInterval: 0.15,

    /** Seconds on screen (fade in + hold); guided holds longer since it says more. */
    tagSeconds: { brief: 3.2, guided: 5 },
    lineSeconds: { brief: 3.2, guided: 5.5 },
    noteSeconds: 7,
    /** Seconds after a room starts before its note shows (the card has just faded). */
    noteDelay: 0.6,
    fadeIn: 0.35,
    fadeOut: 0.6,
    /** Pixels the tag sits below the thing it names (screen px, before the camera zoom). */
    tagOffsetPx: 22,
} as const;
