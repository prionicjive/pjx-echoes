import gsap from 'gsap';
import { TransitionConfig } from '../config/TransitionConfig';
import { AnimationSlot } from './AnimationSlot';

/**
 * Full-viewport HTML/CSS overlay used for level transitions (and as the opaque black cover
 * while the game boots, until the intro screen takes over and this fades out beneath it).
 *
 * Lives in the DOM (outside the canvas) so it survives World resets, sits above the
 * bloom/CRT chain, and stays full-screen/centered on resize or rotation via CSS alone.
 * Animated with plain CSS properties through GSAP (no PixiPlugin involvement).
 *
 * It is created opaque and visible so the canvas never flashes before the intro appears.
 */
export interface TransitionCard {
    title: string;
    /** A quote in place of the title (the light-out card's aphorism): smaller, quieter type. */
    quote?: string;
    subtitle?: string;
}

export class TransitionOverlay {
    private readonly root: HTMLDivElement;
    private readonly content: HTMLDivElement;
    private readonly depthEl: HTMLDivElement;
    private readonly quoteEl: HTMLDivElement;
    private readonly subtitleEl: HTMLDivElement;

    private readonly anim = new AnimationSlot();

    constructor() {
        this.root = document.createElement('div');
        Object.assign(this.root.style, {
            position: 'fixed',
            inset: '0',
            width: '100%',
            height: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#000',
            opacity: '1',
            visibility: 'visible',
            pointerEvents: 'all',
            zIndex: '1000',
            touchAction: 'none',
            userSelect: 'none',
            fontFamily: TransitionConfig.fontFamily,
            color: '#fff',
            textAlign: 'center',
        });
        // Dynamic viewport height keeps it full-screen under mobile browser chrome
        if (typeof CSS !== 'undefined' && CSS.supports?.('height', '100dvh')) {
            this.root.style.height = '100dvh';
        }
        this.root.setAttribute('aria-hidden', 'true');
        this.root.dataset.echoes = 'transition-cover'; // Stable hook for scripts/generate-og.mjs

        this.content = document.createElement('div');
        Object.assign(this.content.style, {
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1rem',
            padding: '0 1.5rem',
            opacity: '0', // Text stays hidden until fonts are ready (no fallback-font flash)
        });

        this.depthEl = document.createElement('div');
        Object.assign(this.depthEl.style, {
            fontSize: 'clamp(2.5rem, 10vmin, 6rem)',
            letterSpacing: '0.2em',
            textShadow: '0 0 18px rgba(50, 221, 255, 0.6)',
        });
        this.depthEl.dataset.echoesFont = 'title'; // The `?debug` title-font preview's hook (dev/UiFontPreview)

        // A quote reads as a line of text, not a heading: a third of the title's size, no glow, soft white
        this.quoteEl = document.createElement('div');
        Object.assign(this.quoteEl.style, {
            fontSize: 'clamp(1.35rem, 4.6vmin, 2.25rem)',
            letterSpacing: '0.04em',
            lineHeight: '1.3',
            maxWidth: '30rem',
            opacity: '0.9',
            textWrap: 'balance',
            display: 'none',
        });

        this.subtitleEl = document.createElement('div');
        Object.assign(this.subtitleEl.style, {
            fontSize: 'clamp(1rem, 3vmin, 1.5rem)',
            letterSpacing: '0.08em',
            opacity: '0.7',
            maxWidth: '32rem',
        });

        this.content.append(this.depthEl, this.quoteEl, this.subtitleEl);
        this.root.append(this.content);
        document.body.appendChild(this.root);
        // The card covers the canvas, so its taps and clicks land here, never on the game's own listeners
        this.root.addEventListener('pointerdown', () => { for (const cb of this.tapListeners) cb(); });
    }

    private readonly tapListeners: (() => void)[] = [];

    /** Calls `cb` on every tap or click on the overlay (whatever it shows: the listener decides what it means). */
    onTap(cb: () => void): void {
        this.tapListeners.push(cb);
    }

    /**
     * Sets the title (or, for a card with a `quote`, the quote in its place) and the subtitle. Under a quote the
     * subtitle is quieter still.
     */
    setContent(card: TransitionCard) {
        const quoted = card.quote !== undefined;
        this.depthEl.textContent = card.title;
        this.depthEl.style.display = quoted ? 'none' : '';
        this.quoteEl.textContent = card.quote ?? '';
        this.quoteEl.style.display = quoted ? '' : 'none';
        this.subtitleEl.textContent = card.subtitle ?? '';
        this.subtitleEl.style.opacity = quoted ? '0.45' : '0.7';
        this.subtitleEl.style.fontSize = quoted ? 'clamp(0.85rem, 2.4vmin, 1.15rem)' : 'clamp(1rem, 3vmin, 1.5rem)';
    }

    /** Fades the overlay in over the game and animates the text in. Resolves when done or superseded. */
    show(card: TransitionCard, duration: number = TransitionConfig.fadeInDuration): Promise<void> {
        this.setContent(card);
        Object.assign(this.root.style, { visibility: 'visible', pointerEvents: 'all' });
        return this.run(tl => {
            tl.fromTo(this.root, { opacity: 0 }, { opacity: 1, duration, ease: 'power1.inOut' }, 0);
            this.textIn(tl, duration * 0.3, duration);
        }).then(() => undefined);
    }

    /**
     * Fades the overlay out; on completion it is hidden and never intercepts pointer events.
     * If a show() supersedes it, the promise still resolves but the overlay is left visible for the show.
     */
    hide(duration: number = TransitionConfig.fadeOutDuration): Promise<void> {
        return this.run(tl => {
            tl.to(this.content, { opacity: 0, y: -8, duration: duration * 0.5, ease: 'power1.in' }, 0);
            tl.to(this.root, { opacity: 0, duration, ease: 'power1.inOut' }, 0);
        }).then(finished => {
            if (finished) Object.assign(this.root.style, { visibility: 'hidden', pointerEvents: 'none' });
        });
    }

    private textIn(tl: gsap.core.Timeline, at: number, duration: number) {
        tl.fromTo(
            this.content,
            { opacity: 0, y: 8, letterSpacing: '0.12em' },
            { opacity: 1, y: 0, letterSpacing: '0.02em', duration, ease: 'power2.out' },
            at,
        );
    }

    /**
     * Runs a timeline, killing any in-flight one first. Resolves true on completion, false if a later
     * show()/hide() superseded it (the earlier caller's promise still settles; see AnimationSlot).
     */
    private run(build: (tl: gsap.core.Timeline) => void): Promise<boolean> {
        return this.anim.run(onComplete => {
            const tl = gsap.timeline({ onComplete });
            build(tl);
            return tl;
        });
    }

}
