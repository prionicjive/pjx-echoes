import gsap from 'gsap';
import './intro.css';
import './soundPrompt.css';
import { Config } from '../config/Config';
import { SkinManager } from './SkinManager';
import { AudioManager } from '../audio/AudioManager';
import { AnimationSlot } from './AnimationSlot';
import { decideIntroAction, intentForKey, isNavDir, moveFocus, tabStep, type MenuIntent, type NavDir } from '../input/MenuNav';
import type { ModeSettings } from '../storage/ModeSettings';
import type { ControlSettings } from '../storage/ControlSettings';
import { el } from './dom';
import { ICON_MODES, ModesDrawer } from './ModesDrawer';

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

// Static, trusted markup (no user data); 24x24 viewBox, drawn with currentColor.
export const ICON_SOUND_ON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z" fill="currentColor"/>' +
    '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
export const ICON_SOUND_OFF =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z" fill="currentColor"/>' +
    '<path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export interface IntroOptions {
    /** True when re-opened mid-cave from the HUD: Play then reads "Resume — Depth N". */
    resume?: boolean;
    /** Overrides the Play label (e.g. "Resume — Practice 2 / 3"). */
    playLabel?: string;
    /** Optional secondary pill beside Play (Practice on boot, Skip practice mid-practice). */
    secondary?: { label: string; onSelect: () => void };
    /** Saved progress exists (`SaveProgress`): Play reads "Continue — Depth N". */
    hasProgress?: boolean;
    /** Adds the top-left Modes button and its drawer, bound to these settings (`World.modeSettings`). */
    modeSettings?: ModeSettings;
    /** Adds the drawer's Controls section (#142), bound to `World.controlSettings`. */
    controlSettings?: ControlSettings;
    /** Adds the Copy cave link button (#145): the URL of the cave behind the pause screen (`CaveLink`). */
    caveLink?: string;
}

/**
 * Title screen shown on boot and as the pause menu (no skin picker since #178: Cool Cyan is the one loadout). Plain DOM/CSS (see intro.css) animated with GSAP;
 * it sits above TransitionOverlay and the canvas, over a dim scrim so the live cave shows behind it.
 *
 * Responsibilities: Modes, toggle mute, press Play, copy the cave's link (pause screen, `caveLink`).
 * It does NOT touch the world, input or music itself: Play invokes the `onPlay` callback
 * synchronously inside the user gesture (required for iOS/Safari audio), and the owner then
 * calls dismiss() and unlocks gameplay.
 *
 * Keyboard / gamepad: a virtual cursor walks every control (Play, the secondary pill, Modes, Mute) by
 * geometry (`moveFocus`). Arrows / WASD / D-pad / stick move it, Enter / Space / A press the highlighted item, and Esc / B / Start resume a mid-cave menu (Start also plays from the boot screen).
 * Keys arrive through this class's own window listener, the gamepad through `handleIntent()` (World polls it).
 * The cursor ring is hidden until the first keyboard / gamepad move and again after any pointer press, so the boot
 * screen has no ring and nothing is focused until a nav input. Mouse and touch go through the plain click handlers.
 *
 * Modes drawer (`ModesDrawer`, when `modeSettings` is given): while it is open the cursor's scope is the drawer's
 * controls only, the rest of the intro is `inert`, Tab / Shift+Tab wrap inside it (`tabStep`), and Esc / B / Start
 * close just the drawer (`closeDrawer`),
 * putting the cursor back on the Modes button. A pointer close hides the cursor, as any pointer press does.
 */
export class IntroOverlay {
    private readonly root: HTMLDivElement;
    private readonly panel: HTMLDivElement;
    private readonly items: HTMLElement[];
    private readonly muteBtn: HTMLButtonElement;
    private readonly playBtn: HTMLButtonElement;
    /** One-tap sound prompt for pad players (#158), under Play; hidden unless `SoundPrompt` shows it. */
    private readonly soundPromptEl: HTMLParagraphElement;
    private readonly secondaryBtn: HTMLButtonElement | null = null;
    private readonly modesBtn: HTMLButtonElement | null = null;
    /** Copy cave link (#145) and its fallback field, shown where the Clipboard API is missing or refuses. */
    private readonly linkBtn: HTMLButtonElement | null = null;
    private readonly linkField: HTMLInputElement | null = null;
    private readonly drawer: ModesDrawer | null = null;
    private readonly titleEl: HTMLElement;

