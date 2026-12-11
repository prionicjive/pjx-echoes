// TintEditor.ts: a particle's colour over life as a gradient with keys (#192). Click a marker to pick it, then set
// its t, colour and ease below; + adds a key halfway to the next one, − removes the picked key.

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
        this.markers = el('div', 'pe-tint-markers');
        this.fields = el('div', 'pe-keyfields');
        this.root.append(this.bar, this.markers, this.fields);
    }

    set(keys: readonly ColorKeyData[]): void {
        this.keys = keys.map(k => ({ ...k }));
        this.selected = Math.min(this.selected, this.keys.length - 1);
        this.draw();
    }

    private draw(): void {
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
            m.title = `key ${i + 1}: t ${k.t}, ${k.color}`;
            m.addEventListener('click', () => { this.selected = i; this.draw(); });
            return m;
        }));

        this.fields.replaceChildren();
        const k = this.keys[this.selected];
        if (!k) return;
        const i = this.selected;
        const edit = (patch: Partial<ColorKeyData>) => {
            this.keys[i] = { ...this.keys[i], ...patch };
            if ('ease' in patch && patch.ease === undefined) delete this.keys[i].ease;
            this.commit();
        };
        const color = document.createElement('input');
        color.type = 'color';
        color.value = k.color;
        color.addEventListener('input', () => edit({ color: color.value }));
        const add = el('button', 'pe-small', '+');
        add.title = 'Add a key halfway to the next one';
        add.addEventListener('click', () => this.add());
        const del = el('button', 'pe-small', '−');
        del.title = 'Remove this key';
        del.disabled = this.keys.length <= 1;
        del.addEventListener('click', () => this.remove());
        this.fields.append(
            el('span', 'pe-lbl', `key ${i + 1}/${this.keys.length}  t`),
            numberInput(k.t, v => edit({ t: Math.min(1, Math.max(0, v ?? 0)) }), { step: 0.05, live: false }),
            color, add, del,
        );
        if (i < this.keys.length - 1) this.fields.append(el('span', 'pe-lbl', 'ease'), easeControl(k.ease, e => edit({ ease: e })));
    }

    private add(): void {
        const i = this.selected;
        const a = this.keys[i], b = this.keys[i + 1];
        const t = b ? tidy((a.t + b.t) / 2) : a.t < 1 ? tidy((a.t + 1) / 2) : tidy(a.t / 2);
        const rgb: [number, number, number] = [0, 0, 0];
        new ColorCurve(this.keys).evaluateInto(t, rgb);
        const hex = '#' + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
        this.keys.push({ t, color: hex });
        this.keys.sort((x, y) => x.t - y.t);
        this.selected = this.keys.findIndex(k => k.t === t);
        this.commit();
    }

    private remove(): void {
        if (this.keys.length <= 1) return;
        this.keys.splice(this.selected, 1);
        this.selected = Math.max(0, this.selected - 1);
        this.commit();
    }

    private commit(): void {
        const sel = this.keys[this.selected];
        this.keys.sort((x, y) => x.t - y.t);
        this.selected = Math.max(0, this.keys.indexOf(sel));
        this.draw();
        this.onChange(this.keys.map(k => ({ ...k })));
    }
}
