import planck from 'planck';
import * as PIXI from 'pixi.js';
import { Config } from '../config/Config.ts';
import { BaseEntity, EntityUserData } from '../entities/BaseEntity.ts';
import { BodyType } from '../entities/types.ts';
import { Player } from '../entities/Player.ts';
import { Stalker } from '../entities/Stalker.ts';
import { Level } from '../level/Level.ts';
import type { DebugFlags } from './DebugFlags.ts';
import type { LevelServices } from '../level/LevelContext.ts';
import {
    CONTACT_GATES, buildContactTable, contactGateOpen, forEachTouching, routeContact,
    type ContactHandlerName, type ContactPhase,
} from './ContactRouting.ts';
import type { ParticleEffectType } from '../particles/types.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';

export interface CollisionDispatcherOptions {
    /** `?debug` flags (read-only): the Collisions button's edge-impact markers. */
    debug: DebugFlags;
    /** Debug edge-impact markers. */
    preEntitiesContainer: PIXI.Container;
    /** Pickup bursts. */
    postEntitiesContainer: PIXI.Container;
    /** Player touched an exit; World decides (via GameFlow) whether it counts, and returns true when it did. */
    onExitReached(): boolean;
    /** A Sentry was picked up for the first time. */
    onSentryCollected(): void;
    /** The player was stung (a Stalker's touch): the camera shake. */
    onPlayerStung(): void;
    /** A torch was picked up (the gamepad haptics, #143). */
    onTorchCollected(): void;
    /** The flow's phase queries (`GameFlow`): each handler counts only where its `CONTACT_GATES` gate is open. */
    flow: ContactPhase;
    /** A Sentry centred at (ox, oy) hit a wall at (x, y), meters (inside the physics step): Sentry Echoes. */
    onSentryHitWall(x: number, y: number, ox: number, oy: number): void;
}

/** Receives the two bodies' userData in the rule's declared order (see CONTACT_RULES). */
type ContactHandler = (first: EntityUserData, second: EntityUserData, contact: planck.Contact) => void;

/**
 * Routes Planck begin-contacts through the pure `routeContact()` table (`ContactRouting.CONTACT_RULES`)
 * to one handler per body-type pair, each behind its phase gate (`ContactRouting.CONTACT_GATES`).
 */
export class CollisionDispatcher implements LevelBound<Level, Player> {
    private player: Player | null = null;
    private level: Level | null = null;

    private readonly options: CollisionDispatcherOptions;
    private readonly table = buildContactTable();

    /** The attached level's managers (`Level.services`): contacts only fire while a level is attached. */
    private get services(): LevelServices {
        return this.level!.services;
    }

    /** One handler per rule target; a missing one fails tsc. */
    private readonly handlers: { readonly [K in ContactHandlerName]: ContactHandler } = {
        exitReached: (_player, exit) => {
            // World decides (via GameFlow) whether this contact counts; repeats are ignored there
            if (!this.options.onExitReached() || !exit.entity) return;
            // The arrival (#200): a ring swells out of the exit and sparks fly up from it, in the exit's own colours
            for (const burst of Config.GameFeel.ExitArrival.bursts) this.playPickupBurst(burst, exit.entity);
        },
        playerHitWall: (_player, _wall, contact) => {
            this.playBump(contact);
            this.playBumpSparks(contact);
            if (this.options.debug.showCollisionMarkers) {
                this.spawnEdgeImpactParticles(contact);
            }
        },
        sentryHitWall: (sentry, _wall, contact) => {
            const point = this.contactPoint(contact);
            const centre = sentry.body?.getPosition();
            if (point && centre) this.options.onSentryHitWall(point.x, point.y, centre.x, centre.y);
            if (this.options.debug.showCollisionMarkers) {
                this.spawnEdgeImpactParticles(contact);
            }
        },
        sentryPickup: (_player, sentry, contact) => {
            if (sentry.entity) {
                // Dedupe: a repeat contact before removal must not count the same sentry twice
                // The pickup sound plays in `SentryReward.onPickup` (its pitch climbs with the count)
                const firstPickup = this.level!.hasSentry(sentry.entity);
                this.player!.onPickup(sentry.type);
                this.level!.gentlyDestroyEntity(sentry.entity);
                if (firstPickup) this.options.onSentryCollected();
            }
            // Disable contact to prevent sentry from physically reacting with the player
            contact.setEnabled(false);
        },
        torchPickup: (_player, torch) => {
            if (torch.entity) {
                this.services.audio.playSfx('torch');
                this.options.onTorchCollected();
                this.player!.onPickup(torch.type);
                this.playPickupBurst('TorchBurst', torch.entity);
                this.level!.gentlyDestroyEntity(torch.entity);
            }
        },
        stalkerTouch: (_player, stalker) => this.stalkerTouched(stalker),
        switchPressed: (_player, switchData) => {
            if (switchData.entity && switchData.groupId !== undefined && switchData.groupId >= 0) {
                // The group leaves the level synchronously, so a duplicate contact plays nothing
                if (this.level!.onSwitchPressed(switchData.groupId)) this.services.audio.playSfx('switch');
            }
        },
    };

    constructor(options: CollisionDispatcherOptions) {
        this.options = options;
    }

    attach({ level, player }: LevelSession<Level, Player>): void {
        this.level = level;
        this.player = player;
    }

    detach(): void {
        this.player = null;
        this.level = null;
    }

