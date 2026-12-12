import { IntroConfig } from '../config/IntroConfig';
import { parseFamilyParam } from '../config/GoogleFontParam';
import { TransitionConfig } from '../config/TransitionConfig';
import { UI_FONT_CANDIDATES } from '../config/UiFontCandidates';
import {
    CATEGORY_LABELS, FONT_CATEGORIES, cssFamily, filterCatalog, googleSpecimenUrl, parseFontsourceCatalog,
    type CatalogFont, type FontCategory,
} from './FontCatalog';
import { addLocalFont, loadCatalogFont } from './FontLoader';
import {
    FALLBACK_DEATH_LINE, FALLBACK_EXIT_LINE, SCREENS, el, firstLine, mockFrame,
} from './MockScreens';

/**
 * Font browser (#189), the second tab of `/type.html`: search every Google Font (and other open-licensed families
 * from Fontsource's list) or add one by name or from a file, give it the Title role, the Text role or both, and see
 * the real copy at its real sizes on the intro, pause menu, Modes drawer, depth card, light-out card and HUD. Title =
 * ECHOES, DEPTH N and the Modes heading; Text = taglines, buttons, rows, quotes, hints. "Open in game" puts the same
 * pair on the real screens (`?debug&gtitle=&gfont=`).
 */

const CATALOG_URL = 'https://api.fontsource.org/v1/fonts';
const ROLES_KEY = 'echoes.typeSpecimen.roles';
const PAGE_SIZE = 60;
const CURRENT_FONT = TransitionConfig.fontFamily;

type Role = 'title' | 'text';
interface Roles { title: CatalogFont | null; text: CatalogFont | null }

/** Shortlist fonts as catalog entries (the fallback list when the catalog cannot load). */
function bundledFonts(): CatalogFont[] {
    return UI_FONT_CANDIDATES.map(c => ({
        id: c.id, family: c.name, category: 'other', license: 'OFL-1.1', source: 'bundled', subset: 'latin', weights: [400],
    }));
}

/** The Google Fonts family name that puts this font in the real game, or null when only this page has it. */
function gameName(font: CatalogFont | null): string | null {
    return font && (font.source === 'google' || font.source === 'bundled') ? parseFamilyParam(font.family) : null;
}

export class BrowsePage {
    private catalog: CatalogFont[] = [];
    private added: CatalogFont[] = [];
    private status = 'Loading the font catalog…';
    private query = '';
    private category: FontCategory | 'any' = 'any';
    private shown = PAGE_SIZE;
    private roles: Roles = this.loadRoles();
    private titleText: string = IntroConfig.title;
    private exitLine = FALLBACK_EXIT_LINE;
    private deathLine = FALLBACK_DEATH_LINE;
    private readonly controls = el('div', 'tb-controls');
    private readonly list = el('div', 'tb-list');
    private readonly stage = el('div', 'tb-stage');
    private observer: IntersectionObserver | null = null;
    private queryTimer = 0;

    constructor(readonly root: HTMLElement) {
        root.className = 'tb';
        const left = el('div', 'tb-left');
        left.append(this.controls, this.list);
        root.append(left, this.stage);
    }

    mount(): void {
        this.renderControls();
        this.renderList();
        this.renderStage();
        void Promise.all([
            firstLine(TransitionConfig.exit.aphorismsUrl, this.exitLine),
            firstLine(TransitionConfig.death.aphorismsUrl, this.deathLine),
        ]).then(([exit, death]) => { this.exitLine = exit; this.deathLine = death; this.renderStage(); });
        void this.loadCatalog();
    }

    // ---- catalog ------------------------------------------------------------------------------------------

    private async loadCatalog(): Promise<void> {
        try {
            const res = await fetch(CATALOG_URL);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            this.catalog = parseFontsourceCatalog(await res.json());
            if (this.catalog.length === 0) throw new Error('empty catalog');
            this.status = '';
        } catch (err) {
            console.warn('Font catalog did not load', err);
            this.catalog = bundledFonts();
            this.status = 'The full font list could not be loaded (offline, or api.fontsource.org is blocked), so only the 20 shortlist fonts are listed. ' +
                'You can still type any Google Font name, or add a font file.';
        }
        this.renderControls();
        this.renderList();
    }

    private all(): CatalogFont[] {
        return [...this.added, ...this.catalog];
    }

    // ---- left: search and the list ---------------------------------------------------------------------------

