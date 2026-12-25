// Builds ../index.html: one self-contained page (three.js + the files of this folder).
//   npm i three@0.187.0 esbuild     (anywhere above this folder, or set NODE_PATH_3D to that node_modules)
//   node build.mjs [output.html]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.NODE_PATH_3D ? join(resolve(process.env.NODE_PATH_3D), 'x.js') : import.meta.url);
const esbuild = require('esbuild');

const files = readdirSync(here).filter(f => /^\d\d-.*\.js$/.test(f)).sort();
const app = files.map(f => `// ---------------------------------------------------------------- ${f}\n` + readFileSync(join(here, f), 'utf8')).join('\n');

// only the parts of three.js that the sources mention
const names = [...new Set([...app.matchAll(/\bTHREE\.([A-Za-z0-9_]+)/g)].map(m => m[1]))].sort();
const lib = await esbuild.build({
  stdin: { contents: `export { ${names.join(', ')} } from ${JSON.stringify(require.resolve('three').replace(/three\.cjs$/, 'three.module.js'))};`, resolveDir: here },
  bundle: true, format: 'iife', globalName: 'THREE', minify: true, legalComments: 'none', write: false, target: 'es2022', logLevel: 'warning',
});
await esbuild.transform(app, { loader: 'js', logLevel: 'error' });      // all files share one scope: stops here if two of them use the same name
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const parts = {
  STYLE: readFileSync(join(here, 'style.css'), 'utf8'),
  THREE: '/* three.js r187, MIT licence, Copyright 2010-2026 three.js authors, https://threejs.org */\n' + safe(lib.outputFiles[0].text),
  APP: safe(app),
};
parts.STYLE = parts.STYLE.replace('%FONT%', () => readFileSync(join(here, 'cabin.woff2')).toString('base64'));   // Cabin, SIL Open Font License 1.1
const html = readFileSync(join(here, 'page.html'), 'utf8').replace(/\/\*%(\w+)%\*\//g, (_, k) => parts[k]);
const out = process.argv[2] ? resolve(process.argv[2]) : join(here, '..', 'index.html');
writeFileSync(out, html);
console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB, ${files.length} source files, ${names.length} three.js names`);
