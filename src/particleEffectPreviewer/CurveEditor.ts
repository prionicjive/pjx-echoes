// CurveEditor.ts: one property's curve over a particle's life, drawn as a graph you edit by hand (#192).
// Drag a key; double-click empty space to add one; right-click (or select + Delete) removes one. The selected key's
// t, value and ease (to the next key) are typed below the graph. Plain DOM + SVG, no PIXI.

import { Curve, Ease } from '../particles/Curve';
import type { CurveKeyData, EaseData } from '../particles/ParticleEffectData';
import { tidy } from './EditorModel';

const W = 280, H = 110, PAD = 8;
const SVGNS = 'http://www.w3.org/2000/svg';

/** An ease `<select>`: linear, the presets, or custom control points (shown as 4 number boxes). */
export function easeControl(value: EaseData | undefined, onChange: (e: EaseData | undefined) => void): HTMLElement {
    const wrap = el('span', 'pe-ease');
    const select = document.createElement('select');
    select.title = 'How the value moves from this key to the next';
    select.add(new Option('linear', ''));
    for (const name of Object.keys(Ease)) if (name !== 'linear') select.add(new Option(name, name));
    select.add(new Option('custom bezier', 'custom'));
    const custom = el('span', 'pe-ease-custom');
    const boxes = [0, 1, 2, 3].map(i => {
        const input = document.createElement('input');
        input.type = 'number';
        input.step = '0.05';
        input.title = ['x1 (0..1)', 'y1', 'x2 (0..1)', 'y2'][i];
        return input;
    });
    custom.append(...boxes);
    const sync = (e: EaseData | undefined) => {
        select.value = e === undefined ? '' : typeof e === 'string' ? e : 'custom';
        const pts = e === undefined ? Ease.linear : typeof e === 'string' ? Ease[e] : e;
        boxes.forEach((b, i) => { b.value = String(pts[i]); });
        custom.style.display = select.value === 'custom' ? '' : 'none';
    };
    sync(value);
    select.addEventListener('change', () => {
        if (select.value === 'custom') {
            const pts = boxes.map(b => Number(b.value)) as [number, number, number, number];
            custom.style.display = '';
            onChange(pts);
        } else {
            custom.style.display = 'none';
            onChange(select.value === '' ? undefined : select.value as keyof typeof Ease);
        }
    });
    for (const b of boxes) b.addEventListener('change', () => {
        const pts = boxes.map(x => Number(x.value)) as [number, number, number, number];
        pts[0] = Math.min(1, Math.max(0, pts[0]));
        pts[2] = Math.min(1, Math.max(0, pts[2]));
        onChange(pts);
    });
    wrap.append(select, custom);
    return wrap;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

/**
 * A number box. Applies as you type (`live`, the default) once the text is a number, and again on Enter / leaving
 * the box; a cleared box applies only then. `live: false` waits for Enter / leaving (boxes that rebuild themselves).
 */
export function numberInput(
    value: number | undefined,
    onChange: (v: number | undefined) => void,
    opts: { step?: number; placeholder?: string; title?: string; live?: boolean } = {},
): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'number';
    input.step = String(opts.step ?? 0.1);
    input.value = value === undefined ? '' : String(value);
    if (opts.placeholder) input.placeholder = opts.placeholder;
    if (opts.title) input.title = opts.title;
    let last = input.value;
    const fire = (final: boolean) => {
        const text = input.value.trim();
        if (text === '' && (!final || input.validity.badInput)) return; // mid-typing ("-", "1e") or not done yet
        if (text === last) return;
        const n = text === '' ? undefined : Number(text);
        if (n !== undefined && !Number.isFinite(n)) return;
        last = text;
        onChange(n);
    };
    if (opts.live !== false) input.addEventListener('input', () => fire(false));
    input.addEventListener('change', () => fire(true));
    return input;
}

export class CurveEditor {
    readonly root: HTMLDivElement;
    private readonly svg: SVGSVGElement;
    private readonly fields: HTMLDivElement;
    private keys: CurveKeyData[] = [];
    private selected = 0;
    private range = { lo: 0, hi: 1 };
    private dragging = -1;

