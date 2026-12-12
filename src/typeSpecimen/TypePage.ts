import { IntroConfig } from '../config/IntroConfig';
import { TransitionConfig } from '../config/TransitionConfig';
import { HudConfig } from '../config/HudConfig';
import {
    CURRENT_UI_FONT, UI_FONT_CANDIDATES, UI_FONT_DIR, UI_FONT_LICENSE, UI_FONT_STYLE_LABELS, type UiFontCandidate, type UiFontId,
    type UiFontScope, type UiFontStyle,
} from '../config/UiFontCandidates';
import { uiFontFaces } from '../dev/UiFontPreview';

/**
 * Type specimen (#189): every candidate UI font (`UiFontCandidates`) on scaled mock-ups of the intro, pause menu,
 * Modes drawer, transition cards and HUD, with its licence, side by side with the game's current font. The mock-ups
 * follow intro.css / TransitionOverlay in container units; "Open in game" shows the real screens (`?debug&font=`).
 * Stars are kept in localStorage; Copy picks puts them on the clipboard to paste back.
 */

type ScreenId = 'intro' | 'pause' | 'depth' | 'lightOut' | 'modes' | 'hud';

const SCREENS: readonly { id: ScreenId; label: string }[] = [
    { id: 'intro', label: 'Intro' },
    { id: 'pause', label: 'Pause' },
    { id: 'depth', label: 'Depth card' },
    { id: 'lightOut', label: 'Light-out card' },
    { id: 'modes', label: 'Modes drawer' },
    { id: 'hud', label: 'In play' },
];

/** The current font, as a card: Jersey 10 (OFL, Google Fonts), already in the game. */
const CURRENT: UiFontCandidate = {
    id: CURRENT_UI_FONT, name: 'Jersey 10 (current)', designer: 'Sarah Cadigan-Fried',
    source: 'https://fonts.google.com/specimen/Jersey+10',
    note: 'The pixel face the game uses today, for comparison (shown with every style).', capsOnly: false, style: 'quadrata',
};

const STAR_KEY = 'echoes.typeSpecimen.stars';
const CHOICE_KEY = 'echoes.typeSpecimen.choice';
const SAMPLE_DEPTH = 7;

const family = (c: UiFontCandidate) => (c.id === CURRENT_UI_FONT ? TransitionConfig.fontFamily : `"${c.id}", serif`);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** First non-comment line of an aphorisms file, or the fallback. */
async function firstLine(url: string, fallback: string): Promise<string> {
    try {
        const text = await (await fetch(`/${url}`)).text();
        return text.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('#')) ?? fallback;
    } catch {
        return fallback;
    }
}

export class TypePage {
    private screen: ScreenId = 'intro';
    private scope: UiFontScope = 'all';
    private styleFilter: UiFontStyle | 'any' = 'any';
    private layout: 'grid' | 'sheet' = 'grid';
    private sheetFont: UiFontId = 'marcellus';
    private titleText: string = IntroConfig.title;
    private exitLine: string = TransitionConfig.exit.fallbackAphorisms[0];
    private deathLine: string = TransitionConfig.death.fallbackAphorisms[0];
    private stars = new Set<string>(this.loadStars());
    /** The one font picked for the game (Use this font), or null. Stars are the shortlist. */
    private choice: string | null = this.loadChoice();
    private readonly bar = el('div', 'ts-bar');
    private readonly body = el('div', 'ts-body');

    constructor(private readonly root: HTMLElement) {}

    mount(): void {
        const style = el('style');
        style.textContent = uiFontFaces(UI_FONT_DIR);
        document.head.append(style);

        const head = el('header', 'ts-head');
        head.append(
            el('h1', undefined, 'Echoes · type specimen'),
            el('p', 'ts-lede',
                'Free faces for the intro, pause menu and UI, in two styles: Quadrata (Roman square capitals) and 80s ' +
                'film-corporation tech. Every one is ' + UI_FONT_LICENSE +
                ' (Google Fonts): free to ship in a sold game, no royalties, licence text travels with the font. ' +
                'Star a shortlist, press "Use this font" on your favourite, then Copy picks and paste it in the thread. ' +
                '"Open in game" shows the real screens, with a font picker at the top.'),
        );
        this.root.append(head, this.bar, this.body);
        this.renderBar();
        this.render();
        void Promise.all([
            firstLine(TransitionConfig.exit.aphorismsUrl, this.exitLine),
            firstLine(TransitionConfig.death.aphorismsUrl, this.deathLine),
        ]).then(([exit, death]) => { this.exitLine = exit; this.deathLine = death; this.render(); });
    }

    // ---- controls -----------------------------------------------------------------------------------------

