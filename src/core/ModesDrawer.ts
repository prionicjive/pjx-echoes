import gsap from 'gsap';
import { Config } from '../config/Config';
import type { ControlSettings } from '../storage/ControlSettings';
import type { ModeSettings } from '../storage/ModeSettings';
import { AnimationSlot } from './AnimationSlot';
import { el } from './dom';

// Static, trusted markup (no user data); 24x24 viewBox, drawn with currentColor.
export const ICON_MODES =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h8M18 7h2M4 17h2M12 17h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="15" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<circle cx="9" cy="17" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const ICON_CLOSE =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** The panel at rest while open (end of `open()`, and the rotate snap). */
const PANEL_OPEN = { opacity: 1, xPercent: 0, yPercent: 0 } as const;

/** Intro-root custom properties at the end of `open()` / `close()`, shared by the tweens and the rotate snap. */
function hostVars(open: boolean): Record<string, number> {
    const C = Config.Intro;
    return open
        ? { '--scrim-center': C.modes.scrimCenterAlpha, '--scrim-edge': C.modes.scrimEdgeAlpha, '--dim': C.modes.panelDimAlpha }
        : { '--scrim-center': C.scrimCenterAlpha, '--scrim-edge': C.scrimEdgeAlpha, '--dim': 1 };
}

/**
 * The Modes drawer: a bottom sheet (phones in portrait) or right side sheet (wide / landscape) over the intro,
 * with one switch row per `Config.Intro.modes.rows` entry bound to `ModeSettings`.
 *
 * It lives inside the intro root and owns only its DOM and its one animation (`AnimationSlot`). Keyboard /
 * gamepad navigation, the focus scope and `inert` on the rest of the intro stay in `IntroOverlay`, which reads
 * `navItems` and calls `open()` / `close()`; the drawer adds no window or key listeners. While it is open the
 * intro's scrim lightens and its content dims (`--dim`), so a mode's effect previews live on the cave behind.
 */
export class ModesDrawer {
    readonly root: HTMLDivElement;
    /** Focus scope while open, in reading order: the switch rows, then Close. */
    readonly navItems: HTMLElement[];
    private readonly panel: HTMLElement;
    private readonly backdrop: HTMLDivElement;
    /** Every switch with how to read and flip it: the mode rows, then the Controls rows. */
    private readonly switches: { button: HTMLButtonElement; isOn: () => boolean }[] = [];
    private readonly anim = new AnimationSlot();
    private readonly sideSheet: MediaQueryList | null;
    private openState = false;

    /**
     * @param host The intro root: its scrim / dim custom properties are tweened, and the drawer is appended to it.
     * @param onRequestClose Backdrop or Close pressed; the owner decides how focus returns, then calls `close()`.
     */
    constructor(
        private readonly host: HTMLElement,
        settings: ModeSettings,
        onRequestClose: () => void,
        controls: ControlSettings | null = null,
    ) {
        const C = Config.Intro.modes;
        this.root = el('div', 'echoes-modes');
        this.root.hidden = true;
        this.root.inert = true;

        this.backdrop = el('div', 'echoes-modes__backdrop');
        this.backdrop.addEventListener('click', onRequestClose);

        this.panel = el('section', 'echoes-modes__panel');
        this.panel.tabIndex = -1; // Pointer opens focus the panel itself (no ring), so assistive tech starts inside
        this.panel.setAttribute('role', 'dialog');
        this.panel.setAttribute('aria-modal', 'true');

        const header = el('header', 'echoes-modes__header');
        const title = el('h2', 'echoes-modes__title', C.title);
        title.id = 'echoes-modes-title';
        this.panel.setAttribute('aria-labelledby', title.id);
        const closeBtn = el('button', 'echoes-modes__close');
        closeBtn.type = 'button';
        closeBtn.innerHTML = ICON_CLOSE;
        closeBtn.setAttribute('aria-label', C.closeLabel);
        closeBtn.addEventListener('click', onRequestClose);
        header.append(title, closeBtn);

        const list = el('ul', 'echoes-modes__list');
        for (const row of C.rows) {
            list.append(this.addSwitch(row, 'mode', () => settings.isOn(row.key), on => settings.set(row.key, on)));
        }
        this.panel.append(header, list);

        if (controls) {
            const heading = el('h3', 'echoes-modes__subtitle', C.controlsTitle);
            const controlList = el('ul', 'echoes-modes__list');
            for (const row of C.controlRows) {
                controlList.append(this.addSwitch(row, 'control', () => controls.isOn(row.key), on => controls.set(row.key, on)));
            }
            this.panel.append(heading, controlList);
        }

        this.root.append(this.backdrop, this.panel);
        host.append(this.root);
        host.style.setProperty('--dim', '1');

        this.navItems = [...this.switches.map(s => s.button), closeBtn];
        this.sideSheet = typeof window.matchMedia === 'function' ? window.matchMedia(C.sideSheetQuery) : null;
        this.sideSheet?.addEventListener('change', this.onLayoutChange);
        this.applyLayout();
        this.sync();
    }

    get isOpen(): boolean {
        return this.openState;
    }