    /** `onChange(keys, done)`: `done` false while dragging (live preview), true once an edit is finished. */
    constructor(private readonly onChange: (keys: CurveKeyData[], done: boolean) => void) {
        this.root = el('div', 'pe-curve');
        this.svg = document.createElementNS(SVGNS, 'svg');
        this.svg.setAttribute('width', String(W));
        this.svg.setAttribute('height', String(H));
        this.svg.classList.add('pe-graph');
        this.fields = el('div', 'pe-keyfields');
        this.root.append(this.svg, this.fields);

        this.svg.addEventListener('pointerdown', e => this.onDown(e));
        this.svg.addEventListener('pointermove', e => this.onMove(e));
        this.svg.addEventListener('pointerup', e => this.onUp(e));
        this.svg.addEventListener('dblclick', e => this.addAt(e));
        this.svg.addEventListener('contextmenu', e => {
            e.preventDefault();
            const i = this.keyAt(e);
            if (i >= 0) this.remove(i);
        });
        this.svg.tabIndex = 0;
        this.svg.addEventListener('keydown', e => {
            if ((e.key === 'Delete' || e.key === 'Backspace') && this.keys.length > 1) this.remove(this.selected);
        });
    }

    set(keys: readonly CurveKeyData[]): void {
        this.keys = keys.map(k => ({ ...k }));
        this.selected = Math.min(this.selected, this.keys.length - 1);
        if (this.dragging < 0) this.fitRange();
        this.draw();
        this.drawFields();
    }

    private fitRange(): void {
        const c = new Curve(this.keys);
        let lo = Math.min(0, c.min), hi = Math.max(c.max, lo + 1);
        const span = hi - lo;
        lo -= span * 0.08;
        hi += span * 0.08;
        this.range = { lo, hi };
    }

    private x(t: number): number { return PAD + t * (W - 2 * PAD); }
    private y(v: number): number { return H - PAD - ((v - this.range.lo) / (this.range.hi - this.range.lo)) * (H - 2 * PAD); }
    private tAt(px: number): number { return Math.min(1, Math.max(0, (px - PAD) / (W - 2 * PAD))); }
    private vAt(py: number): number { return this.range.lo + ((H - PAD - py) / (H - 2 * PAD)) * (this.range.hi - this.range.lo); }

    private draw(): void {
        const c = new Curve(this.keys);
        const parts: string[] = [`<rect width="${W}" height="${H}" class="pe-graph-bg"/>`];
        for (const t of [0.25, 0.5, 0.75]) parts.push(`<line x1="${this.x(t)}" x2="${this.x(t)}" y1="0" y2="${H}" class="pe-grid"/>`);
        if (this.range.lo < 0 && this.range.hi > 0) parts.push(`<line x1="0" x2="${W}" y1="${this.y(0)}" y2="${this.y(0)}" class="pe-zero"/>`);
        const pts: string[] = [];
        for (let i = 0; i <= 120; i++) pts.push(`${this.x(i / 120).toFixed(1)},${this.y(c.evaluate(i / 120)).toFixed(1)}`);
        parts.push(`<polyline points="${pts.join(' ')}" class="pe-line"/>`);
        this.keys.forEach((k, i) => {
            parts.push(`<circle cx="${this.x(k.t)}" cy="${this.y(k.v)}" r="5" class="pe-key${i === this.selected ? ' pe-key-sel' : ''}" data-i="${i}"/>`);
        });
        parts.push(`<text x="4" y="11" class="pe-axis">${fmt(this.range.hi)}</text><text x="4" y="${H - 3}" class="pe-axis">${fmt(this.range.lo)}</text>`);
        this.svg.innerHTML = parts.join('');
    }

