import gsap from 'gsap';
import './hud.css';
import { Config } from '../config/Config';
import { AudioManager } from '../audio/AudioManager';
import { ICON_SOUND_ON, ICON_SOUND_OFF } from './IntroOverlay';

// Static, trusted markup; 24x24 viewBox drawn with currentColor. 2x2 grid = "skins / title".
const ICON_TITLE =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' +
    '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/>' +
    '<rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/></svg>';

/**
 * Minimal in-game HUD: depth label (top-left) and Mute / Title buttons (top-right).
 * Plain DOM/CSS (hud.css) + GSAP, sitting above the canvas but below the transition and intro overlays.
 *
 * It owns no game state: Game calls setVisible() from World's input-lock hook (hidden while the
 * intro or a level transition is up) and setDepth() when the depth changes. The container ignores
 * pointer events; only the buttons accept them, and they swallow pointer/touch/key events so
 * nothing reaches the canvas listeners (steering, swipes, double-tap LIDAR) or the window key
 * handler (Space = LIDAR).
 */
export class HudOverlay {
    private readonly root: HTMLDivElement;
    private readonly depthEl: HTMLParagraphElement;
    private readonly muteBtn: HTMLButtonElement;
    private readonly titleBtn: HTMLButtonElement;
    private readonly unsubscribeMute: () => void;
    private tween: gsap.core.Tween | null = null;
    private shown = false;

    constructor(depth: number, private readonly onTitle: () => void) {
        const C = Config.Hud;

        this.root = document.createElement('div');
        this.root.className = 'echoes-hud';
        this.root.style.fontFamily = C.fontFamily;
        this.root.dataset.echoes = 'hud';

        this.depthEl = document.createElement('p');
        this.depthEl.className = 'echoes-hud__depth';
        this.depthEl.setAttribute('aria-live', 'off');
        this.setDepth(depth);

        const actions = document.createElement('div');
        actions.className = 'echoes-hud__actions';

        this.muteBtn = this.buildButton();
        this.muteBtn.addEventListener('click', () => AudioManager.instance.toggleMute());

        this.titleBtn = this.buildButton();
        this.titleBtn.innerHTML = ICON_TITLE;
        this.titleBtn.setAttribute('aria-label', C.titleLabel);
        this.titleBtn.addEventListener('click', () => this.onTitle());

        actions.append(this.muteBtn, this.titleBtn);
        this.root.append(this.depthEl, actions);
        document.body.appendChild(this.root);

        this.renderMute(AudioManager.instance.isMuted());
        // Stays in sync with the M key, the intro's mute button and persisted state
        this.unsubscribeMute = AudioManager.instance.onMuteChanged(muted => this.renderMute(muted));
    }

    setDepth(depth: number) {
        this.depthEl.textContent = `${Config.Hud.depthLabel} ${depth}`;
    }

    /** Fades the HUD in/out. Hidden means visibility: hidden, so the buttons can't be tapped either. */
    setVisible(visible: boolean) {
        if (visible === this.shown) return;
        this.shown = visible;
        const C = Config.Hud;
        this.tween?.kill();
        if (visible) {
            this.root.style.visibility = 'visible';
            this.tween = gsap.to(this.root, { opacity: 1, duration: C.fadeInDuration, ease: 'power1.out' });
        } else {
            this.blurButtons();
            this.tween = gsap.to(this.root, {
                opacity: 0,
                duration: C.fadeOutDuration,
                ease: 'power1.in',
                onComplete: () => { if (!this.shown) this.root.style.visibility = 'hidden'; },
            });
        }
    }

    destroy() {
        this.unsubscribeMute();
        this.tween?.kill();
        this.root.remove();
    }

    private buildButton(): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'echoes-hud__btn';

        // Keep the tap away from the canvas (steering, swipe, double-tap LIDAR). The canvas isn't an
        // ancestor so these events can't reach it anyway; this also guards any document-level listener.
        const swallow = (e: Event) => e.stopPropagation();
        for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchmove']) {
            btn.addEventListener(type, swallow, { passive: true });
        }
        // Space/Enter on a focused button must not also reach the window handler (Space = LIDAR).
        btn.addEventListener('keydown', swallow);
        btn.addEventListener('keyup', swallow);
        // Drop focus after any activation so later key presses go to the game, not the button.
        btn.addEventListener('click', () => btn.blur());
        return btn;
    }

    private blurButtons() {
        if (document.activeElement === this.muteBtn || document.activeElement === this.titleBtn) {
            (document.activeElement as HTMLElement).blur();
        }
    }

    private renderMute(muted: boolean) {
        this.muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
        this.muteBtn.setAttribute('aria-pressed', String(muted));
        this.muteBtn.setAttribute('aria-label', muted ? Config.Hud.unmuteLabel : Config.Hud.muteLabel);
    }
}
