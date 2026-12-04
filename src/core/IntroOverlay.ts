import gsap from 'gsap';
import './intro.css';
import { Config } from '../config/Config';
import type { SkinPreset } from '../config/SkinsConfig';
import { SkinManager } from './SkinManager';
import { AudioManager } from '../audio/AudioManager';
import { AnimationSlot } from './AnimationSlot';
import { decideIntroAction, intentForKey, isNavDir, moveFocus, type MenuIntent, type NavDir } from '../input/MenuNav';

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

// Static, trusted markup (no user data); 24x24 viewBox, drawn with currentColor.
export const ICON_SOUND_ON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z" fill="currentColor"/>' +
    '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
export const ICON_SOUND_OFF =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z" fill="currentColor"/>' +
    '<path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K, className: string, text?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export interface IntroOptions {
    /** True when re-opened mid-cave from the HUD: Play then reads "Resume — Depth N". */
    resume?: boolean;
    /** Overrides the Play label (e.g. "Resume — Practice 2 / 3"). */
    playLabel?: string;
    /** Optional secondary pill beside Play (Practice on boot, Skip practice mid-practice). */
    secondary?: { label: string; onSelect: () => void };
}

/**
 * Title + cosmetics screen shown on boot. Plain DOM/CSS (see intro.css) animated with GSAP;
 * it sits above TransitionOverlay and the canvas, over a dim scrim so the live cave and the
 * selected skin's look (ball, light, trail, bloom/CRT) preview behind it.
 *
 * Responsibilities: pick a skin (persisted by SkinManager), toggle mute, press Play.
 * It does NOT touch the world, input or music itself: Play invokes the `onPlay` callback
 * synchronously inside the user gesture (required for iOS/Safari audio), and the owner then
 * calls dismiss() and unlocks gameplay.
 *
 * Keyboard / gamepad: a virtual cursor walks every control (Play, the secondary pill, the skin cards, Mute) by
 * geometry (`moveFocus`). Arrows / WASD / D-pad / stick move it, Enter / Space / A press the highlighted item
 * (on a card: select that skin), and Esc / B / Start resume a mid-cave menu (Start also plays from the boot screen).
 * Keys arrive through this class's own window listener, the gamepad through `handleIntent()` (World polls it).
 * The cursor ring is hidden until the first keyboard / gamepad move and again after any pointer press, so the boot
 * screen has no ring and nothing is focused until a nav input. Mouse and touch go through the plain click handlers.
 */
export class IntroOverlay {
    private readonly root: HTMLDivElement;
    private readonly items: HTMLElement[];
    private readonly muteBtn: HTMLButtonElement;
    private readonly playBtn: HTMLButtonElement;
    private readonly secondaryBtn: HTMLButtonElement | null = null;
    private readonly titleEl: HTMLElement;
    private readonly cards = new Map<string, HTMLButtonElement>();
    private readonly presets: readonly SkinPreset[] = Config.Skins.presets;

    private readonly resume: boolean;
    /** Interactive controls in reading order: Play, the secondary pill, the skin cards, Mute. */
    private readonly navItems: HTMLElement[];
    private cursor = 0; // Index into navItems; Play by default so Enter / Start behave as they always did
    private navVisible = false;
    private pointerLast = false; // The latest input was a mouse / touch press (so focus changes are not cursor moves)
    private started = false;
    private readonly anim = new AnimationSlot();
    private unsubscribeMute: (() => void) | null = null;

