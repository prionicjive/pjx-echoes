// Entity editor entry (#191): /entities.html. A dev tool, like the particle previewer: separate Vite entry, never
// part of the game bundle or its offline cache.
import gsap from 'gsap';
import { PixiPlugin } from 'gsap/PixiPlugin';
import * as PIXI from 'pixi.js';
import { patchParticleFilterOffset } from '../core/PixiPatches';
import { EntityEditor } from './EntityEditor';
import './entityEditor.css';

patchParticleFilterOffset();
gsap.registerPlugin(PixiPlugin);
PixiPlugin.registerPIXI(PIXI);

void new EntityEditor(document.getElementById('editor')!).init();