    /** Planck begin-contact: looks the body-type pair up in the routing table and runs its handler. */
    handleContact(contact: planck.Contact): void {
        const aData = contact.getFixtureA().getBody().getUserData() as EntityUserData | null;
        const bData = contact.getFixtureB().getBody().getUserData() as EntityUserData | null;
        if (!aData || !bData) return;

        const route = routeContact(this.table, aData.type, bData.type);
        if (!route || route.handler === 'ignore') return;
        if (!contactGateOpen(CONTACT_GATES[route.handler], this.options.flow)) return;

        if (route.swapped) this.handlers[route.handler](bData, aData, contact);
        else this.handlers[route.handler](aData, bData, contact);
    }

    /**
     * After each physics step (never inside one): a Stalker still pressed against the player stings again once its
     * retreat is over. Begin-contact fires only when the bodies start touching, so a Stalker pinned against the player
     * in a dead end would otherwise never sting twice (BUG-9). `Stalker.sting()` refuses while it backs off.
     */
    recheckTouches(): void {
        const body = this.player?.body;
        if (!body || !contactGateOpen(CONTACT_GATES.stalkerTouch, this.options.flow)) return;
        forEachTouching<EntityUserData>(body.getContactList(), this.recheckTouch);
    }

    /** Bound once (no closure per step). */
    private readonly recheckTouch = (other: EntityUserData): void => {
        if (other.type === BodyType.Stalker) this.stalkerTouched(other);
    };

    /** A Stalker touches the player: a sting once per touch (it then backs off), the SFX, the light cost and the shake. */
    private stalkerTouched(stalker: EntityUserData): void {
        const entity = stalker.entity;
        if (!(entity instanceof Stalker) || !entity.sting()) return;
        this.services.audio.playSfx('sting');
        this.player!.onPickup(stalker.type);
        const from = entity.body?.getPosition();
        if (from) this.player!.knockBackFrom(from.x, from.y); // #255: applied on the player's next physics step
        this.options.onPlayerStung();
    }

    /** One-shot burst centered on the pickup's physics body (still alive here; destruction is deferred). */
    private playPickupBurst(type: ParticleEffectType, entity: BaseEntity): void {
        const pos = entity.body?.getPosition();
        if (!pos) return;
        this.services.particles.playBurst(
            this.options.postEntitiesContainer,
            type,
            { x: pos.x * Config.PixelsPerMeter, y: pos.y * Config.PixelsPerMeter }
        );
    }

    /**
     * Wall-bump SFX. Begin-contact fires before the solver runs, so the player's velocity is
     * still the pre-impact one; the speed *into* the wall is |v · contact normal|, which keeps
     * grazing/sliding contacts quiet. AudioManager applies the speed threshold and throttle.
     */
    private playBump(contact: planck.Contact): void {
        const body = this.player?.body;
        if (!body) return;
        const velocity = body.getLinearVelocity();
        const normal = contact.getWorldManifold(null)?.normal;
        const impactSpeed = normal
            ? Math.abs(velocity.x * normal.x + velocity.y * normal.y)
            : velocity.length();
        this.services.audio.playBump(impactSpeed);
    }

    /**
     * Wall-bump sparks (#154, JUICE-11): four motes skidding along the wall the way the player was sliding, or bouncing
     * off it on a head-on hit, at the contact point. Pre-solve velocity, like `playBump`; hits below
     * `MicroLife.sparkMinImpactSpeed` into the wall throw none.
     */
    private playBumpSparks(contact: planck.Contact): void {
        const body = this.player?.body;
        if (!body || contact.getManifold().pointCount <= 0) return;
        const wm = contact.getWorldManifold(null);
        const point = wm?.points[0];
        if (!wm || !point) return;
        const v = body.getLinearVelocity();
        const n = wm.normal;
        const into = v.x * n.x + v.y * n.y;
        if (Math.abs(into) < Config.GameFeel.MicroLife.sparkMinImpactSpeed) return;
        // Along the wall: the velocity less its part into the wall; a nearly head-on hit sparks back off the wall
        let dx = v.x - into * n.x;
        let dy = v.y - into * n.y;
        if (Math.hypot(dx, dy) < 0.3 * Math.abs(into)) {
            dx = -Math.sign(into) * n.x;
            dy = -Math.sign(into) * n.y;
        }
        const ppm = Config.PixelsPerMeter;
        // Screen angle, counter-clockwise from +x (y is down)
        const angle = Math.atan2(-dy, dx) * 180 / Math.PI;
        this.services.particles.playBurst(this.options.postEntitiesContainer, 'BumpSparks', { x: point.x * ppm, y: point.y * ppm }, undefined, angle);
    }

    /** First world point of the contact manifold (meters), or null when the shapes only overlap by AABB. */
    private contactPoint(contact: planck.Contact): { x: number; y: number } | null {
        if (contact.getManifold().pointCount <= 0) return null;
        const p = contact.getWorldManifold(null)?.points[0];
        return p ? { x: p.x, y: p.y } : null;
    }

    private spawnEdgeImpactParticles(contact: planck.Contact): void {
        const manifold = contact.getManifold();
        if (manifold.pointCount <= 0) return;

        const worldManifold = contact.getWorldManifold(null);
        if (!worldManifold) return;

        for (let i = 0; i < manifold.pointCount; i++) {
            const point = worldManifold.points[i];
            this.services.particles.playEffect(
                this.options.preEntitiesContainer,
                "EdgeImpact",
                {
                    x: point.x * Config.PixelsPerMeter,
                    y: point.y * Config.PixelsPerMeter
                },
                5
            );
        }
    }
}
