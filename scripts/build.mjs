import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

await Promise.all(['dist', 'dist/models', 'dist/wasm'].map(path => mkdir(path, { recursive: true })));

const modelPath = 'node_modules/@vladmandic/face-api/model';
const wasmPath = 'node_modules/@tensorflow/tfjs-backend-wasm/dist';
const runtimeFiles = ['manifest.json', 'feed.css', 'engine.html', 'popup.html', 'popup.css', 'options.html', 'options.css', 'icon.png'];
const portraits = ['clavicular-preview.jpg', 'theo-preview.jpg'];
const models = ['tiny_face_detector_model', 'face_landmark_68_model', 'face_recognition_model'];

await Promise.all([
  build({
    entryPoints: ['worker', 'engine', 'feed', 'popup'].map(name => `src/${name}.js`),
    outdir: 'dist',
    bundle: true,
    format: 'iife',
    target: 'chrome116',
    minify: true,
    legalComments: 'linked',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
  ...[...runtimeFiles, ...portraits].map(file => copyFile(`src/${file}`, `dist/${file}`)),
  ...models.flatMap(name => [`${name}.bin`, `${name}-weights_manifest.json`])
    .map(file => copyFile(`${modelPath}/${file}`, `dist/models/${file}`)),
  ...['tfjs-backend-wasm.wasm', 'tfjs-backend-wasm-simd.wasm']
    .map(file => copyFile(`${wasmPath}/${file}`, `dist/wasm/${file}`)),
  copyFile('node_modules/@vladmandic/face-api/LICENSE', 'dist/FACE-API-LICENSE'),
]);

// Brave can load either the project folder or the self-contained dist folder.
const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
const fromProject = path => `dist/${path}`;
manifest.background.service_worker = fromProject(manifest.background.service_worker);
manifest.action.default_popup = fromProject(manifest.action.default_popup);
manifest.options_ui.page = fromProject(manifest.options_ui.page);
for (const size of Object.keys(manifest.icons)) {
  manifest.icons[size] = fromProject(manifest.icons[size]);
}
for (const script of manifest.content_scripts) {
  script.js = script.js.map(fromProject);
  script.css = script.css.map(fromProject);
}
await writeFile('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
