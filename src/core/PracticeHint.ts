import gsap from 'gsap';
import './hud.css';
import { Config } from '../config/Config';

/**
 * Room 1's single LIDAR cue: a faint line at the bottom-center of the screen. It never takes input
 * (pointer-events: none) and pads for safe areas. Game shows it while Room 1 is playable and retires
 * it (permanently) on the first real pulse or when Room 1 is left.
 */
export class PracticeHint {
    private readonly el: HTMLParagraphElement;
    private tween: gsap.core.Tween | null = null;
    private retired = false;

    constructor() {
        const H = Config.Practice.hint;
        const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
        this.el = document.createElement('p');
        this.el.className = 'echoes-practice-hint';
        this.el.style.fontFamily = Config.Hud.fontFamily;
        this.el.textContent = touch ? H.touchText : H.desktopText;
        this.el.setAttribute('aria-hidden', 'true');
        document.body.appendChild(this.el);
    }

    isRetired(): boolean {
        return this.retired;
    }

    /** Fades in after a short delay (no-op once retired). */
    show() {
        if (this.retired) return;
        const H = Config.Practice.hint;
        this.tween?.kill();
        this.el.style.visibility = 'visible';
        this.tween = gsap.to(this.el, { opacity: H.opacity, duration: H.fadeInDuration, delay: H.showDelay, ease: 'power1.out' });
    }

    /** Fades out but may be shown again (menu / transition lock). */
    hide() {
        this.fadeOut();
    }

    /** Fades out for good and removes the element. */
    retire() {
        if (this.retired) return;
        this.retired = true;
        this.fadeOut(() => this.el.remove());
    }

    private fadeOut(done?: () => void) {
        this.tween?.kill();
        this.tween = gsap.to(this.el, {
            opacity: 0,
            duration: Config.Practice.hint.fadeOutDuration,
            ease: 'power1.in',
            onComplete: () => {
                this.el.style.visibility = 'hidden';
                done?.();
            },
        });
    }
}
