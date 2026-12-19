import gsap from 'gsap';
import * as PIXI from 'pixi.js';
import './coach.css';
import { Config } from '../config/Config';
import { TAG_SUBJECTS, type TagSubject, type TeachStyle } from '../config/OnboardingConfig';
import type { BaseEntity } from '../entities/BaseEntity';
import type { Level } from '../level/Level';
import type { Player } from '../entities/Player';
import { CoachRules, type CoachFrame, type Cue, type SeenStore } from './CoachRules';

/** What World hands the coach each frame (read, never kept past the frame). */
export interface CoachView {
    /** Normal play (`GameFlow.acceptsGameplayEvents`): the coach only speaks then. */
    playing: boolean;
    /** Bumped by World on every cave build (a restart included), so the coach knows a new cave began. */
    caveSerial: number;
    level: Level | null;
    player: Player | null;
    tutorialIndex: number | null;
    /** The light fades in this cave (a procedural one outside Wander Mode, or the last tutorial room). */
    fading: boolean;
    sentriesCollected: number;
    sentryTarget: number;
}

type Slot = { el: HTMLElement; tween: gsap.core.Timeline | null; busy: boolean; queue: Cue[] };

const isSubject = (type: string): type is TagSubject => (TAG_SUBJECTS as readonly string[]).includes(type);

/**
 * The onboarding cues on screen (#256), DOM over the canvas like the HUD (never takes input): a name tag that follows
 * the thing it names, a line under the player for a moment, and the guided style's room note at the top. One of each
 * at a time; the rest wait their turn. What to say and when is `CoachRules`; World calls `update` every frame.
 */
export class Coach {
    private readonly rules: CoachRules;
    private readonly tag: Slot;
    private readonly line: Slot;
    private readonly note: Slot;
    /** Holds the cues; hidden while the game is paused or between caves (the menu scrim is see-through). */
    private readonly root: HTMLDivElement;
    /** The entity the shown tag follows (null once it is gone: the tag stays on the spot it was, in the world). */
    private tagTarget: BaseEntity | null = null;
    /** Where the tag points, world px (the thing's centre, `sprite.x/y`), kept after the thing is picked up. */
    private readonly tagAt = new PIXI.Point();
    private tagPlaced = false;
    private readonly point = new PIXI.Point();
    private paused = true;
    private readonly near: BaseEntity[] = [];
    private readonly frame: CoachFrame = { lightRadius: 0, stings: 0, stalkerHits: 0, sentriesCollected: 0, sentryTarget: 0 };
    private readonly ray = { x: 0, y: 0 };
    private caveSerial = -1;
    private scanTimer = 0;
    private noteDelay = 0;

    /** @param world the camera-moved world container (`StageLayers.worldContainer`): world px to screen px. */
    constructor(style: TeachStyle, seen: SeenStore, private readonly world: PIXI.Container) {
        this.rules = new CoachRules(style, Config.Onboarding, seen);
        this.root = document.createElement('div');
        this.root.className = 'echoes-coach';
        this.root.style.display = 'none'; // not visibility: a visible child would still show
        document.body.appendChild(this.root);
        this.tag = this.slot('echoes-coach-tag');
        this.line = this.slot('echoes-coach-line');
        this.note = this.slot('echoes-coach-note');
    }

    get style(): TeachStyle {
        return this.rules.style;
    }

    update(dt: number, view: Readonly<CoachView>): void {
        if (this.rules.style === 'quiet') return;
        // The tips belong to the tutorial (owner, 2026-12-18): a procedural cave says nothing (the pulse prompt is separate)
        if (view.tutorialIndex === null) {
            if (this.caveSerial !== view.caveSerial) {
                this.caveSerial = view.caveSerial;
                this.clear();
            }
            this.setPaused(true);
            return;
        }
        if (view.caveSerial !== this.caveSerial) {
            // A new cave (or the same one rebuilt): what was on screen belonged to the old one
            this.caveSerial = view.caveSerial;
            this.clear();
            this.noteDelay = -1; // enterCave once play starts
        }
        if (!view.playing || !view.level || !view.player?.body) {
            this.setPaused(true);
            return;
        }
        this.setPaused(false);

        if (this.noteDelay < 0) {
            this.noteDelay = 0;
            for (const cue of this.rules.enterCave(view.tutorialIndex, view.fading)) this.push(cue);
        }

        const f = this.frame;
        f.lightRadius = view.player.lightHealth();
        f.stings = view.player.stingsTaken();
        f.stalkerHits = view.level.stalkerHitsLanded;
        f.sentriesCollected = view.sentriesCollected;
        f.sentryTarget = view.sentryTarget;
        for (const cue of this.rules.frame(f)) this.push(cue);

        this.scanTimer -= dt;
        if (this.scanTimer <= 0) {
            this.scanTimer = Config.Onboarding.scanInterval;
            this.scan(view.level, view.player);
        }
        this.placeTag();
    }

    destroy(): void {
        for (const s of [this.tag, this.line, this.note]) s.tween?.kill();
        this.root.remove();
    }

