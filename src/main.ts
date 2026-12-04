import './styles.css';
import { LIBRARY } from './model/footprints';
import { SYMBOLS } from './sch/symbols';
import { App } from './ui/app';

const app = new App(document.getElementById('app')!);
// Handy for scripting and debugging from the dev tools console.
Object.assign(window, { copperleaf: app, copperleafLibrary: LIBRARY, copperleafSymbols: SYMBOLS });