    /**
     * @param options.resume True when re-opened mid-cave from the HUD: Play then reads "Resume — Depth N"
     *               (the current cave continues; it is not regenerated).
     */
    constructor(depth: number, private readonly onPlay: () => void, options: IntroOptions = {}) {
        const { resume = false } = options;
        this.resume = resume;
        const C = Config.Intro;

        this.root = el('div', 'echoes-intro');
        this.root.style.fontFamily = C.fontFamily;
        this.root.style.setProperty('--scrim-center', String(C.scrimCenterAlpha));
        this.root.style.setProperty('--scrim-edge', String(C.scrimEdgeAlpha));
        this.root.setAttribute('role', 'dialog');
        this.root.setAttribute('aria-label', C.title);

        const panel = el('div', 'echoes-intro__panel');

        this.titleEl = el('h1', 'echoes-intro__title echoes-intro__item', C.title);
        const tagline = el('p', 'echoes-intro__tagline echoes-intro__item', C.tagline);

        const skinsWrap = el('div', 'echoes-intro__skins-wrap echoes-intro__item');
        const skinsLabel = el('p', 'echoes-intro__skins-label', C.skinsLabel);
        skinsLabel.id = 'echoes-skins-label';
        const skins = el('div', 'echoes-intro__skins');
        skins.setAttribute('role', 'radiogroup');
        skins.setAttribute('aria-labelledby', skinsLabel.id);
        for (const skin of this.presets) {
            const card = this.buildCard(skin);
            this.cards.set(skin.id, card);
            skins.append(card);
        }
        skinsWrap.append(skinsLabel, skins);

        const playText = options.playLabel ?? (resume ? `${C.resumeLabel} ${depth}`
            : SkinManager.instance.getLevelsCompleted() > 0 ? `${C.continueLabel} ${depth}` : C.playLabel);
        this.playBtn = el('button', 'echoes-intro__play', playText);
        this.playBtn.type = 'button';
        this.playBtn.addEventListener('click', () => this.play());

        const actions = el('div', 'echoes-intro__actions echoes-intro__item');
        actions.append(this.playBtn);
        if (options.secondary) {
            const { label, onSelect } = options.secondary;
            this.secondaryBtn = el('button', 'echoes-intro__secondary', label);
            this.secondaryBtn.type = 'button';
            this.secondaryBtn.addEventListener('click', () => this.chooseSecondary(onSelect));
            actions.append(this.secondaryBtn);
        }

        this.muteBtn = el('button', 'echoes-intro__mute echoes-intro__item');
        this.muteBtn.type = 'button';
        this.muteBtn.addEventListener('click', () => {
            if (!this.started) AudioManager.instance.toggleMute();
        });

        panel.append(this.titleEl, tagline, skinsWrap, actions);
        this.root.append(panel, this.muteBtn);
        document.body.appendChild(this.root);

        this.items = [this.titleEl, tagline, skinsWrap, actions, this.muteBtn];
        this.navItems = [
            this.playBtn,
            ...(this.secondaryBtn ? [this.secondaryBtn] : []),
            ...this.cards.values(),
            this.muteBtn,
        ];

        this.syncSelection();
        this.renderMute(AudioManager.instance.isMuted());
        // Stays in sync with the M key and persisted state
        this.unsubscribeMute = AudioManager.instance.onMuteChanged(muted => this.renderMute(muted));
        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyUp);
        // A pointer press hides the cursor ring and puts the cursor back on Play (hover never touches it)
        this.root.addEventListener('pointerdown', this.onPointerDown);
        // Tab moves the cursor too, so the ring and Enter always agree with the focused control
        this.root.addEventListener('focusin', this.onFocusIn);
    }

    /** Fades the content in (call once fonts are loaded). Resolves when done or superseded (e.g. by dismiss). */
    reveal(): Promise<void> {
        const C = Config.Intro;
        return this.run(tl => {
            tl.fromTo(
                this.items,
                { opacity: 0, y: 14 },
                { opacity: 1, y: 0, duration: C.revealDuration, stagger: C.revealStagger, ease: 'power2.out' },
                0,
            );
        }).then(() => undefined);
    }

    /**
     * Fades the content and scrim out onto the cave. The overlay keeps capturing pointer events
     * until the fade completes (so nothing leaks to the canvas), then hides itself with
     * pointer-events: none and leaves the DOM. If something supersedes the fade, the promise still resolves
     * but the overlay is left in place for the newer animation.
     */
    dismiss(): Promise<void> {
        const duration = Config.Intro.dismissDuration;
        this.teardownListeners();
        (document.activeElement as HTMLElement | null)?.blur?.();
        return this.run(tl => {
            tl.to(this.items, { opacity: 0, y: -8, duration: duration * 0.5, ease: 'power1.in' }, 0);
            tl.to(this.root, { opacity: 0, duration, ease: 'power1.inOut' }, 0);
        }).then(finished => {
            if (!finished) return;
            Object.assign(this.root.style, { visibility: 'hidden', pointerEvents: 'none' });
            this.root.setAttribute('inert', '');
            this.root.remove();
        });
    }

    // ---- Skin picker -----------------------------------------------------------------------

    private buildCard(skin: SkinPreset): HTMLButtonElement {
        const card = el('button', 'echoes-skin');
        card.type = 'button';
        card.dataset.skinId = skin.id;
        card.setAttribute('role', 'radio');
        card.setAttribute('aria-label', `${skin.name}, ${skin.vibe}`);
        card.style.setProperty('--ball', hex(skin.ballColor));
        card.style.setProperty('--light-a', hex(skin.lightStart));
        card.style.setProperty('--light-b', hex(skin.lightEnd));
        card.style.setProperty('--trail-a', hex(skin.trailStart));
        card.style.setProperty('--trail-b', hex(skin.trailEnd));

        const preview = el('span', 'echoes-skin__preview');
        preview.append(el('span', 'echoes-skin__trail'), el('span', 'echoes-skin__ball'));
        card.append(
            preview,
            el('span', 'echoes-skin__name', skin.name),
            el('span', 'echoes-skin__vibe', skin.vibe),
        );

        card.addEventListener('click', () => this.select(skin.id));
        return card;
    }

    /** Persists the skin (SkinManager) and previews it live: World restyles the player and filters. */
    private select(id: string) {
        if (this.started) return;
        SkinManager.instance.setSkin(id);
        this.syncSelection();
    }

    /** Reflects the active skin in the radio state, roving tabindex, and title/Play accent color. */
    private syncSelection() {
        const active = SkinManager.instance.getActiveSkin();
        this.cards.forEach((card, id) => {
            const selected = id === active.id;
            card.setAttribute('aria-checked', String(selected));
            card.tabIndex = selected ? 0 : -1;
        });
        this.root.style.setProperty('--accent', hex(active.lightStart));
    }

    // ---- Mute ------------------------------------------------------------------------------

    private renderMute(muted: boolean) {
        this.muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
        this.muteBtn.setAttribute('aria-pressed', String(muted));
        this.muteBtn.setAttribute('aria-label', muted ? Config.Intro.unmuteLabel : Config.Intro.muteLabel);
    }

    // ---- Play / keyboard -------------------------------------------------------------------

    private play() {
        if (this.lockActions()) this.onPlay(); // Synchronous, inside the user gesture
    }

    private chooseSecondary(onSelect: () => void) {
        if (this.lockActions()) onSelect(); // Synchronous, inside the user gesture
    }

    /** First press wins: returns false if an action was already taken. */
    private lockActions(): boolean {
        if (this.started) return false;
        this.started = true;
        this.playBtn.setAttribute('aria-disabled', 'true');
        this.secondaryBtn?.setAttribute('aria-disabled', 'true');
        return true;
    }

    // ---- Keyboard / gamepad cursor ---------------------------------------------------------

    /**
     * One entry point for keyboard and gamepad intents. Moves shift the cursor (the first one only reveals the
     * ring where it already is); confirm presses the highlighted control through its normal click handler;
     * back / Start take the Play path where `decideIntroAction` allows it.
     */
    handleIntent(intent: MenuIntent) {
        this.pointerLast = false;
        const action = decideIntroAction(intent, { resume: this.resume, started: this.started });
        if (action === 'move' && isNavDir(intent)) this.moveCursor(intent);
        else if (action === 'activate') this.activateTarget().click();
        else if (action === 'play') this.play();
    }

    /**
     * What Enter / Space / A presses: the cursor's control. Exception: right after a mouse / touch press on Mute or
     * the secondary pill (the cursor is back on Play and hidden) the focused one keeps native key activation, as before.
     */
    private activateTarget(): HTMLElement {
        const focused = document.activeElement;
        if (!this.navVisible && focused && (focused === this.muteBtn || focused === this.secondaryBtn)) {
            return focused as HTMLElement;
        }
        return this.navItems[this.cursor];
    }

    private moveCursor(dir: NavDir) {
        if (!this.navVisible) {
            // First move only reveals the ring: on the control a mouse / touch press left focused, else on Play
            const focused = this.navItems.indexOf(document.activeElement as HTMLElement);
            this.setCursor(focused >= 0 ? focused : this.cursor);
            return;
        }
        const rects = this.navItems.map(item => {
            const r = item.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
        });
        const next = moveFocus(rects, this.cursor, dir);
        if (next !== null) this.setCursor(next);
    }

    /** Highlights `index` (and gives it DOM focus so assistive tech follows). */
    private setCursor(index: number) {
        this.navItems[this.cursor].removeAttribute('data-nav-cursor');
        this.cursor = index;
        const item = this.navItems[index];
        this.navVisible = true;
        this.root.classList.add('echoes-intro--nav');
        item.setAttribute('data-nav-cursor', '');
        item.focus({ preventScroll: true });
        item.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }

    private hideCursor() {
        // Drop the focus the cursor gave a control, so its Tab-focus ring can't outlive the hidden cursor
        if (this.navItems.includes(document.activeElement as HTMLElement)) (document.activeElement as HTMLElement).blur();
        this.navItems[this.cursor].removeAttribute('data-nav-cursor');
        this.cursor = 0;
        this.navVisible = false;
        this.root.classList.remove('echoes-intro--nav');
    }

    private readonly onPointerDown = () => {
        this.pointerLast = true;
        this.hideCursor();
    };

    private readonly onFocusIn = (e: FocusEvent) => {
        if (this.pointerLast) return; // A mouse / touch press focuses what it hits; that is not a cursor move
        const index = this.navItems.indexOf(e.target as HTMLElement);
        if (index < 0 || (index === this.cursor && this.navVisible)) return;
        this.navItems[this.cursor].removeAttribute('data-nav-cursor');
        this.cursor = index;
        this.navVisible = true;
        this.root.classList.add('echoes-intro--nav');
        this.navItems[index].setAttribute('data-nav-cursor', '');
    };

    private readonly onKeyDown = (e: KeyboardEvent) => {
        this.pointerLast = false;
        const intent = intentForKey(e);
        if (!intent) {
            // A held Enter / Space on a focused button would otherwise click it over and over
            if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
            return;
        }
        e.preventDefault(); // Also stops a focused button's own click from firing (we press it ourselves)
        this.handleIntent(intent);
    };

    /** Space clicks a focused button on keyup in some browsers; the keydown already handled it. */
    private readonly onKeyUp = (e: KeyboardEvent) => {
        if (e.key === ' ') e.preventDefault();
    };

    private teardownListeners() {
        window.removeEventListener('keydown', this.onKeyDown);
        window.removeEventListener('keyup', this.onKeyUp);
        this.unsubscribeMute?.();
        this.unsubscribeMute = null;
    }

    /**
     * Runs a timeline, killing any in-flight one first. Resolves true on completion, false if a later
     * reveal()/dismiss() superseded it (the earlier caller's promise still settles; see AnimationSlot).
     */
    private run(build: (tl: gsap.core.Timeline) => void): Promise<boolean> {
        return this.anim.run(onComplete => {
            const tl = gsap.timeline({ onComplete });
            build(tl);
            return tl;
        });
    }
}
