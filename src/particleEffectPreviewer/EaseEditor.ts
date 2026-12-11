// EaseEditor.ts: how a value blends from one key to the next (#192), shown as a CSS-style cubic bezier you can drag.
// Pick a preset from the menu or drag either handle; dragging makes it "custom". Used by the curve and tint editors.

import { Ease } from '../particles/Curve';
import type { EaseData } from '../particles/ParticleEffectData';
import { tidy } from './EditorModel';

const SVGNS = 'http://www.w3.org/2000/svg';
const S = 96, PAD = 14;
/** y range drawn: a little room for overshoot above 1 and below 0. */
const Y_LO = -0.35, Y_HI = 1.35;

type Pts = [number, number, number, number];

/** Linear drawn with its handles off the end points, so they can be grabbed (any diagonal point pair is linear). */
const LINEAR_HANDLES: Pts = [0.25, 0.25, 0.75, 0.75];

function pointsOf(e: EaseData | undefined): Pts {
    if (e === undefined || e === 'linear') return [...LINEAR_HANDLES];
    const p = typeof e === 'string' ? Ease[e] : e;
    return [p[0], p[1], p[2], p[3]];
}

/** The preset these points are, if any (so a handle dragged back onto a preset reads as its name). */
function presetOf(p: Pts): keyof typeof Ease | undefined {
    if (Math.abs(p[0] - p[1]) < 1e-6 && Math.abs(p[2] - p[3]) < 1e-6) return 'linear';
    for (const [name, q] of Object.entries(Ease)) if (q.every((v, i) => Math.abs(v - p[i]) < 1e-6)) return name as keyof typeof Ease;
    return undefined;
}

/**
 * `onChange(ease, done)`: `done` false while a handle is dragged (update the preview, keep this control), true when an
 * edit is finished. `undefined` means linear (the file leaves `ease` out).
 */
export function easeControl(value: EaseData | undefined, onChange: (e: EaseData | undefined, done: boolean) => void): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'pe-ease';
    let pts = pointsOf(value);

    const select = document.createElement('select');
    select.title = 'How the value blends from this key to the next. Drag the two handles for your own curve.';
    select.add(new Option('linear', 'linear'));
    for (const name of Object.keys(Ease)) if (name !== 'linear') select.add(new Option(name, name));
    select.add(new Option('custom', 'custom'));

    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('width', String(S + 2 * PAD));
    svg.setAttribute('height', String(S + 2 * PAD));
    svg.classList.add('pe-ease-graph');
    const x = (v: number) => PAD + v * S;
    const y = (v: number) => PAD + S - ((v - Y_LO) / (Y_HI - Y_LO)) * S;
    const vx = (px: number) => Math.min(1, Math.max(0, (px - PAD) / S));
    const vy = (py: number) => Y_LO + ((PAD + S - py) / S) * (Y_HI - Y_LO);

    const readout = document.createElement('div');
    readout.className = 'pe-hint';

    const asData = (): EaseData | undefined => {
        const preset = presetOf(pts);
        return preset === 'linear' ? undefined : preset ?? [...pts] as Pts;
    };
    const draw = () => {
        const [x1, y1, x2, y2] = pts;
        svg.innerHTML = `<rect x="${x(0)}" y="${y(1)}" width="${S}" height="${y(0) - y(1)}" class="pe-ease-box"/>`
            + `<line x1="${x(0)}" y1="${y(0)}" x2="${x(x1)}" y2="${y(y1)}" class="pe-ease-arm"/>`
            + `<line x1="${x(1)}" y1="${y(1)}" x2="${x(x2)}" y2="${y(y2)}" class="pe-ease-arm"/>`
            + `<path d="M${x(0)},${y(0)} C${x(x1)},${y(y1)} ${x(x2)},${y(y2)} ${x(1)},${y(1)}" class="pe-line"/>`
            + `<circle cx="${x(x1)}" cy="${y(y1)}" r="5" class="pe-ease-handle" data-h="0"><title>Handle 1: how the blend leaves this key</title></circle>`
            + `<circle cx="${x(x2)}" cy="${y(y2)}" r="5" class="pe-ease-handle" data-h="1"><title>Handle 2: how the blend arrives at the next key</title></circle>`;
        const preset = presetOf(pts);
        select.value = preset ?? 'custom';
        readout.textContent = `[${pts.map(v => +v.toFixed(2)).join(', ')}]`;
    };

    let drag = -1;
    svg.addEventListener('pointerdown', e => {
        const h = (e.target as Element).getAttribute?.('data-h');
        if (h === null || h === undefined) return;
        drag = Number(h);
        svg.setPointerCapture(e.pointerId);
        e.preventDefault();
    });
    svg.addEventListener('pointermove', e => {
        if (drag < 0) return;
        const r = svg.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        let hx = vx(px), hy = vy(py);
        if (e.shiftKey) { hx = Math.round(hx * 20) / 20; hy = Math.round(hy * 20) / 20; }
        pts[drag * 2] = tidy(hx);
        pts[drag * 2 + 1] = tidy(Math.min(Y_HI, Math.max(Y_LO, hy)));
        draw();
        onChange(asData(), false);
    });
    const end = (e: PointerEvent) => {
        if (drag < 0) return;
        drag = -1;
        svg.releasePointerCapture(e.pointerId);
        onChange(asData(), true);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);

    select.addEventListener('change', () => {
        if (select.value === 'custom') return; // drag a handle to make one
        pts = pointsOf(select.value === 'linear' ? undefined : select.value as keyof typeof Ease);
        draw();
        onChange(asData(), true);
    });

    draw();
    const side = document.createElement('div');
    side.className = 'pe-ease-side';
    side.append(select, readout);
    wrap.append(svg, side);
    return wrap;
}
