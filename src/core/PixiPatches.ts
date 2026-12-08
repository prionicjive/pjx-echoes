/**
 * Local fixes for PIXI bugs that a later PIXI release fixes upstream. Applied once, before the app starts
 * (`Game.init`). `PixiPatches.test.ts` fails once `pixi.js` reaches the fixed version, so the patch is removed
 * rather than kept on top of the real fix.
 *
 * @module PixiPatches
 */
import * as PIXI from 'pixi.js';

/** First `pixi.js` release whose `ParticleContainerPipe.execute()` applies the filter offset itself. */
export const PARTICLE_FILTER_OFFSET_FIXED_IN = '8.23.0';

let applied = false;

/**
 * PIXI 8.9 `ParticleContainerPipe.execute()` ignores the global uniform `offset` a filter pushes when its area
 * does not start at the screen origin (sprites, meshes and graphics apply it through `uWorldTransformMatrix`). So
 * a `ParticleContainer` under a filter with a non-zero `filterArea` origin is drawn shifted by that origin. In
 * Hardcore Mode `MaskingSystem.clipToLight()` sets the entity filter's area to the player light's box, so every
 * entity particle effect drifted with the player (#115). PIXI 8.23.0 subtracts the offset from its copy of the
 * container's transform before the projection. The patch cannot edit that copy, and `worldTransform` is a getter
 * that rebuilds its matrix on every read, so it lends the one draw a projection that subtracts the offset first
 * (projection after a translation by minus the offset: the same matrix), then puts the real projection back.
 */
export function patchParticleFilterOffset(): void {
    if (applied) return;
    applied = true;
    const proto = PIXI.ParticleContainerPipe.prototype;
    const original = proto.execute;
    const shifted = new PIXI.Matrix();
    proto.execute = function (this: PIXI.ParticleContainerPipe, container: PIXI.ParticleContainer): void {
        const data = this.renderer.globalUniforms.globalUniformData;
        const { offset, projectionMatrix } = data;
        if (offset.x === 0 && offset.y === 0) {
            original.call(this, container);
            return;
        }
        shifted.set(1, 0, 0, 1, -offset.x, -offset.y).prepend(projectionMatrix);
        data.projectionMatrix = shifted;
        try {
            original.call(this, container);
        } finally {
            data.projectionMatrix = projectionMatrix;
        }
    };
}
