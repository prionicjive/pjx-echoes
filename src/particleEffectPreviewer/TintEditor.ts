// TintEditor.ts: a particle's colour over its life (#192), edited like a gradient tool. The bar runs from birth (left)
// to death (right); each colour stop is a handle under it. Click a stop to edit it below (colour picker, and the
// bezier blend to the next stop); drag a stop sideways to move it in time; double-click the bar to add a stop;
// Delete or the Remove button takes the picked one away.

import { ColorCurve } from '../particles/Curve';
import type { ColorKeyData } from '../particles/ParticleEffectData';
import { ColorPicker } from './ColorPicker';
import { el } from './CurveEditor';
import { easeControl } from './EaseEditor';
import { tidy } from './EditorModel';

export class TintEditor {
    readonly root: HTMLDivElement;
    private readonly bar: HTMLDivElement;
    private readonly stops: HTMLDivElement;
    private readonly title: HTMLDivElement;
    private readonly fields: HTMLDivElement;
    private keys: ColorKeyData[] = [];
    private selected = 0;
    private picker: ColorPicker | null = null;
    private drag: { i: number; moved: boolean } | null = null;

    /** `onChange(keys, done)`: `done` false mid-drag (preview only), true when an edit is finished. */
    constructor(private readonly onChange: (keys: ColorKeyData[], done: boolean) => void) {
        this.root = el('div', 'pe-tint');
        this.root.tabIndex = 0;
        this.bar = el('div', 'pe-tint-bar');
        this.bar.title = 'Colour over a particle\'s life: birth on the left, death on the right. Double-click to add a colour stop there.';
        this.stops = el('div', 'pe-tint-stops');
        this.title = el('div', 'pe-tint-title');
        this.fields = el('div', 'pe-tint-fields');
        this.root.append(this.bar, this.stops, this.title, this.fields);
        this.bar.addEventListener('dblclick', e => this.addAt(this.tAt(e.clientX)));
        this.root.addEventListener('keydown', e => {
            const t = e.target as HTMLElement;
            if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
            if (e.key === 'Delete' || e.key === 'Backspace') this.remove();
        });
        this.stops.addEventListener('pointermove', e => this.onDrag(e));
        this.stops.addEventListener('pointerup', e => this.endDrag(e));
        this.stops.addEventListener('pointercancel', e => this.endDrag(e));
    }

    set(keys: readonly ColorKeyData[]): void {
        this.keys = keys.map(k => ({ ...k }));
        this.selected = Math.min(this.selected, this.keys.length - 1);
        this.drawBar();
        this.drawFields();
    }

    private tAt(clientX: number): number {
        const r = this.bar.getBoundingClientRect();
        return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    }

    private drawBar(): void {
        const c = new ColorCurve(this.keys);
        const rgb: [number, number, number] = [0, 0, 0];
        const steps: string[] = [];
        for (let i = 0; i <= 48; i++) {
            c.evaluateInto(i / 48, rgb);
            const ch = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
            steps.push(`rgb(${ch(rgb[0])},${ch(rgb[1])},${ch(rgb[2])}) ${((i / 48) * 100).toFixed(1)}%`);
        }
        this.bar.style.background = `linear-gradient(90deg,${steps.join(',')})`;

        this.stops.replaceChildren(...this.keys.map((k, i) => {
            const s = el('div', 'pe-stop' + (i === this.selected ? ' pe-stop-sel' : ''));
            s.style.left = `${k.t * 100}%`;
            s.style.setProperty('--stop', k.color);
            s.title = `Stop ${i + 1}: ${k.color} at ${Math.round(k.t * 100)}% of life. Click to edit, drag to move.`;
            s.addEventListener('pointerdown', e => {
                e.preventDefault();
                this.drag = { i, moved: false };
                this.stops.setPointerCapture(e.pointerId);
                if (this.selected !== i) {
                    this.selected = i;
                    this.drawBar();
                    this.drawFields();
                }
                this.root.focus({ preventScroll: true });
            });
            return s;
        }));
        const k = this.keys[this.selected];
        if (k) {
            const n = this.keys.length;
            this.title.textContent = `Stop ${this.selected + 1} of ${n} · ${Math.round(k.t * 100)}% of life`
                + (this.selected === 0 && k.t === 0 ? ' (birth)' : this.selected === n - 1 && k.t === 1 ? ' (death)' : '');
        }
    }