    private readonly resume: boolean;
    /** Interactive controls in reading order: Play, the secondary pill, Modes, Mute. */
    private readonly mainNavItems: HTMLElement[];
    private cursor = 0; // Index into navItems (the active scope); Play by default so Enter / Start behave as they always did
    private navVisible = false;
    private pointerLast = false; // The latest input was a mouse / touch press (so focus changes are not cursor moves)
    private started = false;
    private readonly anim = new AnimationSlot();
    private unsubscribeMute: (() => void) | null = null;
    private unsubscribeModes: (() => void) | null = null;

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
        this.panel = panel;

        this.titleEl = el('h1', 'echoes-intro__title echoes-intro__item', C.title);
        const tagline = el('p', 'echoes-intro__tagline echoes-intro__item', C.tagline);

        const playText = options.playLabel ?? (resume ? `${C.resumeLabel} ${depth}`
            : options.hasProgress ? `${C.continueLabel} ${depth}` : C.playLabel);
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
        this.soundPromptEl = el('p', 'echoes-sound-prompt-intro', Config.Audio.soundPrompt.text);
        this.soundPromptEl.hidden = true;
        this.soundPromptEl.setAttribute('aria-live', 'polite');
        actions.append(this.soundPromptEl);
        if (options.caveLink) {
            const url = options.caveLink;
            this.linkBtn = el('button', 'echoes-intro__link', C.caveLink.label);
            this.linkBtn.type = 'button';
            this.linkField = el('input', 'echoes-intro__link-field');
            this.linkField.type = 'text';
            this.linkField.readOnly = true;
            this.linkField.value = url;
            this.linkField.hidden = true;
            this.linkField.setAttribute('aria-label', C.caveLink.fieldLabel);
            this.linkBtn.addEventListener('click', () => void this.copyCaveLink(url));
            actions.append(this.linkBtn, this.linkField);
        }

        this.muteBtn = el('button', 'echoes-intro__mute echoes-intro__item');
        this.muteBtn.type = 'button';
        this.muteBtn.addEventListener('click', () => {
            if (!this.started) AudioManager.instance.toggleMute();
        });

        panel.append(this.titleEl, tagline, actions);
        this.root.append(panel);

        const modeSettings = options.modeSettings;
        if (modeSettings) {
            const modesBtn = el('button', 'echoes-intro__modes echoes-intro__item');
            modesBtn.type = 'button';
            modesBtn.setAttribute('aria-haspopup', 'dialog');
            modesBtn.innerHTML = ICON_MODES;
            modesBtn.append(
                el('span', 'echoes-intro__modes-label', C.modes.buttonLabel),
                el('span', 'echoes-intro__modes-dot'),
            );
            modesBtn.addEventListener('click', () => this.openDrawer());
            this.root.append(modesBtn);
            this.modesBtn = modesBtn;
        }
        this.root.append(this.muteBtn);
        if (modeSettings) this.drawer = new ModesDrawer(this.root, modeSettings, () => this.closeDrawer(!this.pointerLast), options.controlSettings ?? null);
        document.body.appendChild(this.root);

        // Mute stays the last staggered item: generate-og waits for it to be fully opaque
        this.items = [this.titleEl, tagline, actions, ...(this.modesBtn ? [this.modesBtn] : []), this.muteBtn];
        this.mainNavItems = [
            this.playBtn,
            ...(this.secondaryBtn ? [this.secondaryBtn] : []),
            ...(this.linkBtn ? [this.linkBtn] : []),
            ...(this.modesBtn ? [this.modesBtn] : []),
            this.muteBtn,
        ];

