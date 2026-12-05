import type { KeyState } from './InputManager';

/**
 * Per-key edge bookkeeping for keydown / keyup (pure). `justPressed` / `justReleased` are one-frame edge flags
 * that `InputManager.update()` clears after each poll; consumers read `justPressed` as an event, never as
 * "is held" (that is `isDown`).
 */

/** keydown: a fresh press is an edge; an OS key-repeat while already held is not. */
export function keyDown(prev: KeyState | undefined): KeyState {
    if (prev?.isDown) return { isDown: true, justPressed: false, justReleased: false };
    return { isDown: true, justPressed: true, justReleased: false };
}

/**
 * keyup. A tap shorter than one frame (keydown and keyup between two polls) keeps its pending `justPressed`
 * edge, so a quick Esc / Space / M press is never lost. That state is `isDown: false, justPressed: true`.
 */
export function keyUp(prev: KeyState | undefined): KeyState {
    return { isDown: false, justPressed: prev?.justPressed ?? false, justReleased: true };
}

/**
 * keydown event -> `keys` (per key) and `keyByCode` (which key each physical key, `e.code`, is holding down).
 * If the same physical key now reports a different key (an OS key-repeat after Shift or Caps Lock changed), the
 * key it was holding is released first, so it can never be left held. An empty `code` (some soft keyboards)
 * skips the bookkeeping and behaves as before.
 */
export function pressKey(keys: Map<string, KeyState>, keyByCode: Map<string, string>, key: string, code: string): void {
    if (code) {
        const held = keyByCode.get(code);
        if (held !== undefined && held !== key) keys.set(held, keyUp(keys.get(held)));
        keyByCode.set(code, key);
    }
    keys.set(key, keyDown(keys.get(key)));
}

/**
 * keyup event: releases the key this physical key pressed, which the event's own `key` may not be. Press `+`
 * (Shift + `=`), let go of Shift first, and the keyup reports `=`; hold `w`, toggle Caps Lock, and it reports `W`.
 * Releasing `key` there would leave `+` (endless zoom) or `w` (endless movement) held until the window blurs.
 * Falls back to `key` when `code` is empty or was never seen going down.
 */
export function releaseKey(keys: Map<string, KeyState>, keyByCode: Map<string, string>, key: string, code: string): void {
    const pressed = (code && keyByCode.get(code)) || key;
    if (code) keyByCode.delete(code);
    keys.set(pressed, keyUp(keys.get(pressed)));
}
