/**
 * Which device the player is using, and how to name its controls on screen (#256: testers couldn't find the pulse).
 * Pure: `InputManager` reports the device and the pad's id; the onboarding pulse prompt words it.
 */

/** The device the player last used: a mouse counts as `keyboard` (Space pulses; the mouse only steers). */
export type InputDevice = 'keyboard' | 'touch' | 'pad';

/** Whose face-button labels a pad wears (standard mapping: button 0 is the bottom face button). */
export type PadFamily = 'xbox' | 'playstation' | 'nintendo';

/** A pad's family from its `Gamepad.id` (vendor ids: Microsoft 045e, Sony 054c, Nintendo 057e); anything else reads as Xbox. */
export function padFamilyOf(id: string): PadFamily {
    const s = id.toLowerCase();
    if (/xbox|045e/.test(s)) return 'xbox';
    if (/054c|playstation|dualsense|dualshock/.test(s)) return 'playstation';
    if (/057e|nintendo|pro controller|joy-con/.test(s)) return 'nintendo';
    return 'xbox';
}

/**
 * The pulse buttons per family, as `ActionBindings.fireLidar` binds them (buttons 0 / 3 / 5 = bottom face, top face,
 * right bumper; the thrust scheme drops the bottom one, which thrusts). Only the first is named on screen.
 */
const PAD_PULSE: Record<PadFamily, { normal: string; thrust: string }> = {
    xbox: { normal: 'A', thrust: 'RB' },
    playstation: { normal: '✕', thrust: 'R1' },
    nintendo: { normal: 'B', thrust: 'R' },
};

export interface PulsePromptCopy {
    keyboard: string;
    touch: string;
    /** `{button}` is replaced with the pad's pulse button. */
    pad: string;
}

/** The pulse prompt for the device in use. `padThrust`: the Controls drawer's thrust scheme (A thrusts). */
export function pulsePromptText(copy: PulsePromptCopy, device: InputDevice, family: PadFamily, padThrust: boolean): string {
    if (device === 'touch') return copy.touch;
    if (device === 'keyboard') return copy.keyboard;
    const buttons = PAD_PULSE[family];
    return copy.pad.replace('{button}', padThrust ? buttons.thrust : buttons.normal);
}
