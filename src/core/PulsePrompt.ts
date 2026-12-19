import gsap from 'gsap';
import { Config } from '../config/Config';
import { pulsePromptText, type InputDevice, type PadFamily } from '../input/InputPrompts';

/**
 * How to pulse (#256: playtesters couldn't find it): one line at the bottom centre, in every teaching style, naming the
 * control of the device in use ("Press Space", "Double-tap", "Press A / ✕ / B") and switching the moment the player
 * does. It waits a moment into play, hides while the game is paused or between caves, and goes for good on the first
 * real pulse (`LidarManager.onFired`). DOM like the HUD (`coach.css`), never interactive.
 */
export class PulsePrompt {
    private readonly el: HTMLParagraphElement;
    private tween: gsap.core.Tween | null = null;
    private text = '';
    private playTime = 0;
    private shown = false;
    private retired = false;

    constructor() {
        this.el = document.createElement('p');
        this.el.className = 'echoes-pulse-prompt';
        this.el.style.fontFamily = Config.Hud.fontFamily;
        this.el.setAttribute('role', 'status');
        document.body.appendChild(this.el);
    }

    /** Per frame: a few comparisons; DOM work only when the device or the shown state changes. */
    update(dt: number, playing: boolean, device: InputDevice, family: PadFamily, padThrust: boolean): void {
        if (this.retired) return;
        if (!playing) {
            this.playTime = 0;
            this.setShown(false);
            return;
        }
        const text = pulsePromptText(Config.Onboarding.pulsePrompt, device, family, padThrust);
        if (text !== this.text) {
            this.text = text;
            this.el.textContent = text;
        }
        this.playTime += dt;
        if (this.playTime >= Config.Onboarding.pulsePrompt.showDelay) this.setShown(true);
    }

    /** The first real pulse: fades out and is gone for the rest of the page. */
    retire(): void {
        if (this.retired) return;
        this.retired = true;
        this.fade(0, () => this.el.remove());
    }

    destroy(): void {
        this.tween?.kill();
        this.el.remove();
    }

    private setShown(shown: boolean): void {
        if (shown === this.shown) return;
        this.shown = shown;
        if (shown) this.el.style.visibility = 'visible';
        this.fade(shown ? Config.Onboarding.pulsePrompt.opacity : 0, shown ? undefined : () => { this.el.style.visibility = 'hidden'; });
    }

    private fade(opacity: number, done?: () => void): void {
        const C = Config.Onboarding;
        this.tween?.kill();
        this.tween = gsap.to(this.el, {
            opacity,
            duration: opacity > 0 ? C.fadeIn : C.fadeOut,
            ease: opacity > 0 ? 'power1.out' : 'power1.in',
            onComplete: done,
        });
    }
}
