import { BaseEntity } from "../entities/BaseEntity";
import type { Point } from "./types";

export class EntityUtils {
    static generateRandomId(prefix: string = "none") {
        return `${prefix}-${Date.now()}-${Math.random()}`;
    }   
    
    /** Moves the entity's light to `pos` (meters): its interpolated render pose, so light and sprite never drift apart. */
    static syncLightTo(entity: BaseEntity, pos: Point) {
        entity.light?.setPosition(pos);
    }

    /** Moves the entity's particle effect to its sprite: sprites are center-anchored, so `sprite.x/y` is the center. */
    static syncEffectToSprite(entity: BaseEntity) {
        if (entity.particleEffect && entity.sprite) {
            entity.particleEffect.setPosition(entity.sprite.x, entity.sprite.y);
        }
    }
}
