import { CameraConfig } from './CameraConfig';
import { PhysicsConfig } from './PhysicsConfig';
import { SpritesheetConfig } from './SpritesheetConfig';
import { MovementConfig } from './MovementConfig';
import { DebugConfig } from './DebugConfig';
import { SkinsConfig } from './SkinsConfig';
import { TransitionConfig } from './TransitionConfig';
import { AudioConfig } from './AudioConfig';
import { IntroConfig } from './IntroConfig';
import { HudConfig } from './HudConfig';
import { MapRevealConfig } from './MapRevealConfig';
import { PracticeConfig } from './PracticeConfig';
import { GameFeelConfig } from './GameFeelConfig';
import { ContourConfig } from './ContourConfig';
import { WallRenderConfig } from './WallRenderConfig';
import { HardcoreConfig } from './HardcoreConfig';
import { StalkerConfig } from './StalkerConfig';

export const Config = {
    PixelsPerMeter: 16, // How many pixels represent one physics meter

    Camera: CameraConfig,
    Physics: PhysicsConfig,
    Spritesheet: SpritesheetConfig,
    Movement: MovementConfig,
    Debug: DebugConfig,
    Skins: SkinsConfig,
    Transition: TransitionConfig,
    Audio: AudioConfig,
    Intro: IntroConfig,
    Hud: HudConfig,
    MapReveal: MapRevealConfig,
    Practice: PracticeConfig,
    GameFeel: GameFeelConfig,
    Contour: ContourConfig,
    WallRender: WallRenderConfig,
    Hardcore: HardcoreConfig,
    Stalker: StalkerConfig,

    // Entity type identifiers and visual/physics constants
    Player: {
        color: 0x32ddff,  // Tint color for the player sprite
        radius: 0.48,     // Physics radius of the player (in meters)
        lightRadiusIncrement: 2,
        lightRadiusDecrement: 2,
        maxLightRadius: 20,
        // The light is the player's health. A Stalker's third sting puts it out (the cave restarts), however many
        // torches grew it; the first two cost `lightRadiusDecrement` but never take it below `stingFloorRadius`
        // (`LightHealth.stungRadius`).
        stingsToFadeOut: 3,
        stingFloorRadius: 1,
        /** The light slowly fades while playing (meters per second); practice rooms (the tutorial) don't fade. */
        lightFade: { perSecond: 0.05, practicePerSecond: 0 },
        lightChangeDuration: 0.75,
        particleTrailMaxAgeIncrement: 0.42,
        particleTrailMaxAgeCap: 7.5,
    },
    Sentry: {
        color: 0xBB32FF,  // Tint color for the sentry sprite
        radius: 0.25,     // Physics radius of the sentry (in meters)
        maxSpeed: 5.00,
    },
    Gate: {
        width: 1,
        height: 1,
        color: 0x0000FF,
    },
    Switch: {
        width: 1,
        height: 1,
        color: 0x0000FF,
    },
    Torch: {
        width: 1,
        height: 1,
        color: 0xdfb503,
    },
    Exit: {
        width: 1,
        height: 1,
        color: 0x2ddf03,
    },
};
