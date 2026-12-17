// Hand-crafted practice rooms (see GameFlow.practiceIndex / LevelBlueprint.buildAsciiBlueprint) and the
// copy for the practice HUD label, transition cards and the LIDAR hint.
//
// Legend:  # wall   . floor   P player spawn   T torch   S sentry
//          K stalker   s switch   G gate  E exit   (T, S, K: the glyphs in `SCATTERED_ENTITIES`)
// Design rule: every corridor/doorway/shaft is at least 2 tiles wide (3 for main routes), so the
// momentum-based ball never has to thread a 1-tile gap. All rows of a room must be the same width and fully enclosed by walls. Each room holds at most
// one exit group (E + s + G tiles), paired automatically.

interface PracticeRoom {
    rows: readonly string[];
    /** Whether collecting every Sentry in the room reveals its map (#136: the reveal always needs all of them). */
    revealsMap: boolean;
    /** Transition card subtitle shown while entering this room (omitted: a positive aphorism). */
    subtitle?: string;
    /**
     * The player's light starts this small (meters, below the player look's 7 m): light as health shown, not told
     * (#256). The torches then grow it back and the colour returns (`LightDrain` drains it below 3.2 m).
     */
    startLight?: number;
    /** The light fades here as in a real cave (`Config.Player.lightFade.perSecond`); practice rooms don't fade otherwise. */
    fades?: boolean;
}

// #256 (v0.7.0 playtest): one lesson per room. Room 1 is light and torches only (the Sentries there confused a
// fresh tester), the Sentries get a room of their own, and the Stalker one (pulse to fight) is new.
const rooms: readonly PracticeRoom[] = [
    // Room 1: light & torches. The light starts dim (drained of colour); three torches along a 3-high lane grow it
    // back. Open exit.
    {
        revealsMap: false,
        startLight: 2.8,
        rows: [
            '################################',
            '#.......################.......#',
            '#..............................#',
            '#.P..T.........T.........T..E..#',
            '#..............................#',
            '#.......################.......#',
            '################################',
        ],
    },
    // Room 2: Sentries. Five of them drift through the right-hand hall; catching all five maps the room, which
    // shows the exit tucked away bottom-left.
    {
        revealsMap: true,
        subtitle: 'Catch every Sentry',
        rows: [
            '##################################',
            '#........#########...............#',
            '#..............................S.#',
            '#.P......................S.......#',
            '#...............S................#',
            '#........#########...........S...#',
            '#########.......####.............#',
            '#########.......####....######...#',
            '#...............####....######...#',
            '#..E.............S......######...#',
            '#................................#',
            '#................................#',
            '##################################',
        ],
    },
    // Room 3: switch & gate. The exit is visible straight ahead through a 3-tall gate; the switch sits in
    // a wide alcove just above the hall.
    {
        revealsMap: false,
        subtitle: 'Find the switch',
        rows: [
            '##############################',
            '#########.......##############',
            '#########...s...##############',
            '#...............###..........#',
            '#.................G..........#',
            '#..P..............G......E...#',
            '#.................G..........#',
            '#........##########..........#',
            '##############################',
        ],
    },
    // Room 4: a Stalker. One waits in the open hall between spawn and the exit: pulse to wound it, three hits end it
    // (and the orb ascends). A torch at each end pays for a sting.
    {
        revealsMap: false,
        subtitle: 'Your pulse is a weapon',
        rows: [
            '##################################',
            '#.........##########.............#',
            '#................................#',
            '#.P..T...........................#',
            '#........................K.......#',
            '#................................#',
            '#................................#',
            '#.........##########......T..E...#',
            '##################################',
        ],
    },
    // Room 5: mini-cave, everything together, and the light fades as in a real cave. Spawn + torch, a sentry pocket
    // (catching all 4 triggers the map reveal), a wide shaft down to the switch hall (a Stalker waits there),
    // a 3-tall gate, exit.
    {
        revealsMap: true,
        fades: true,
        subtitle: 'Everything you have learned',
        rows: [
            '################################',
            '#.......######...........#######',
            '#.P.............S....S...#######',
            '#...T....................#######',
            '#........................#######',
            '#.......######....S....S.#######',
            '##############...........#######',
            '##############....##############',
            '#........#####.T..#####........#',
            '#.....................G........#',
            '#..s..................G....E...#',
            '#.......K.............G........#',
            '#........##############........#',
            '################################',
        ],
    },
];

export const PracticeConfig = {
    rooms,

    /** HUD / transition label: "PRACTICE 2 / 5" */
    label: 'PRACTICE',

    /** Subtitle on the card that hands off from the last room into normal procedural play. */
    handoffSubtitle: 'Now, go deeper.',

    /** Gate + switch colour (index into ColorMath `distinctColors()`: Pearl, a near-white that no entity owns). */
    gateColorIndex: 2,

    /** LIDAR cue (any cave until the first pulse). Touch (coarse pointer) vs keyboard/gamepad copy; fades out on the first pulse. */
    hint: {
        touchText: 'Double-tap to pulse LIDAR',
        desktopText: 'Space / A to pulse LIDAR',
        showDelay: 1.5,
        fadeInDuration: 1.2,
        fadeOutDuration: 0.35,
        opacity: 0.5,
    },
} as const;
