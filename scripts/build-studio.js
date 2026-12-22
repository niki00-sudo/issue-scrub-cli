import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const load = path => readFile(new URL(path,root),'utf8');
const [template,engine,zip,app] = await Promise.all([load('studio/template.html'),load('src/scrub.js'),load('src/zip.js'),load('studio/app.js')]);
// Browser bundle uses the same engine as the Node CLI. No network resources.
const browserEngine = engine.replace(/^export\s+function\s+/gm,'function ');
const browserZip = zip.replace(/^export\s+function\s+/gm,'function ');
for (const part of [browserEngine,browserZip,app]) if (/<\/script/i.test(part)) throw new Error('Unsafe script closing tag in source');
const html = template.replace('/*__ENGINE__*/',()=>browserEngine).replace('/*__ZIP__*/',()=>browserZip).replace('/*__APP__*/',()=>app);
await writeFile(new URL('studio/index.html',root),html,'utf8');
console.log('Built standalone studio/index.html');
