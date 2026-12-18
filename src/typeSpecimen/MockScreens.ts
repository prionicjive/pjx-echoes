import { HudConfig } from '../config/HudConfig';
import { IntroConfig } from '../config/IntroConfig';
import { TransitionConfig } from '../config/TransitionConfig';

/**
 * The mock game screens of the type specimen (#189): the intro, pause menu, transition cards, Modes drawer and HUD
 * drawn with the real copy and sizes (container units, following intro.css / hud.css / TransitionOverlay), with a
 * title font and a text font that can differ. Shared by the shortlist and the font browser.
 */

export type ScreenId = 'intro' | 'pause' | 'depth' | 'lightOut' | 'modes' | 'hud';

export const SCREENS: readonly { id: ScreenId; label: string }[] = [
    { id: 'intro', label: 'Intro' },
    { id: 'pause', label: 'Pause' },
    { id: 'depth', label: 'Depth card' },
    { id: 'lightOut', label: 'Light-out card' },
    { id: 'modes', label: 'Modes drawer' },
    { id: 'hud', label: 'In play' },
];

export interface MockOptions {
    /** CSS font-family for the big titles (ECHOES, DEPTH N, the Modes heading). */
    titleFont: string;
    /** CSS font-family for everything else: taglines, buttons, rows, quotes, hints. */
    uiFont: string;
    titleText: string;
    exitLine: string;
    deathLine: string;
}

const SAMPLE_DEPTH = 7;

/** Fallback copy for the cards until the aphorism files load. */
export const FALLBACK_EXIT_LINE: string = TransitionConfig.exit.fallbackAphorisms[0];
export const FALLBACK_DEATH_LINE: string = TransitionConfig.death.fallbackAphorisms[0];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** First non-comment line of an aphorisms file, or the fallback. */
export async function firstLine(url: string, fallback: string): Promise<string> {
    try {
        const text = await (await fetch(`/${url}`)).text();
        return text.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('#')) ?? fallback;
    } catch {
        return fallback;
    }
}

/** One mock screen in a 16:9 frame, sized in container units so it scales like the real one. */
export function mockFrame(screen: ScreenId, o: MockOptions): HTMLElement {
    const frame = el('div', `ts-frame ts-frame--${screen}`);
    frame.style.setProperty('--ui-font', o.uiFont);
    frame.style.setProperty('--title-font', o.titleFont);
    frame.append(el('div', 'ts-cave'));

    const title = () => el('h3', 'ts-title', o.titleText);
    const corner = (cls: string, glyph: string) => el('span', `ts-icon ${cls}`, glyph);

    if (screen === 'intro' || screen === 'pause') {
        const scrim = el('div', 'ts-scrim');
        const panel = el('div', 'ts-panel');
        const actions = el('div', 'ts-actions');
        const play = el('span', 'ts-play', screen === 'intro' ? IntroConfig.playLabel : `${IntroConfig.resumeLabel} ${SAMPLE_DEPTH}`);
        actions.append(play);
        if (screen === 'intro') actions.append(el('span', 'ts-secondary', IntroConfig.tutorialLabel));
        panel.append(title(), el('p', 'ts-tagline', IntroConfig.tagline), actions);
        scrim.append(panel, corner('ts-icon--modes', '≡'), corner('ts-icon--mute', '♪'));
        frame.append(scrim);
    } else if (screen === 'depth' || screen === 'lightOut') {
        const cover = el('div', 'ts-cover');
        if (screen === 'depth') {
            const t = el('div', 'ts-depth', `${TransitionConfig.depthLabel} ${SAMPLE_DEPTH}`);
            t.style.fontFamily = 'var(--title-font)';
            cover.append(t, el('div', 'ts-sub', o.exitLine));
        } else {
            cover.append(el('div', 'ts-quote', o.deathLine), el('div', 'ts-sub ts-sub--quiet', `${TransitionConfig.depthLabel} ${SAMPLE_DEPTH}`));
        }
        frame.append(cover);
    } else if (screen === 'modes') {
        const scrim = el('div', 'ts-scrim ts-scrim--light');
        const sheet = el('div', 'ts-sheet');
        const h = el('h3', 'ts-sheet-title', IntroConfig.modes.title);
        sheet.append(h);
        const row = (label: string, desc: string, on: boolean) => {
            const r = el('div', 'ts-row');
            const text = el('div');
            text.append(el('div', 'ts-row-label', label), el('div', 'ts-row-desc', desc));
            r.append(text, el('span', `ts-switch${on ? ' is-on' : ''}`));
            return r;
        };
        IntroConfig.modes.rows.forEach((m, i) => sheet.append(row(m.label, m.description, i === 2)));
        sheet.append(el('h4', 'ts-sheet-sub', IntroConfig.modes.controlsTitle));
        for (const m of IntroConfig.modes.controlRows) sheet.append(row(m.label, m.description, false));
        scrim.append(sheet);
        frame.append(scrim);
    } else {
        const hud = el('div', 'ts-hud');
        hud.append(corner('ts-icon--hud', '♪'), corner('ts-icon--hud', '❚❚'));
        hud.title = HudConfig.titleLabel;
        frame.append(el('div', 'ts-orb'), hud, el('p', 'ts-hint', 'Press Space to fire LIDAR'));
    }
    return frame;
}