    private drawFields(): void {
        this.fields.replaceChildren();
        const k = this.keys[this.selected];
        if (!k) return;
        const i = this.selected;
        const edit = (patch: Partial<CurveKeyData>) => {
            this.keys[i] = { ...this.keys[i], ...patch };
            if (patch.ease === undefined && 'ease' in patch) delete this.keys[i].ease;
            this.commit(true, true);
        };
        this.fields.append(
            el('span', 'pe-lbl', `key ${i + 1}/${this.keys.length}  t`),
            numberInput(k.t, v => edit({ t: Math.min(1, Math.max(0, v ?? 0)) }), { step: 0.05, live: false }),
            el('span', 'pe-lbl', 'v'),
            numberInput(k.v, v => edit({ v: v ?? 0 }), { step: 0.05, live: false }),
        );
        if (i < this.keys.length - 1) {
            this.fields.append(el('span', 'pe-lbl', 'ease'), easeControl(k.ease, e => edit({ ease: e })));
        }
    }

    private keyAt(e: MouseEvent): number {
        const target = e.target as Element;
        const i = target.getAttribute?.('data-i');
        return i === null || i === undefined ? -1 : Number(i);
    }

    private local(e: MouseEvent): { px: number; py: number } {
        const r = this.svg.getBoundingClientRect();
        return { px: e.clientX - r.left, py: e.clientY - r.top };
    }

    private onDown(e: PointerEvent): void {
        if (e.button !== 0) return;
        const i = this.keyAt(e);
        if (i < 0) return;
        this.selected = i;
        this.dragging = i;
        this.svg.setPointerCapture(e.pointerId);
        this.svg.focus();
        this.draw();
        this.drawFields();
    }

    private onMove(e: PointerEvent): void {
        if (this.dragging < 0) return;
        const { px, py } = this.local(e);
        const k = this.keys[this.dragging];
        const n = this.keys.length;
        // Ends stay at t 0 and 1 unless they were moved off them by typing; middle keys stay between their neighbours
        let t = this.tAt(px);
        if (this.dragging === 0 && k.t === 0) t = 0;
        else if (this.dragging === n - 1 && k.t === 1) t = 1;
        else {
            const lo = this.dragging > 0 ? this.keys[this.dragging - 1].t : 0;
            const hi = this.dragging < n - 1 ? this.keys[this.dragging + 1].t : 1;
            t = Math.min(hi, Math.max(lo, t));
        }
        let v = this.vAt(py);
        if (e.shiftKey) {
            const step = niceStep(this.range.hi - this.range.lo);
            v = Math.round(v / step) * step;
            t = Math.round(t * 20) / 20;
        }
        this.keys[this.dragging] = { ...k, t: tidy(t), v: tidy(v) };
        this.commit(false, false);
    }

    private onUp(e: PointerEvent): void {
        if (this.dragging < 0) return;
        this.svg.releasePointerCapture(e.pointerId);
        this.dragging = -1;
        this.commit(true, true);
    }

    private addAt(e: MouseEvent): void {
        if (this.keyAt(e) >= 0) return;
        const { px } = this.local(e);
        const t = tidy(this.tAt(px));
        const v = tidy(new Curve(this.keys).evaluate(t)); // on the curve, so adding a key changes nothing until it moves
        let i = this.keys.findIndex(k => k.t > t);
        if (i < 0) i = this.keys.length;
        const prev = this.keys[i - 1];
        this.keys.splice(i, 0, { t, v, ...(prev?.ease ? { ease: prev.ease } : {}) });
        this.selected = i;
        this.commit(true, true);
    }

    private remove(i: number): void {
        if (this.keys.length <= 1) return;
        this.keys.splice(i, 1);
        this.selected = Math.max(0, Math.min(i, this.keys.length - 1));
        this.commit(true, true);
    }

    private commit(done: boolean, refit: boolean): void {
        if (done) {
            const sel = this.keys[this.selected];
            this.keys.sort((a, b) => a.t - b.t);
            this.selected = Math.max(0, this.keys.indexOf(sel));
        }
        if (refit) this.fitRange();
        this.draw();
        if (done) this.drawFields();
        this.onChange(this.keys.map(k => ({ ...k })), done);
    }
}

function niceStep(span: number): number {
    const raw = span / 20;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) ?? raw;
}

function fmt(n: number): string {
    return Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2);
}