    /** Re-reads every switch (the owner calls it on `onChange`, so the `?debug` Masked button stays in sync). */
    sync(): void {
        for (const { button, isOn } of this.switches) button.setAttribute('aria-checked', String(isOn()));
    }

    /** Panel focus for a pointer open: inside the dialog, but no nav ring. */
    focusPanel(): void {
        this.panel.focus({ preventScroll: true });
    }

    /** Shows the drawer and slides it in. `isOpen` flips synchronously. */
    open(): Promise<boolean> {
        const C = Config.Intro.modes;
        this.openState = true;
        this.applyLayout();
        this.root.hidden = false;
        this.root.inert = false;
        this.host.classList.add('echoes-intro--drawer');
        const offset = this.slideOffset();
        return this.anim.run(onComplete => {
            const tl = gsap.timeline({ onComplete });
            tl.fromTo(this.panel, { opacity: 0, ...offset }, { ...PANEL_OPEN, duration: C.openDuration, ease: 'power3.out' }, 0);
            tl.to(this.backdrop, { opacity: 1, duration: C.openDuration, ease: 'power1.out' }, 0);
            tl.to(this.host, { ...hostVars(true), duration: C.openDuration, ease: 'power1.out' }, 0);
            return tl;
        });
    }

    /** Slides the drawer out and restores the scrim. `isOpen` flips synchronously; it hides itself on completion. */
    close(): Promise<boolean> {
        const C = Config.Intro.modes;
        this.openState = false;
        this.root.inert = true;
        const offset = this.slideOffset();
        return this.anim.run(onComplete => {
            const tl = gsap.timeline({ onComplete });
            tl.to(this.panel, { opacity: 0, ...offset, duration: C.closeDuration, ease: 'power2.in' }, 0);
            tl.to(this.backdrop, { opacity: 0, duration: C.closeDuration, ease: 'power1.in' }, 0);
            tl.to(this.host, { ...hostVars(false), duration: C.closeDuration, ease: 'power1.inOut' }, 0);
            return tl;
        }).then(finished => {
            if (finished) this.hideClosed();
            return finished;
        });
    }

    /** The closed resting state once nothing is animating. */
    private hideClosed(): void {
        this.root.hidden = true;
        this.host.classList.remove('echoes-intro--drawer');
    }

    /** Kills the in-flight animation and drops the media-query listener (the DOM leaves with the intro root). */
    destroy(): void {
        this.anim.cancel();
        this.sideSheet?.removeEventListener('change', this.onLayoutChange);
        this.openState = false;
    }

    /** One switch row (`<li>`), registered for `sync()` and the focus scope. A click flips it and re-syncs. */
    private addSwitch(
        row: { key: string; label: string; description: string },
        kind: 'mode' | 'control',
        isOn: () => boolean,
        set: (on: boolean) => void,
    ): HTMLLIElement {
        const button = el('button', 'echoes-mode');
        button.type = 'button';
        button.setAttribute('role', 'switch');
        button.dataset[kind] = row.key;

        const label = el('span', 'echoes-mode__label', row.label);
        label.id = `echoes-${kind}-${row.key}-label`;
        const desc = el('span', 'echoes-mode__desc', row.description);
        desc.id = `echoes-${kind}-${row.key}-desc`;
        button.setAttribute('aria-labelledby', label.id);
        button.setAttribute('aria-describedby', desc.id);

        const text = el('span', 'echoes-mode__text');
        text.append(label, desc);
        const track = el('span', 'echoes-mode__switch');
        track.append(el('span', 'echoes-mode__thumb'));
        button.append(text, track);

        button.addEventListener('click', () => {
            set(!isOn());
            this.sync(); // Mode changes also re-sync through the owner's onChange; control rows have no other listener
        });
        this.switches.push({ button, isOn });
        const item = el('li', 'echoes-modes__item');
        item.append(button);
        return item;
    }

    /** Where the panel slides from: off the bottom (bottom sheet) or the right edge (side sheet); none for reduced motion. */
    private slideOffset(): { xPercent: number; yPercent: number } {
        if (window.matchMedia?.(REDUCED_MOTION).matches) return { xPercent: 0, yPercent: 0 };
        return this.root.dataset.layout === 'side' ? { xPercent: 100, yPercent: 0 } : { xPercent: 0, yPercent: 100 };
    }

    private applyLayout(): void {
        this.root.dataset.layout = this.sideSheet?.matches ? 'side' : 'bottom';
    }

    /**
     * Rotating / resizing swaps the sheet in place (no slide). A slide still in flight would finish along the old
     * axis, so it is cut short at its end state: open, or closed and hidden (the cancelled `close()` resolves
     * `false` and skips its own hide).
     */
    private readonly onLayoutChange = () => {
        this.applyLayout();
        this.anim.cancel();
        if (this.openState) {
            gsap.set(this.panel, PANEL_OPEN);
            gsap.set(this.backdrop, { opacity: 1 });
            gsap.set(this.host, hostVars(true));
        } else if (!this.root.hidden) {
            gsap.set(this.panel, { opacity: 0 });
            gsap.set(this.backdrop, { opacity: 0 });
            gsap.set(this.host, hostVars(false));
            this.hideClosed();
        }
    };
}
