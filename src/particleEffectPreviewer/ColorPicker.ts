// ColorPicker.ts: an inline colour picker (#192): a saturation / brightness square, a hue strip and a hex box. Lives in
// the page, so dragging in it never closes anything (the browser's own picker popup closed on the first drag).

const SVW = 168, SVH = 96, HUEH = 12;

function hexToRgb(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
    return '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d > 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    return [h, max === 0 ? 0 : d / max, max];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
    const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** `onChange(hex, done)`: `done` false while dragging, true when the pointer lifts or the hex box is committed. */
export class ColorPicker {
    readonly root = document.createElement('div');
    private readonly sv = document.createElement('div');
    private readonly svDot = document.createElement('div');
    private readonly hue = document.createElement('div');
    private readonly hueDot = document.createElement('div');
    private readonly swatch = document.createElement('div');
    private readonly hex = document.createElement('input');
    private h = 0; private s = 0; private v = 1;

    constructor(color: string, private readonly onChange: (hex: string, done: boolean) => void) {
        this.root.className = 'pe-cp';
        this.sv.className = 'pe-cp-sv';
        this.sv.style.width = `${SVW}px`;
        this.sv.style.height = `${SVH}px`;
        this.sv.title = 'Drag: left to right = more colour, bottom to top = brighter';
        this.svDot.className = 'pe-cp-dot';
        this.sv.append(this.svDot);
        this.hue.className = 'pe-cp-hue';
        this.hue.style.width = `${SVW}px`;
        this.hue.style.height = `${HUEH}px`;
        this.hue.title = 'Drag to pick the hue';
        this.hueDot.className = 'pe-cp-huedot';
        this.hue.append(this.hueDot);
        this.swatch.className = 'pe-cp-swatch';
        this.hex.type = 'text';
        this.hex.className = 'pe-hex';
        this.hex.title = 'The colour as #rrggbb (type one and press Enter)';
        const side = document.createElement('div');
        side.className = 'pe-cp-side';
        side.append(this.swatch, this.hex);
        const left = document.createElement('div');
        left.append(this.sv, this.hue);
        this.root.append(left, side);

        this.dragOn(this.sv, (fx, fy) => { this.s = fx; this.v = 1 - fy; });
        this.dragOn(this.hue, fx => { this.h = Math.min(359.9, fx * 360); });
        this.hex.addEventListener('change', () => {
            const t = this.hex.value.trim().replace(/^([0-9a-f]{6})$/i, '#$1').toLowerCase();
            if (!/^#[0-9a-f]{6}$/.test(t)) { this.hex.value = this.value; return; }
            this.set(t);
            this.onChange(t, true);
        });
        this.set(color);
    }

    get value(): string {
        return rgbToHex(...hsvToRgb(this.h, this.s, this.v));
    }

    set(color: string): void {
        const [h, s, v] = rgbToHsv(...hexToRgb(color));
        if (s > 0) this.h = h; // a grey keeps the hue it had
        this.s = s;
        this.v = v;
        this.draw(color);
    }

    private draw(hex = this.value): void {
        this.sv.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${this.h} 100% 50%))`;
        this.svDot.style.left = `${this.s * SVW}px`;
        this.svDot.style.top = `${(1 - this.v) * SVH}px`;
        this.hueDot.style.left = `${(this.h / 360) * SVW}px`;
        this.swatch.style.background = hex;
        if (document.activeElement !== this.hex) this.hex.value = hex;
    }

    private dragOn(area: HTMLElement, apply: (fx: number, fy: number) => void): void {
        let active = false;
        const at = (e: PointerEvent) => {
            const r = area.getBoundingClientRect();
            apply(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
            this.draw();
        };
        area.addEventListener('pointerdown', e => {
            active = true;
            area.setPointerCapture(e.pointerId);
            e.preventDefault();
            at(e);
            this.onChange(this.value, false);
        });
        area.addEventListener('pointermove', e => {
            if (!active) return;
            at(e);
            this.onChange(this.value, false);
        });
        const end = (e: PointerEvent) => {
            if (!active) return;
            active = false;
            area.releasePointerCapture(e.pointerId);
            this.onChange(this.value, true);
        };
        area.addEventListener('pointerup', end);
        area.addEventListener('pointercancel', end);
    }
}
