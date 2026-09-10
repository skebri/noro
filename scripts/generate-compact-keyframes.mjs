import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {generateCSS} from '../src/components/noro/sections/HeroOrbit/timeline.ts';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/components/noro/sections/HeroOrbit/HeroOrbit.keyframes.scss');
const css = generateCSS(8);
writeFileSync(file, css);
const rules = [...css.matchAll(/@keyframes /g)].length;
process.stdout.write(`${file}\n${Buffer.byteLength(css)} bytes, ${rules} @keyframes, ${css.split('\n').length} lines\n`);
