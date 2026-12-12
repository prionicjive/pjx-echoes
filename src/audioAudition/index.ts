// Sound audition entry (#211): /audio.html. A dev tool, like the particle and entity editors: separate Vite entry,
// never part of the game bundle or its offline cache.
import { AuditionPage } from './AuditionPage';
import './audition.css';

new AuditionPage(document.getElementById('audition')!).mount();
