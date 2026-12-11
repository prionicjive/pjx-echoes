// ParticleEffectPreviewer.ts: boots /particles.html, the particle effect editor (#192), filling the page.

import { mountParticleEditor } from './ParticleEditor';

export async function bootParticleEditor(): Promise<void> {
    await mountParticleEditor(document.body);
}
