import gsap from 'gsap';
import './soundPrompt.css';
import { Config } from '../config/Config';
import { AudioManager } from '../audio/AudioManager';
import { decideSoundPrompt } from '../audio/SoundPromptRule';
import type { IntroOverlay } from './IntroOverlay';

/**
 * One-tap sound prompt for gamepad players (#158). WebKit never counts a pad press as a user
 * activation, so a pad-only player can leave audio locked. When a pad is in use and audio still
 * needs a tap, this shows `Config.Audio.soundPrompt.text` next to Play on the intro and, if play
 * starts locked, once as an in-cave line that fades by itself. Any tap anywhere unlocks audio
 * (AudioManager's gesture listener) and hides both. When to show: the pure `decideSoundPrompt`.
 */
export class SoundPrompt {
    private readonly el: HTMLParagraphElement;
    private tween: gsap.core.Timeline | gsap.core.Tween | null = null;
    /** The in-cave line is fading in or holding (not yet fading out). */
    private caveVisible = false;
    private caveShown = false;
    private introShown: IntroOverlay | null = null;

    constructor() {
        this.el = document.createElement('p');
        this.el.className = 'echoes-sound-prompt';
        this.el.style.fontFamily = Config.Hud.fontFamily;
        this.el.textContent = Config.Audio.soundPrompt.text;
        this.el.setAttribute('aria-hidden', 'true');
        document.body.appendChild(this.el);
    }

    /** Per frame: a few state reads; DOM work only when the decision changes. */
    update(intro: IntroOverlay | null, playing: boolean) {
        const audio = AudioManager.instance;
        const padUsed = audio.wasPadUsed();
        // Cheap exit for touch, mouse and keyboard players: nothing to show, nothing shown
        if (!padUsed && !this.introShown) return;

        const d = decideSoundPrompt({
            padUsed,
            audioLocked: audio.needsTap(),
            muted: audio.isMuted(),
            // A closing intro no longer counts: when the first pad press is the A / Start that plays,
            // the line would flash for the length of the fade. The in-cave line takes over.
            introOpen: intro !== null && !intro.isClosing(),
            playing,
            caveShown: this.caveShown,
        });

        const showOn = d.intro ? intro : null;
        // A closing intro keeps a line it already shows: it fades out with the intro instead of popping off
        const keep = showOn === null && this.introShown !== null && this.introShown === intro && intro.isClosing();
        if (showOn !== this.introShown && !keep) {
            this.introShown?.setSoundPrompt(false);
            showOn?.setSoundPrompt(true);
            this.introShown = showOn;
        }
        if (d.startCave) this.showCave();
        else if (d.hideCave && this.caveVisible) this.hideCave();
    }

    private showCave() {
        this.caveShown = true;
        this.caveVisible = true;
        const P = Config.Audio.soundPrompt;
        this.tween?.kill();
        gsap.set(this.el, { opacity: 0, visibility: 'visible' });
        this.tween = gsap.timeline({ onComplete: () => this.finish() })
            .to(this.el, { opacity: P.opacity, duration: P.fadeIn, delay: P.caveDelay, ease: 'power1.out' })
            .to(this.el, {
                opacity: 0, duration: P.fadeOut, delay: P.hold, ease: 'power1.in',
                onStart: () => { this.caveVisible = false; },
            });
    }

    /** Audio unlocked (or muted) while the line shows: fade it out now. */
    private hideCave() {
        this.caveVisible = false;
        this.tween?.kill();
        this.tween = gsap.to(this.el, {
            opacity: 0, duration: Config.Audio.soundPrompt.fadeOutEarly, ease: 'power1.in', onComplete: () => this.finish(),
        });
    }

    private finish() {
        this.tween = null;
        this.el.style.visibility = 'hidden';
    }
}
