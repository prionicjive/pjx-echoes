// TintEditor.ts: a particle's colour over life as a gradient with keys (#192). Click a marker (or the bar near it) to
// pick it, then set its t, colour and ease below; double-click the bar to add a key there; + adds one halfway to the
// next key, − removes the picked one.
//
// The colour box is kept while you pick: rebuilding it on every change would close the browser's colour picker after
// the first change (why the start / end colours seemed not to work).

import { ColorCurve } from '../particles/Curve';
import type { ColorKeyData } from '../particles/ParticleEffectData';
import { easeControl, el, numberInput } from './CurveEditor';
import { tidy } from './EditorModel';

export class TintEditor {
    readonly root: HTMLDivElement;
    private readonly bar: HTMLDivElement;
    private readonly markers: HTMLDivElement;
    private readonly fields: HTMLDivElement;
    private keys: ColorKeyData[] = [];
    private selected = 0;

    constructor(private readonly onChange: (keys: ColorKeyData[]) => void) {
        this.root = el('div', 'pe-tint');
        this.bar = el('div', 'pe-tint-bar');
        this.bar.title = 'Colour over a particle\'s life, birth on the left, death on the right. Click near a key to pick it; double-click to add a key there.';
        this.markers = el('div', 'pe-tint-markers');
        this.fields = el('div', 'pe-keyfields');
        this.root.append(this.bar, this.markers, this.fields);
        this.bar.addEventListener('click', e => this.pickNear(this.tAt(e)));
        this.bar.addEventListener('dblclick', e => this.addAt(this.tAt(e)));
    }

    set(keys: readonly ColorKeyData[]): void {
        this.keys = keys.map(k => ({ ...k }));
        this.selected = Math.min(this.selected, this.keys.length - 1);
        this.drawBar();
        this.drawFields();
    }

    private tAt(e: MouseEvent): number {
        const r = this.bar.getBoundingClientRect();
        return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    }

    private drawBar(): void {
        const c = new ColorCurve(this.keys);
        const rgb: [number, number, number] = [0, 0, 0];
        const stops: string[] = [];
        for (let i = 0; i <= 40; i++) {
            c.evaluateInto(i / 40, rgb);
            const ch = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
            stops.push(`rgb(${ch(rgb[0])},${ch(rgb[1])},${ch(rgb[2])}) ${(i * 2.5).toFixed(1)}%`);
        }
        this.bar.style.background = `linear-gradient(90deg,${stops.join(',')})`;

        this.markers.replaceChildren(...this.keys.map((k, i) => {
            const m = el('button', 'pe-tint-marker' + (i === this.selected ? ' pe-key-sel' : ''));
            m.style.left = `${k.t * 100}%`;
            m.style.background = k.color;
            m.title = `Key ${i + 1}: ${k.color} at t ${k.t}. Click to edit it below.`;
            m.addEventListener('click', () => this.pick(i));
            return m;
        }));
    }

    private drawFields(): void {
        this.fields.replaceChildren();
        const k = this.keys[this.selected];
        if (!k) return;
        const i = this.selected;
        const color = document.createElement('input');
        color.type = 'color';
        color.value = k.color;
        color.title = 'This key\'s colour';
        const hex = document.createElement('input');
        hex.type = 'text';
        hex.className = 'pe-hex';
        hex.value = k.color;
        hex.title = 'The colour as #rrggbb';
        // While picking: update the gradient and the effect, but keep this box (and the open picker)
        color.addEventListener('input', () => {
            this.keys[i] = { ...this.keys[i], color: color.value };
            hex.value = color.value;
            this.drawBar();
            this.emit();
        });
        hex.addEventListener('change', () => {
            const v = hex.value.trim().replace(/^([0-9a-f]{6})$/i, '#$1').toLowerCase();
            if (!/^#[0-9a-f]{6}$/.test(v)) { hex.value = this.keys[i].color; return; }
            this.keys[i] = { ...this.keys[i], color: v };
            color.value = v;
            hex.value = v;
            this.drawBar();
            this.emit();
        });
        const add = el('button', 'pe-small', '+');
        add.title = 'Add a key halfway to the next one';
        add.addEventListener('click', () => this.add());
        const del = el('button', 'pe-small', '−');
        del.title = 'Remove this key';
        del.disabled = this.keys.length <= 1;
        del.addEventListener('click', () => this.remove());
        const tBox = numberInput(k.t, v => this.edit(i, { t: Math.min(1, Math.max(0, v ?? 0)) }),
            { step: 0.05, live: false, title: 'Where this key sits in the particle\'s life: 0 birth, 1 death' });
        this.fields.append(el('span', 'pe-lbl', `key ${i + 1}/${this.keys.length}  t`), tBox, color, hex, add, del);
        if (i < this.keys.length - 1) {
            this.fields.append(el('span', 'pe-lbl', 'ease'), easeControl(k.ease, e => this.edit(i, { ease: e })));
        }
    }

    private pick(i: number): void {
        this.selected = i;
        this.drawBar();
        this.drawFields();
    }

    private pickNear(t: number): void {
        let best = 0;
        this.keys.forEach((k, i) => { if (Math.abs(k.t - t) < Math.abs(this.keys[best].t - t)) best = i; });
        this.pick(best);
    }

    private edit(i: number, patch: Partial<ColorKeyData>): void {
        this.keys[i] = { ...this.keys[i], ...patch };
        if ('ease' in patch && patch.ease === undefined) delete this.keys[i].ease;
        this.commit();
    }

    private add(): void {
        const a = this.keys[this.selected], b = this.keys[this.selected + 1];
        this.addAt(b ? (a.t + b.t) / 2 : a.t < 1 ? (a.t + 1) / 2 : a.t / 2);
    }

    private addAt(tRaw: number): void {
        const t = tidy(tRaw);
        if (this.keys.some(k => k.t === t)) return this.pickNear(t);
        const rgb: [number, number, number] = [0, 0, 0];
        new ColorCurve(this.keys).evaluateInto(t, rgb);
        const hex = '#' + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
        this.keys.push({ t, color: hex });
        this.selected = this.keys.length - 1;
        this.commit();
    }

    private remove(): void {
        if (this.keys.length <= 1) return;
        this.keys.splice(this.selected, 1);
        this.selected = Math.max(0, this.selected - 1);
        this.commit();
    }

    /** A change that can reorder keys: sort, redraw everything, report. */
    private commit(): void {
        const sel = this.keys[this.selected];
        this.keys.sort((x, y) => x.t - y.t);
        this.selected = Math.max(0, this.keys.indexOf(sel));
        this.drawBar();
        this.drawFields();
        this.emit();
    }

    private emit(): void {
        this.onChange(this.keys.map(k => ({ ...k })));
    }
}
