import * as planck from 'planck';

export class PhysicsManager {
    private world: planck.World;
    private bodiesToDestroy: planck.Body[] = [];

    constructor(world: planck.World) {
        this.world = world;
    }

    destroyBody(body: planck.Body) {
        this.bodiesToDestroy.push(body);
    }

    update() {
        this.processPendingDestructions();
    }

    destroy() {
        // First, process all pending destructions
        this.processPendingDestructions();

        // Destroy ALL remaining bodies in the world
        let body = this.world.getBodyList();
        while (body) {
            const nextBody = body.getNext();
            this.world.destroyBody(body);
            body = nextBody;
        }
        this.bodiesToDestroy = [];
    }

    private processPendingDestructions() {
        // Process all pending destructions
        while (this.bodiesToDestroy.length > 0) {
            const body = this.bodiesToDestroy.pop()!;
            if (body && body.getWorld() === this.world) {
                this.world.destroyBody(body);
            }
        }
    }
}
