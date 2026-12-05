// Run after `npm run build -- --manifest`. Count the transitive static entry
// graph, not just index.js; dynamic chunks may share vendor dependencies.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = resolve(process.argv[2] || 'dist');
const manifest = JSON.parse(readFileSync(resolve(dir, '.vite/manifest.json'), 'utf8'));
const initial = new Set();
const visited = new Set();
function visit(key) {
  if (visited.has(key)) return;
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Missing manifest dependency: ${key}`);
  visited.add(key);
  initial.add(chunk.file);
  for (const css of chunk.css ?? []) initial.add(css);
  for (const dependency of chunk.imports ?? []) visit(dependency);
}
const entries = Object.keys(manifest).filter(key => manifest[key].isEntry);
if (!entries.length) throw new Error('No entry points found in build manifest');
entries.forEach(visit);
const all = new Set();
for (const chunk of Object.values(manifest)) {
  all.add(chunk.file);
  for (const css of chunk.css ?? []) all.add(css);
}
const sizes = files => {
  let raw = 0, gzip = 0;
  for (const file of files) {
    const content = readFileSync(resolve(dir, file));
    raw += content.length;
    gzip += gzipSync(content).length;
  }
  return { files: files.length, raw_kB: +(raw / 1000).toFixed(2), gzip_kB: +(gzip / 1000).toFixed(2) };
};
const js = name => /\.(?:m?js)$/.test(name);
const css = name => /\.css$/.test(name);
const initialFiles = [...initial];
const deferredFiles = [...all].filter(file => !initial.has(file));
console.log(JSON.stringify({
  initial_js: sizes(initialFiles.filter(js)),
  initial_css: sizes(initialFiles.filter(css)),
  deferred_js: sizes(deferredFiles.filter(js)),
  deferred_css: sizes(deferredFiles.filter(css)),
  dynamic_entries: Object.entries(manifest).filter(([, chunk]) => chunk.isDynamicEntry).map(([source, chunk]) => ({ source, file: chunk.file, in_static_graph: initial.has(chunk.file) })),
}, null, 2));
