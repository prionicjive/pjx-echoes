/**
 * Which mouse buttons steer (pure). Only the primary button (`MouseEvent.button` 0) starts or ends the pointer
 * attractor: a right-click opens the context menu, which swallows its `mouseup`, so a right press that steered
 * would keep the ball chasing the cursor until the next left click. Middle / back / forward do nothing either.
 */
const PRIMARY_MOUSE_BUTTON = 0;

export function isSteeringButton(button: number): boolean {
    return button === PRIMARY_MOUSE_BUTTON;
}
