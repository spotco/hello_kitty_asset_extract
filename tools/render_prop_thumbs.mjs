#!/usr/bin/env node
/**
 * Automated local WebGL thumbnail renderer for extracted HKIA props.
 * Renders crisp 256x256 PNG previews into gitignored `extracted/props/<slug>/thumb.png`
 * using playwright-core + locally installed Chrome/Edge/Brave + vendored Three.js.
 *
 * Usage:
 *   node tools/render_prop_thumbs.mjs              # render missing thumbnails incrementally
 *   node tools/render_prop_thumbs.mjs --force      # re-render all extracted props
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const PROPS_DIR = path.join(ROOT, 'extracted', 'props');
const PROPS_INDEX = path.join(PROPS_DIR, 'index.json');
const FORCE = process.argv.includes('--force');

export function findLocalChromium() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No local Chromium/Chrome/Edge/Brave binary found. Set CHROME_PATH.');
}

function startStaticServer() {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.glb': 'model/gltf-binary',
    '.png': 'image/png',
  };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath === '/__thumb_stage__') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><script type="importmap">{"imports":{"three":"/web_character_viewer/vendor/three.module.js"}}</script></head>
<body style="margin:0;overflow:hidden;background:#f7f2ea"><canvas id="c" width="256" height="256"></canvas>
<script type="module">
import * as THREE from '/web_character_viewer/vendor/three.module.js';
import { GLTFLoader } from '/web_character_viewer/vendor/GLTFLoader.js';
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(256, 256, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xfbf4ec);
scene.add(new THREE.HemisphereLight(0xffffff, 0xc7d9ba, 1.45));
const dir = new THREE.DirectionalLight(0xfff6e5, 1.35);
dir.position.set(4, 7, 5);
scene.add(dir);
const rim = new THREE.DirectionalLight(0xd9f0ff, 0.55);
rim.position.set(-4, 3, -5);
scene.add(rim);
const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 200);
const loader = new GLTFLoader();
let holder = new THREE.Group();
scene.add(holder);
window.__renderProp = async (glbUrl) => {
  scene.remove(holder);
  holder = new THREE.Group();
  scene.add(holder);
  const gltf = await new Promise((res, rej) => loader.load(glbUrl, res, undefined, rej));
  const root = gltf.scene;
  holder.add(root);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  root.position.sub(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.01);
  const dist = (maxDim * 0.65) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  camera.position.set(dist * 0.72, dist * 0.52, dist * 0.92);
  camera.near = Math.max(maxDim / 200, 0.001);
  camera.far = Math.max(maxDim * 40, 50);
  camera.updateProjectionMatrix();
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
  return true;
};
</script></body></html>`);
        return;
      }
      const filePath = path.join(ROOT, urlPath.replace(/^\/+/, ''));
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(filePath)] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function main() {
  if (!fs.existsSync(PROPS_INDEX)) {
    console.log('No extracted props index found at', PROPS_INDEX);
    return;
  }
  const index = JSON.parse(fs.readFileSync(PROPS_INDEX, 'utf8'));
  const todo = (index.props || []).filter((p) => {
    const glb = path.join(PROPS_DIR, p.slug, 'prop.glb');
    const thumb = path.join(PROPS_DIR, p.slug, 'thumb.png');
    return fs.existsSync(glb) && (FORCE || !fs.existsSync(thumb));
  });

  if (!todo.length) {
    console.log(`All ${(index.props || []).length} extracted prop thumbnails are up to date.`);
    return;
  }

  const exe = findLocalChromium();
  const { server, port } = await startStaticServer();
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  try {
    const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
    await page.goto(`http://127.0.0.1:${port}/__thumb_stage__`, { waitUntil: 'networkidle' });

    let rendered = 0;
    for (const p of todo) {
      const thumbPath = path.join(PROPS_DIR, p.slug, 'thumb.png');
      await page.evaluate((url) => window.__renderProp(url), p.glb);
      await page.screenshot({ path: thumbPath });
      p.thumb = `/extracted/props/${p.slug}/thumb.png`;
      rendered += 1;
    }
    fs.writeFileSync(PROPS_INDEX, JSON.stringify(index, null, 2) + '\n', 'utf8');
    console.log(`Rendered ${rendered} prop thumbnail(s) in ${PROPS_DIR}`);
  } finally {
    await browser.close();
    server.close();
  }

  // Refresh env_asset_catalog.json so thumb paths are synced
  try {
    execFileSync('python', ['scripts/asset_catalog.py', 'index'], { cwd: ROOT, stdio: 'inherit' });
  } catch {
    // Non-fatal if Python unavailable
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('render_prop_thumbs.mjs')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
