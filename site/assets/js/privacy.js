import { contactEmail } from './config.js';
import { el, showUpdated } from './common.js';
showUpdated();
document.getElementById('contact')?.append(...(contactEmail ? ['Contact: ', el('a', { href: `mailto:${contactEmail}` }, contactEmail)] : ['Het contactadres volgt nog.']));