    private renderControls(): void {
        this.controls.replaceChildren();
        const search = el('input', 'ts-input tb-search');
        search.type = 'search';
        search.placeholder = 'Search fonts (name)';
        search.value = this.query;
        search.addEventListener('input', () => {
            window.clearTimeout(this.queryTimer);
            this.queryTimer = window.setTimeout(() => { this.query = search.value; this.shown = PAGE_SIZE; this.renderList(); }, 150);
        });

        const chips = el('div', 'ts-group');
        for (const cat of ['any', ...FONT_CATEGORIES] as const) {
            const b = el('button', `ts-btn${this.category === cat ? ' is-on' : ''}`, CATEGORY_LABELS[cat]);
            b.type = 'button';
            b.addEventListener('click', () => { this.category = cat; this.shown = PAGE_SIZE; this.renderControls(); this.renderList(); });
            chips.append(b);
        }

        const add = el('div', 'ts-group');
        const name = el('input', 'ts-input');
        name.placeholder = 'Any Google Font by name';
        const addBtn = el('button', 'ts-btn', 'Add');
        addBtn.type = 'button';
        const addName = () => {
            const family = parseFamilyParam(name.value);
            name.classList.toggle('is-bad', family === null);
            if (!family) return;
            this.addFont({ id: `added:${family}`, family, category: 'other', license: '', source: 'google', subset: 'latin', weights: [] });
            name.value = '';
        };
        addBtn.addEventListener('click', addName);
        name.addEventListener('keydown', e => { if (e.key === 'Enter') addName(); });
        add.append(name, addBtn);

        const file = el('label', 'ts-btn tb-file', 'Add a font file…');
        const input = el('input');
        input.type = 'file';
        input.accept = '.ttf,.otf,.woff,.woff2';
        input.hidden = true;
        input.addEventListener('change', () => {
            const picked = input.files?.[0];
            if (!picked) return;
            addLocalFont(picked).then(font => this.addFont(font), () => { this.status = `Could not read ${picked.name} as a font.`; this.renderControls(); });
        });
        file.append(input);

        const status = el('p', 'tb-status', this.status || `${this.all().length.toLocaleString()} fonts`);
        this.controls.append(search, chips, add, file, status);
    }

    private addFont(font: CatalogFont): void {
        this.added = [font, ...this.added.filter(f => f.id !== font.id)];
        this.query = '';
        this.category = 'any';
        this.status = `Added ${font.family}.`;
        this.renderControls();
        this.renderList();
    }