        this.applyAccent();
        this.renderMute(AudioManager.instance.isMuted());
        // Stays in sync with the M key and persisted state
        this.unsubscribeMute = AudioManager.instance.onMuteChanged(muted => this.renderMute(muted));
        if (modeSettings) {
            this.renderModes(modeSettings);
            // Drawer switches and the active dot follow every change (drawer, `?debug` Masked button)
            this.unsubscribeModes = modeSettings.onChange(() => this.renderModes(modeSettings));
        }
        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyUp);
        // A pointer press hides the cursor ring and puts the cursor back on Play (hover never touches it)
        this.root.addEventListener('pointerdown', this.onPointerDown);
        // Tab moves the cursor too, so the ring and Enter always agree with the focused control
        this.root.addEventListener('focusin', this.onFocusIn);
    }

    /** Play (or the secondary pill) was chosen: the intro is fading out onto the cave. */
    isClosing(): boolean {
        return this.started;
    }

    /** Shows or hides the one-tap sound prompt under Play (driven by `SoundPrompt`). */
    setSoundPrompt(visible: boolean) {
        this.soundPromptEl.hidden = !visible;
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

    // ---- Accent ----------------------------------------------------------------------------

    /** Title / Play accent: the one loadout's light (Cool Cyan since #178; the customization screen #179 may vary it). */
    private applyAccent() {
        this.root.style.setProperty('--accent', hex(SkinManager.instance.getActiveSkin().lightStart));
    }

    // ---- Cave link (#145) ------------------------------------------------------------------

    /**
     * Copies the link with the Clipboard API. Where it is missing (plain http, old browsers) or refuses (no user
     * activation, as with a gamepad press in some browsers, or a denied permission), the link shows in a read-only
     * field, selected, to copy by hand; the button then says so.
     */
    private async copyCaveLink(url: string) {
        const C = Config.Intro.caveLink;
        if (!this.linkBtn || !this.linkField || this.started) return;
        let copied = false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                copied = true;
            }
        } catch {
            copied = false;
        }
        if (this.started) return;
        this.linkBtn.textContent = copied ? C.copiedLabel : C.manualLabel;
        this.linkField.hidden = copied;
        if (!copied) {
            this.linkField.focus({ preventScroll: true });
            this.linkField.select();
        }
    }

    // ---- Mute ------------------------------------------------------------------------------

    private renderMute(muted: boolean) {
        this.muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
        this.muteBtn.setAttribute('aria-pressed', String(muted));
        this.muteBtn.setAttribute('aria-label', muted ? Config.Intro.unmuteLabel : Config.Intro.muteLabel);
    }

    // ---- Modes drawer ----------------------------------------------------------------------

    /**
     * Active dot + aria-label on the Modes button ("Modes — Sentry Echoes on"), and the drawer's switches. The dot
     * marks a change from the defaults (Sentry Echoes is on out of the box, so "any switch on" would always light it).
     */
    private renderModes(settings: ModeSettings) {
        const C = Config.Intro.modes;
        const active = settings.activeFlags(C.rows.map(row => row.key));
        const labels = C.rows.filter(row => active.includes(row.key)).map(row => row.label);
        if (this.modesBtn) {
            this.modesBtn.toggleAttribute('data-active', settings.changedFromDefaults(C.rows.map(row => row.key)));
            this.modesBtn.setAttribute('aria-label',
                labels.length ? `${C.buttonLabel} — ${labels.join(', ')} ${C.activeSuffix}` : C.buttonLabel);
        }
        this.drawer?.sync();
    }

    /** The cursor's scope: the drawer's controls while it is open, else the intro's. */
    private get navItems(): HTMLElement[] {
        return this.drawer?.isOpen ? this.drawer.navItems : this.mainNavItems;
    }

    /** Everything but the drawer: no Tab, clicks or screen reader while the drawer is open. */
    private setMainInert(inert: boolean) {
        for (const node of [this.panel, this.modesBtn, this.muteBtn]) if (node) node.inert = inert;
    }

    /**
     * Modes pressed. A keyboard / gamepad press lands the cursor (with its ring) on the first switch; a pointer
     * press focuses the drawer panel instead, so there is no ring.
     */
    private openDrawer() {
        const drawer = this.drawer;
        if (!drawer || drawer.isOpen || this.started) return;
        const viaNav = !this.pointerLast;
        this.clearCursorMark();
        void drawer.open(); // Swaps the scope (navItems) synchronously
        this.setMainInert(true);
        this.cursor = 0;
        if (viaNav) {
            this.setCursor(0);
        } else {
            this.navVisible = false;
            this.root.classList.remove('echoes-intro--nav');
            drawer.focusPanel();
        }
    }

    /**
     * Closes only the drawer (the intro stays open). Via keyboard / gamepad (Esc / B / Start, or Enter on Close) the
     * cursor returns to the Modes button with its ring. Via pointer (backdrop, Close) the cursor is hidden, back on
     * Play, but DOM focus still returns to the Modes button (no ring: a focus after a pointer press is not
     * `:focus-visible`, and `onFocusIn` ignores it), so Tab and assistive tech continue from the opener.
     */
    private closeDrawer(viaNav: boolean) {
        const drawer = this.drawer;
        if (!drawer?.isOpen) return;
        this.clearCursorMark();
        void drawer.close(); // Swaps the scope back synchronously
        this.setMainInert(false);
        const modesIndex = this.modesBtn ? this.mainNavItems.indexOf(this.modesBtn) : -1;
        if (viaNav && modesIndex >= 0) {
            this.cursor = modesIndex;
            this.setCursor(modesIndex);
        } else {
            this.cursor = 0;
            this.navVisible = false;
            this.root.classList.remove('echoes-intro--nav');
            const modesBtn = this.modesBtn;
            if (modesBtn) {
                // Chrome carries :focus-visible over from earlier keyboard use; intro.css hides the ring for this
                // pointer-return focus until the button loses focus (a keyboard move still rings it via --nav)
                modesBtn.setAttribute('data-pointer-focus', '');
                modesBtn.addEventListener('blur', () => modesBtn.removeAttribute('data-pointer-focus'), { once: true });
                modesBtn.focus({ preventScroll: true });
            } else {
                (document.activeElement as HTMLElement | null)?.blur?.();
            }
        }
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
        const drawerOpen = this.drawer?.isOpen ?? false;
        const action = decideIntroAction(intent, { resume: this.resume, started: this.started, drawerOpen });
        if (action === 'move' && isNavDir(intent)) this.moveCursor(intent);
        else if (action === 'activate') this.activate();
        else if (action === 'play') this.play();
        else if (action === 'closeDrawer') this.closeDrawer(true);
    }

    /**
     * Confirm. After a pointer open of the drawer nothing in it is focused or highlighted (the panel has focus), so the
     * first confirm only reveals the cursor on the first switch, like a first move: it never flips a mode unseen.
     */
    private activate() {
        if (this.drawer?.isOpen && !this.navVisible && !this.navItems.includes(document.activeElement as HTMLElement)) {
            this.setCursor(this.cursor);
            return;
        }
        this.activateTarget().click();
    }

    /**
     * What Enter / Space / A presses: the cursor's control. Exception: right after a mouse / touch press on Mute,
     * Modes or the secondary pill (the cursor is back on Play and hidden) the focused one keeps native key activation,
     * as before; likewise a switch or Close pressed by pointer inside the open drawer.
     */
    private activateTarget(): HTMLElement {
        const focused = document.activeElement as HTMLElement | null;
        if (!this.navVisible && focused) {
            const keepsFocus = this.drawer?.isOpen
                ? this.navItems.includes(focused)
                : focused === this.muteBtn || focused === this.secondaryBtn || focused === this.modesBtn || focused === this.linkBtn;
            if (keepsFocus) return focused;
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

    /**
     * Hides the cursor and parks it on the first control of the ACTIVE scope: Play, or the first switch while the
     * drawer is open (so a pointer press inside the drawer never moves the cursor out of it).
     */
    private hideCursor() {
        // Drop the focus the cursor gave a control, so its Tab-focus ring can't outlive the hidden cursor
        if (this.navItems.includes(document.activeElement as HTMLElement)) (document.activeElement as HTMLElement).blur();
        this.clearCursorMark();
        this.cursor = 0;
        this.navVisible = false;
        this.root.classList.remove('echoes-intro--nav');
    }

    /** Removes the ring marker from the cursor's control in the active scope. */
    private clearCursorMark() {
        this.navItems[this.cursor]?.removeAttribute('data-nav-cursor');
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
        if (e.key === 'Tab' && this.drawer?.isOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Hard Tab trap: the rest of the intro is inert, but native Tab could still leave for the browser UI
            e.preventDefault();
            const items = this.navItems;
            this.setCursor(tabStep(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey));
            return;
        }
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
        this.unsubscribeModes?.();
        this.unsubscribeModes = null;
        this.drawer?.destroy();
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
