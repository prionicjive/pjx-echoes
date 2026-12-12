// Type specimen entry (#189): /type.html. A dev tool, like the particle and entity editors and the sound audition:
// separate Vite entry, never part of the game bundle or its offline cache.
import { TypePage } from './TypePage';
import './type.css';

new TypePage(document.getElementById('type')!).mount();
