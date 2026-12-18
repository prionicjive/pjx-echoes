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
import { TutorialConfig } from './TutorialConfig.ts';
import { OnboardingConfig } from './OnboardingConfig';
import { GameFeelConfig } from './GameFeelConfig';
import { ContourConfig } from './ContourConfig';
import { WallRenderConfig } from './WallRenderConfig';
import { HardcoreConfig } from './HardcoreConfig';
import { StalkerConfig } from './StalkerConfig';
import { EntityLooks } from './EntityLooks';

/** Size and tint from an entity's look file (`src/config/entities/`, #191): edit them there. */
const box = (look: { sprite: { width: number; height: number; color: number } }) =>
    ({ width: look.sprite.width, height: look.sprite.height, color: look.sprite.color });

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
    Tutorial: TutorialConfig,
    Onboarding: OnboardingConfig,
    GameFeel: GameFeelConfig,
    Contour: ContourConfig,
    WallRender: WallRenderConfig,
    Hardcore: HardcoreConfig,
    Stalker: StalkerConfig,

    // Entity type identifiers and visual/physics constants
    Player: {
        color: EntityLooks.Player.sprite.color,         // Sprite tint (player.json; the skin overrides it in play)
        radius: EntityLooks.Player.sprite.width / 2,    // Half the sprite width, meters (player.json)
        lightRadiusIncrement: 2,
        lightRadiusDecrement: 2,
        maxLightRadius: 20,
        // The light is the player's health. A Stalker's third sting puts it out (the cave restarts), however many
        // torches grew it; the first two cost `lightRadiusDecrement` but never take it below `stingFloorRadius`
        // (`LightHealth.stungRadius`).
        stingsToFadeOut: 3,
        stingFloorRadius: 1.5,
        /**
         * The light is out (the run ends) once its base radius is at or below this (meters, `LightHealth.lightIsOut`):
         * the orb (`radius`, 0.48 m) plus a margin, so the light still reads past the orb when the light-out fires.
         * Below about 0.6 m it already looks gone, so a lower value leaves seconds of "dead but playing" (#160).
         * Keep it above `radius`, below `stingFloorRadius` and below `GameFeel.LowLight.threshold`.
         */
        lightOutRadius: 1,
        /** Seconds the light takes to shrink to nothing once it is out (the light-out card fades in meanwhile). */
        lightOutSnuffDuration: 0.5,
        /**
         * The light slowly fades while playing (meters per second; a fresh 7 m light lasts (7 - lightOutRadius) / 0.05 =
         * 120 s without torches); tutorial rooms (the tutorial) don't fade.
         */
        lightFade: { perSecond: 0.05, tutorialPerSecond: 0 },
        lightChangeDuration: 0.75,
        particleTrailMaxAgeIncrement: 0.42,
        particleTrailMaxAgeCap: 7.5,
    },
    Sentry: {
        color: EntityLooks.Sentry.sprite.color,         // Sprite tint (sentry.json)
        radius: EntityLooks.Sentry.sprite.width / 2,    // Half the sprite width, meters (sentry.json)
        maxSpeed: 5.00,
    },
    Gate: box(EntityLooks.Gate),
    Switch: box(EntityLooks.Switch),
    Torch: box(EntityLooks.Torch),
    Exit: box(EntityLooks.Exit),
};