    /** Things in the player's light and in sight whose tag is still to come. */
    private scan(level: Level, player: Player): void {
        const C = Config.Onboarding;
        const p = player.body!.getPosition();
        const reach = player.lightHealth() * C.seenRadiusShare;
        if (reach <= 0) return;
        for (const entity of level.entitiesNear(p, reach, this.near)) {
            if (entity.destroyed || !isSubject(entity.type) || !this.rules.wantsTag(entity.type)) continue;
            const q = entity.body?.getPosition();
            if (!q) continue;
            const dx = q.x - p.x, dy = q.y - p.y;
            const d = Math.hypot(dx, dy);
            if (d > 0.01) {
                this.ray.x = dx / d;
                this.ray.y = dy / d;
                // A wall face nearer than the thing (less its own half-tile, for gates and switches set in the rock)
                const hit = level.raycastWalls(p, this.ray, d);
                if (hit && hit.t < d - 0.6) continue;
            }
            const cue = this.rules.sighted(entity.type);
            if (cue) {
                this.push(cue, entity);
                break; // one new tag per scan
            }
        }
        this.near.length = 0;
    }

    private push(cue: Cue, target: BaseEntity | null = null): void {
        const slot = cue.kind === 'tag' ? this.tag : cue.kind === 'line' ? this.line : this.note;
        if (slot.busy) {
            if (cue.kind !== 'tag') slot.queue.push(cue); // a late tag would point at nothing: it is simply dropped
            return;
        }
        this.show(slot, cue, target);
    }

    private show(slot: Slot, cue: Cue, target: BaseEntity | null): void {
        const C = Config.Onboarding;
        const guided = this.rules.style === 'guided';
        slot.el.replaceChildren();
        let hold: number;
        if (cue.kind === 'tag') {
            this.tagTarget = target;
            this.tagPlaced = false;
            slot.el.append(span('echoes-coach-tag__name', cue.name), span('echoes-coach-tag__line', cue.line));
            if (cue.more) slot.el.append(span('echoes-coach-tag__more', cue.more));
            hold = guided ? C.tagSeconds.guided : C.tagSeconds.brief;
            this.placeTag();
        } else if (cue.kind === 'line') {
            slot.el.textContent = cue.text;
            hold = guided ? C.lineSeconds.guided : C.lineSeconds.brief;
        } else {
            slot.el.append(span('echoes-coach-note__title', cue.title), span('echoes-coach-note__text', cue.text));
            hold = C.noteSeconds;
        }
        slot.busy = true;
        slot.el.style.visibility = 'visible';
        slot.tween?.kill();
        slot.tween = gsap.timeline({
            delay: cue.kind === 'note' ? C.noteDelay : 0,
            onComplete: () => {
                slot.busy = false;
                slot.el.style.visibility = 'hidden';
                if (slot === this.tag) this.tagTarget = null;
                const next = slot.queue.shift();
                if (next) this.show(slot, next, null);
            },
        })
            .fromTo(slot.el, { opacity: 0 }, { opacity: 1, duration: C.fadeIn, ease: 'power1.out' })
            .to(slot.el, { opacity: 0, duration: C.fadeOut, ease: 'power1.in' }, `+=${hold}`);
    }

    /** Pins the tag under its thing (in screen px; the camera moves the world, so every frame). */
    private placeTag(): void {
        if (!this.tag.busy) return;
        const target = this.tagTarget;
        if (target && !target.destroyed && !target.sprite.destroyed) {
            this.tagAt.set(target.sprite.x, target.sprite.y);
            this.tagPlaced = true;
        } else {
            this.tagTarget = null; // picked up: the tag stays on that spot and fades on time
        }
        if (!this.tagPlaced) return;
        const at = this.world.toGlobal(this.tagAt, this.point);
        const el = this.tag.el;
        el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y + Config.Onboarding.tagOffsetPx)}px) translateX(-50%)`;
    }

    /** Menu, card or transition: the cues hold still and hide (the intro and cards sit above them anyway). */
    private setPaused(paused: boolean): void {
        if (paused === this.paused) return;
        this.paused = paused;
        this.root.style.display = paused ? 'none' : '';
        for (const s of [this.tag, this.line, this.note]) {
            if (!s.tween) continue;
            if (paused) s.tween.pause();
            else if (s.tween.paused()) s.tween.resume();
        }
    }

    private clear(): void {
        for (const s of [this.tag, this.line, this.note]) {
            s.tween?.kill();
            s.tween = null;
            s.busy = false;
            s.queue.length = 0;
            s.el.style.opacity = '0';
            s.el.style.visibility = 'hidden';
        }
        this.tagTarget = null;
    }

    private slot(className: string): Slot {
        const el = document.createElement('div');
        el.className = className;
        el.style.fontFamily = Config.Hud.fontFamily;
        el.setAttribute('role', 'status');
        this.root.appendChild(el);
        return { el, tween: null, busy: false, queue: [] };
    }
}

function span(className: string, text: string): HTMLSpanElement {
    const s = document.createElement('span');
    s.className = className;
    s.textContent = text;
    return s;
}
