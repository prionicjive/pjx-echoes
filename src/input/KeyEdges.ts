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
