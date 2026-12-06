// Hand-crafted practice rooms (see GameFlow.practiceIndex / LevelBlueprint.buildAsciiBlueprint) and the
// copy for the practice HUD label, transition cards and the Room 1 LIDAR hint.
//
// Legend:  # wall   . floor   P player spawn   T torch   A anti   S sentry
//          K stalker   s switch   G gate  E exit
// Design rule: every corridor/doorway/shaft is at least 2 tiles wide (3 for main routes), so the
// momentum-based ball never has to thread a 1-tile gap. All rows of a room must be the same width and fully enclosed by walls. Each room holds at most
// one exit group (E + s + G tiles), paired automatically.

interface PracticeRoom {
    rows: readonly string[];
    /** Sentries needed for the map reveal (clamped to those present). 0 hides the HUD pips. */
    sentryTarget: number;
    /** Transition card subtitle shown while entering this room (omitted = none). */
    subtitle?: string;
}

const rooms: readonly PracticeRoom[] = [
    // Room 1: light & pickups. Torch right ahead of spawn, then a 3-high lane (sentries, an anti tucked
    // against one wall so there is a 2-tile gap to steer through, a second torch beside it), open exit.
    {
        sentryTarget: 0,
        rows: [
            '##############################',
            '#.......##############.......#',
            '#..........S..A.....S........#',
            '#.P.T...........T.........E..#',
            '#...............S............#',
            '#.......##############.......#',
            '##############################',
        ],
    },
    // Room 2: switch & gate. The exit is visible straight ahead through a 3-tall gate; the switch sits in
    // a wide alcove just above the hall.
    {
        sentryTarget: 0,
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
    // Room 3: mini-cave. Spawn + torch, a sentry pocket (4 sentries, target 3 triggers the map reveal), a
    // wide shaft down to the switch hall, a 3-tall gate, exit.
    {
        sentryTarget: 3,
        subtitle: 'Everything you have learned',
        rows: [
            '################################',
            '#.......######...........#######',
            '#.P.............S....S...#######',
            '#...T..............A.....#######',
            '#........................#######',
            '#.......######....S....S.#######',
            '##############...........#######',
            '##############....##############',
            '#........#####.T..#####........#',
            '#.....................G........#',
            '#..s..................G....E...#',
            '#.....A...............G........#',
            '#........##############........#',
            '################################',
        ],
    },
];

export const PracticeConfig = {
    rooms,

    /** HUD / transition label: "PRACTICE 2 / 3" */
    label: 'PRACTICE',

    /** Subtitle on the card that hands off from Room 3 into normal procedural play. */
    handoffSubtitle: 'Now, go deeper.',

    /** Gate + switch colour (index into ColorMath `distinctColors()`: blue). */
    gateColorIndex: 2,

    /** Room 1 LIDAR cue. Touch (coarse pointer) vs keyboard/gamepad copy; fades out on the first pulse. */
    hint: {
        touchText: 'Double-tap to pulse LIDAR',
        desktopText: 'Space / A to pulse LIDAR',
        showDelay: 1.5,
        fadeInDuration: 1.2,
        fadeOutDuration: 0.35,
        opacity: 0.5,
    },
} as const;