    private renderBar(): void {
        this.bar.replaceChildren();
        const group = (label: string, items: HTMLElement[]) => {
            const g = el('div', 'ts-group');
            g.append(el('span', 'ts-label', label), ...items);
            return g;
        };
        const pill = (label: string, on: boolean, onClick: () => void) => {
            const b = el('button', `ts-btn${on ? ' is-on' : ''}`, label);
            b.type = 'button';
            b.addEventListener('click', () => { onClick(); this.renderBar(); this.render(); });
            return b;
        };

        this.bar.append(
            group('View', [
                pill('All fonts', this.layout === 'grid', () => { this.layout = 'grid'; }),
                pill('One font, every screen', this.layout === 'sheet', () => { this.layout = 'sheet'; }),
            ]),
        );
        if (this.layout === 'grid') {
            const styles: (UiFontStyle | 'any')[] = ['any', 'quadrata', 'corporate'];
            this.bar.append(group('Style', styles.map(st => pill(st === 'any' ? 'Both' : UI_FONT_STYLE_LABELS[st], this.styleFilter === st, () => { this.styleFilter = st; }))));
            this.bar.append(group('Screen', SCREENS.map(s => pill(s.label, this.screen === s.id, () => { this.screen = s.id; }))));
        } else {
            const select = el('select', 'ts-select');
            for (const c of [CURRENT, ...UI_FONT_CANDIDATES]) {
                const o = el('option', undefined, c.id === CURRENT_UI_FONT ? c.name : `${c.name} (${UI_FONT_STYLE_LABELS[c.style]})`);
                o.value = c.id;
                o.selected = c.id === this.sheetFont;
                select.append(o);
            }
            select.addEventListener('change', () => { this.sheetFont = select.value as UiFontId; this.render(); });
            this.bar.append(group('Font', [select]));
        }
        const title = el('input', 'ts-input');
        title.value = this.titleText;
        title.maxLength = 24;
        title.addEventListener('input', () => { this.titleText = title.value || IntroConfig.title; this.render(); });
        this.bar.append(
            group('Font on', [
                pill('All UI', this.scope === 'all', () => { this.scope = 'all'; }),
                pill('Titles only', this.scope === 'title', () => { this.scope = 'title'; }),
            ]),
            group('Title', [title]),
        );
        const chosen = [CURRENT, ...UI_FONT_CANDIDATES].find(c => c.id === this.choice);
        const pick = el('span', 'ts-pick', chosen ? `Your pick: ${chosen.name}` : 'No font picked yet');
        this.bar.append(pick);
        const copy = el('button', 'ts-btn ts-primary', `Copy picks (${this.stars.size}${chosen ? ' + pick' : ''})`);
        copy.type = 'button';
        copy.addEventListener('click', () => void this.copyPicks(copy));
        this.bar.append(copy);
    }

    // ---- content ------------------------------------------------------------------------------------------

    private render(): void {
        this.body.replaceChildren();
        if (this.layout === 'grid') {
            const grid = el('div', 'ts-grid');
            const shown = UI_FONT_CANDIDATES.filter(c => this.styleFilter === 'any' || c.style === this.styleFilter);
            for (const c of [CURRENT, ...shown]) grid.append(this.card(c, [this.screen]));
            this.body.append(grid);
        } else {
            const c = [CURRENT, ...UI_FONT_CANDIDATES].find(x => x.id === this.sheetFont) ?? CURRENT;
            this.body.append(this.card(c, SCREENS.map(s => s.id), true));
        }
    }

