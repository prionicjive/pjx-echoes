import { bootParticleEditor } from './ParticleEffectPreviewer.ts';

void bootParticleEditor();

// Saving writes a file this page already shows: keep the open editor (and its unsaved edits) instead of reloading
if (import.meta.hot) import.meta.hot.accept(['./ParticleEffectPreviewer.ts'], () => {});