    private onDrag(e: PointerEvent): void {
        if (!this.drag) return;
        const i = this.drag.i;
        const lo = i > 0 ? this.keys[i - 1].t : 0;
        const hi = i < this.keys.length - 1 ? this.keys[i + 1].t : 1;
        let t = Math.min(hi, Math.max(lo, this.tAt(e.clientX)));
        if (e.shiftKey) t = Math.round(t * 20) / 20;
        t = tidy(t);
        if (t === this.keys[i].t) return;
        this.drag.moved = true;
        this.keys[i] = { ...this.keys[i], t };
        this.drawBar();
        this.emit(false);
    }

    private endDrag(e: PointerEvent): void {
        if (!this.drag) return;
        const moved = this.drag.moved;
        this.drag = null;
        this.stops.releasePointerCapture(e.pointerId);
        if (moved) this.emit(true);
    }

    private drawFields(): void {
        this.fields.replaceChildren();
        this.picker = null;
        const k = this.keys[this.selected];
        if (!k) return;
        const i = this.selected;

        const colorCol = el('div', 'pe-tint-col');
        colorCol.append(el('div', 'pe-sub', 'Colour'));
        this.picker = new ColorPicker(k.color, (hex, done) => {
            this.keys[i] = { ...this.keys[i], color: hex };
            this.drawBar();
            this.emit(done);
        });
        colorCol.append(this.picker.root);
        const buttons = el('div', 'pe-tint-buttons');
        const add = el('button', undefined, 'Add stop');
        add.title = 'Add a colour stop halfway to the next one (or double-click the bar)';
        add.addEventListener('click', () => this.add());
        const del = el('button', undefined, 'Remove');
        del.title = 'Remove this stop (or press Delete)';
        del.disabled = this.keys.length <= 1;
        del.addEventListener('click', () => this.remove());
        buttons.append(add, del);
        colorCol.append(buttons);
        this.fields.append(colorCol);

        const blendCol = el('div', 'pe-tint-col');
        if (i < this.keys.length - 1) {
            blendCol.append(el('div', 'pe-sub', `Blend to stop ${i + 2}`));
            blendCol.append(easeControl(k.ease, (e, done) => {
                this.keys[i] = { ...this.keys[i], ease: e };
                if (e === undefined) delete this.keys[i].ease;
                this.drawBar();
                this.emit(done);
            }));
        } else {
            blendCol.append(el('div', 'pe-sub', 'Blend'), el('div', 'pe-hint', 'The last stop holds its colour to the end. Pick an earlier stop to shape the blend between two stops.'));
        }
        this.fields.append(blendCol);
    }

    private add(): void {
        const a = this.keys[this.selected], b = this.keys[this.selected + 1];
        this.addAt(b ? (a.t + b.t) / 2 : a.t < 1 ? (a.t + 1) / 2 : a.t / 2);
    }

    private addAt(tRaw: number): void {
        const t = tidy(tRaw);
        const existing = this.keys.findIndex(k => k.t === t);
        if (existing >= 0) {
            this.selected = existing;
            this.drawBar();
            this.drawFields();
            return;
        }
        const rgb: [number, number, number] = [0, 0, 0];
        new ColorCurve(this.keys).evaluateInto(t, rgb);
        const hex = '#' + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
        const key: ColorKeyData = { t, color: hex };
        this.keys.push(key);
        this.keys.sort((x, y) => x.t - y.t);
        this.selected = this.keys.indexOf(key);
        this.drawBar();
        this.drawFields();
        this.emit(true);
    }

    private remove(): void {
        if (this.keys.length <= 1) return;
        this.keys.splice(this.selected, 1);
        this.selected = Math.max(0, this.selected - 1);
        this.drawBar();
        this.drawFields();
        this.emit(true);
    }

    private emit(done: boolean): void {
        this.onChange(this.keys.map(k => ({ ...k })), done);
    }
}