    private card(c: UiFontCandidate, screens: readonly ScreenId[], wide = false): HTMLElement {
        const card = el('article', `ts-card${wide ? ' ts-card--wide' : ''}${this.stars.has(c.id) ? ' is-starred' : ''}${this.choice === c.id ? ' is-chosen' : ''}`);
        const frames = el('div', 'ts-frames');
        for (const s of screens) frames.append(this.frame(c, s));

        const info = el('div', 'ts-info');
        const top = el('div', 'ts-info-top');
        const star = el('button', 'ts-star', this.stars.has(c.id) ? '★' : '☆');
        star.type = 'button';
        star.title = 'Star this font';
        star.addEventListener('click', () => {
            if (this.stars.has(c.id)) this.stars.delete(c.id); else this.stars.add(c.id);
            this.saveStars();
            this.renderBar();
            this.render();
        });
        const name = el('h2', 'ts-name', c.name);
        top.append(star, name);
        if (c.id !== CURRENT_UI_FONT) top.append(el('span', `ts-tag ts-tag--${c.style}`, UI_FONT_STYLE_LABELS[c.style]));
        const use = el('button', `ts-btn ts-use${this.choice === c.id ? ' is-on' : ''}`, this.choice === c.id ? '✓ Your pick' : 'Use this font');
        use.type = 'button';
        use.addEventListener('click', () => {
            this.choice = this.choice === c.id ? null : c.id;
            this.stars.add(c.id);
            this.saveStars();
            this.renderBar();
            this.render();
        });
        top.append(use);

        const alphabet = el('p', 'ts-alpha', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 — · ?!');
        alphabet.style.fontFamily = family(c);

        const meta = el('p', 'ts-meta');
        const licence = el('a', undefined, UI_FONT_LICENSE);
        licence.href = c.id === CURRENT_UI_FONT ? 'https://openfontlicense.org/' : `${UI_FONT_DIR}/${c.id}-OFL.txt`;
        licence.target = '_blank';
        const source = el('a', undefined, 'Google Fonts');
        source.href = c.source;
        source.target = '_blank';
        const game = el('a', 'ts-game', 'Open in game →');
        game.href = `/?debug&font=${c.id}&fontScope=${this.scope}`;
        game.target = '_blank';
        meta.append(`${c.designer} · `, licence, ' · ', source);
        if (c.reservedName) meta.append(` · Reserved Font Name "${c.reservedName}"`);
        meta.append(' · ', game);

        info.append(top, el('p', 'ts-note', c.note + (c.capsOnly ? ' Caps only: lowercase shows as small capitals.' : '')), alphabet, meta);
        card.append(frames, info);
        return card;
    }

    /** One mock screen in a 16:9 frame, sized in container units so it scales like the real one. */
    private frame(c: UiFontCandidate, screen: ScreenId): HTMLElement {
        const frame = el('div', `ts-frame ts-frame--${screen}`);
        const ui = family(c);
        frame.style.setProperty('--ui-font', this.scope === 'all' ? ui : TransitionConfig.fontFamily);
        frame.style.setProperty('--title-font', ui);
        frame.append(el('div', 'ts-cave'));

        const title = () => el('h3', 'ts-title', this.titleText);
        const corner = (cls: string, glyph: string) => el('span', `ts-icon ${cls}`, glyph);

        if (screen === 'intro' || screen === 'pause') {
            const scrim = el('div', 'ts-scrim');
            const panel = el('div', 'ts-panel');
            const actions = el('div', 'ts-actions');
            const play = el('span', 'ts-play', screen === 'intro' ? IntroConfig.playLabel : `${IntroConfig.resumeLabel} ${SAMPLE_DEPTH}`);
            actions.append(play);
            if (screen === 'intro') actions.append(el('span', 'ts-secondary', IntroConfig.practiceLabel));
            panel.append(title(), el('p', 'ts-tagline', IntroConfig.tagline), actions);
            scrim.append(panel, corner('ts-icon--modes', '≡'), corner('ts-icon--mute', '♪'));
            frame.append(scrim);
        } else if (screen === 'depth' || screen === 'lightOut') {
            const cover = el('div', 'ts-cover');
            if (screen === 'depth') {
                const t = el('div', 'ts-depth', `${TransitionConfig.depthLabel} ${SAMPLE_DEPTH}`);
                t.style.fontFamily = 'var(--title-font)';
                cover.append(t, el('div', 'ts-sub', this.exitLine));
            } else {
                cover.append(el('div', 'ts-quote', this.deathLine), el('div', 'ts-sub ts-sub--quiet', `${TransitionConfig.depthLabel} ${SAMPLE_DEPTH}`));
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

    // ---- picks --------------------------------------------------------------------------------------------

    private loadStars(): string[] {
        try {
            const raw: unknown = JSON.parse(localStorage.getItem(STAR_KEY) ?? '[]');
            return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
        } catch {
            return [];
        }
    }

    private loadChoice(): string | null {
        try { return localStorage.getItem(CHOICE_KEY); } catch { return null; }
    }

    private saveStars(): void {
        try {
            localStorage.setItem(STAR_KEY, JSON.stringify([...this.stars]));
            if (this.choice) localStorage.setItem(CHOICE_KEY, this.choice); else localStorage.removeItem(CHOICE_KEY);
        } catch { /* private mode: picks last the visit */ }
    }

    private async copyPicks(button: HTMLButtonElement): Promise<void> {
        const names = [CURRENT, ...UI_FONT_CANDIDATES].filter(c => this.stars.has(c.id)).map(c => c.name);
        const chosen = [CURRENT, ...UI_FONT_CANDIDATES].find(c => c.id === this.choice);
        const text = `Echoes type picks (#189): use ${chosen ? chosen.name : '(none picked)'} on ${this.scope === 'all' ? 'all UI' : 'titles only'}. ` +
            `Shortlist: ${names.length ? names.join(', ') : 'none starred'}`;
        try {
            await navigator.clipboard.writeText(text);
            button.textContent = 'Copied';
        } catch {
            window.prompt('Copy this:', text);
        }
        setTimeout(() => this.renderBar(), 1500);
    }
}