    private renderList(): void {
        this.observer?.disconnect();
        this.list.replaceChildren();
        const matches = filterCatalog(this.all(), this.query, this.category);
        if (matches.length === 0) this.list.append(el('p', 'tb-status', 'No fonts match. Try another word, or add it by name.'));

        // Load a font's file only when its row scrolls into view
        this.observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                this.observer?.unobserve(entry.target);
                const font = this.rowFonts.get(entry.target as HTMLElement);
                if (font) void loadCatalogFont(font).then(() => entry.target.classList.add('is-loaded'));
            }
        }, { root: this.list, rootMargin: '200px' });

        for (const font of matches.slice(0, this.shown)) {
            const row = this.row(font);
            this.list.append(row);
            this.rowFonts.set(row, font);
            this.observer.observe(row);
        }
        if (matches.length > this.shown) {
            const more = el('button', 'ts-btn tb-more', `Show more (${(matches.length - this.shown).toLocaleString()} left)`);
            more.type = 'button';
            more.addEventListener('click', () => { this.shown += PAGE_SIZE; this.renderList(); });
            this.list.append(more);
        }
    }

    private readonly rowFonts = new WeakMap<HTMLElement, CatalogFont>();

    private row(font: CatalogFont): HTMLElement {
        const row = el('article', 'tb-row');
        const isTitle = this.roles.title?.id === font.id;
        const isText = this.roles.text?.id === font.id;
        row.classList.toggle('is-title', isTitle);
        row.classList.toggle('is-text', isText);

        const sample = el('div', 'tb-sample');
        sample.style.fontFamily = cssFamily(font.family);
        sample.append(el('div', 'tb-sample-title', this.titleText), el('div', 'tb-sample-sub', 'Play · Practice · Navigate the unknown and unseen.'));

        const meta = el('div', 'tb-meta');
        meta.append(el('strong', undefined, font.family), ` · ${CATEGORY_LABELS[font.category]} · ${this.licenseLabel(font)}`);
        if (font.source === 'google') {
            const link = el('a', undefined, ' · specimen ↗');
            link.href = googleSpecimenUrl(font.family);
            link.target = '_blank';
            link.rel = 'noopener';
            meta.append(link);
        }

        const actions = el('div', 'tb-actions');
        const give = (label: string, roles: readonly Role[], on: boolean) => {
            const b = el('button', `ts-btn${on ? ' is-on' : ''}`, label);
            b.type = 'button';
            b.addEventListener('click', () => {
                for (const role of roles) this.roles[role] = on ? null : font;
                this.saveRoles();
                this.renderList();
                this.renderStage();
            });
            return b;
        };
        actions.append(give('Title', ['title'], isTitle), give('Text', ['text'], isText), give('Both', ['title', 'text'], isTitle && isText));
        row.append(sample, meta, actions);
        return row;
    }

    private licenseLabel(font: CatalogFont): string {
        if (font.source === 'local') return 'your file (check its licence)';
        return font.license || 'licence: see the specimen page';
    }

    // ---- right: the stage ---------------------------------------------------------------------------------------

    private renderStage(): void {
        this.stage.replaceChildren();
        const { title, text } = this.roles;

        const bar = el('div', 'tb-roles');
        const role = (label: string, font: CatalogFont | null) => {
            const box = el('div', 'tb-role');
            box.append(el('span', 'ts-label', label), el('strong', undefined, font ? font.family : 'Jersey 10 (the game today)'));
            if (font) {
                const clear = el('button', 'ts-btn', '✕');
                clear.type = 'button';
                clear.title = 'Back to the current game font';
                clear.addEventListener('click', () => {
                    this.roles[label === 'Title' ? 'title' : 'text'] = null;
                    this.saveRoles();
                    this.renderList();
                    this.renderStage();
                });
                box.append(clear);
            }
            return box;
        };
        const titleInput = el('input', 'ts-input');
        titleInput.value = this.titleText;
        titleInput.maxLength = 24;
        titleInput.title = 'Title text';
        titleInput.addEventListener('input', () => { this.titleText = titleInput.value || IntroConfig.title; this.renderFrames(); });
        bar.append(role('Title', title), role('Text', text), titleInput);

        const game = this.gameLink();
        const actions = el('div', 'tb-stage-actions');
        const open = el('a', 'ts-btn ts-primary', 'Open in game →');
        open.href = game.href;
        open.target = '_blank';
        open.rel = 'noopener';
        const copy = el('button', 'ts-btn', 'Copy picks');
        copy.type = 'button';
        copy.addEventListener('click', () => void this.copyPicks(copy));
        actions.append(copy, open);
        bar.append(actions);

        const notes = el('p', 'tb-status', game.note);
        const licences = el('p', 'tb-status', this.licenceNote());
        this.stage.append(bar, notes, licences, this.frames);
        this.renderFrames();
    }

    private readonly frames = el('div', 'tb-frames');

    private renderFrames(): void {
        this.frames.replaceChildren();
        const { title, text } = this.roles;
        for (const font of [title, text]) if (font) void loadCatalogFont(font).then(() => this.redrawFonts());
        for (const s of SCREENS) {
            this.frames.append(mockFrame(s.id, {
                titleFont: title ? cssFamily(title.family) : CURRENT_FONT,
                uiFont: text ? cssFamily(text.family) : CURRENT_FONT,
                titleText: this.titleText, exitLine: this.exitLine, deathLine: this.deathLine,
            }));
        }
    }

    /** Fonts arrive after the first draw: the browser repaints text on its own once a face loads, no rebuild needed. */
    private redrawFonts(): void {
        this.frames.classList.add('is-ready');
    }

    private gameLink(): { href: string; note: string } {
        const params = new URLSearchParams({ debug: '' });
        const t = gameName(this.roles.title);
        const x = gameName(this.roles.text);
        if (t) params.set('gtitle', t);
        if (x) params.set('gfont', x);
        const missing = [this.roles.title && !t ? 'Title' : '', this.roles.text && !x ? 'Text' : ''].filter(Boolean);
        const note = missing.length
            ? `${missing.join(' and ')} uses a font that only this page has (a file or a non-Google family), so the game link leaves it out.`
            : 'The game link loads the same fonts from Google on the real screens; a font picker at the top lets you keep trying more there.';
        return { href: `/?${params.toString().replace('debug=', 'debug')}`, note };
    }

    private licenceNote(): string {
        const parts = (['title', 'text'] as const).map(r => {
            const font = this.roles[r];
            return font ? `${r === 'title' ? 'Title' : 'Text'}: ${font.family} (${this.licenseLabel(font)})` : null;
        }).filter(Boolean);
        return parts.length ? `${parts.join(' · ')}. Open-licence fonts are free to ship in a sold game; keep each licence text with the font.` : '';
    }

    private async copyPicks(button: HTMLButtonElement): Promise<void> {
        const { title, text } = this.roles;
        const name = (f: CatalogFont | null) => (f ? `${f.family} (${f.source === 'local' ? 'own file' : f.license || 'Google Fonts'})` : 'Jersey 10 (current)');
        const line = `Echoes font picks (#189): title ${name(title)}, text ${name(text)}`;
        try {
            await navigator.clipboard.writeText(line);
            button.textContent = 'Copied';
        } catch {
            window.prompt('Copy this:', line);
        }
        setTimeout(() => { button.textContent = 'Copy picks'; }, 1500);
    }

    // ---- saved roles --------------------------------------------------------------------------------------------

    private loadRoles(): Roles {
        try {
            const raw = JSON.parse(localStorage.getItem(ROLES_KEY) ?? '{}') as Partial<Record<Role, CatalogFont | null>>;
            const ok = (f: unknown): f is CatalogFont =>
                typeof f === 'object' && f !== null && typeof (f as CatalogFont).family === 'string' && typeof (f as CatalogFont).id === 'string'
                && (f as CatalogFont).source !== 'local';
            return { title: ok(raw.title) ? raw.title : null, text: ok(raw.text) ? raw.text : null };
        } catch {
            return { title: null, text: null };
        }
    }

    private saveRoles(): void {
        // A file you added is not saved: it is gone when the page reloads
        const keep = (f: CatalogFont | null) => (f && f.source !== 'local' ? f : null);
        try { localStorage.setItem(ROLES_KEY, JSON.stringify({ title: keep(this.roles.title), text: keep(this.roles.text) })); } catch { /* private mode */ }
    }
}
