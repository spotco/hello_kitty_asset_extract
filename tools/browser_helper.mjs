/**
 * Shared Playwright + Local Server Helper for Browser Smoke Tests & Screenshot Verification.
 * Spawns an isolated `server.py` on an ephemeral free port so tests never conflict with port 5173
 * and exercise the real `/api/characters`, `/api/props`, and `/api/catalog` endpoints.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');

export function findBrowserExecutable() {
  const envPath = process.env.COZY_BROWSER_PATH || process.env.CHROME_PATH;
  const candidates = [
    envPath,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    'No local Chromium-based browser executable found. Set COZY_BROWSER_PATH or install Chrome/Edge/Brave.',
  );
}

export async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 15173;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttpReady(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for local server at ${url}: ${lastErr?.message || 'unknown error'}`);
}

/**
 * Start an isolated instance of `server.py` on a free local port.
 */
export async function startLocalServer() {
  const port = await getFreePort();
  const pythonBin = process.env.PYTHON || 'python';
  const child = spawn(pythonBin, [path.join(REPO_ROOT, 'server.py')], {
    cwd: REPO_ROOT,
    env: { ...process.env, PORT: String(port), PYTHONUNBUFFERED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHttpReady(`${baseUrl}/api/props`, 15000);
  } catch (err) {
    child.kill();
    throw new Error(`${err.message}\nServer stderr:\n${stderrBuf}`);
  }

  return {
    port,
    baseUrl,
    async close() {
      if (child.killed) return;
      child.kill();
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1500);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

/**
 * Launch headless Chromium with WebGL enabled for Three.js rendering.
 */
export async function launchHeadlessBrowser() {
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--use-gl=angle',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--no-sandbox',
    ],
  });
  return { browser, executablePath };
}

/**
 * Wait until Cloudberry Cove / Cozy Island finishes loading and mounts `window.__GAME__`.
 */
export async function waitForGameReady(page, timeoutMs = 25000) {
  await page.waitForFunction(
    () => {
      const overlay = document.getElementById('loadingOverlay');
      const hidden = overlay && overlay.hidden === true;
      return Boolean(window.__GAME__ && hidden);
    },
    null,
    { timeout: timeoutMs },
  );
  // Let 2 animation frames settle
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

export function attachErrorCollectors(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err?.stack || err));
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    // Ignore intentionally canceled requests during navigation
    if (req.failure()?.errorText === 'net::ERR_ABORTED') return;
    failedRequests.push(`${req.method()} ${url} (${req.failure()?.errorText || 'failed'})`);
  });

  return {
    consoleErrors,
    pageErrors,
    failedRequests,
    assertClean(label = 'page') {
      if (consoleErrors.length || pageErrors.length || failedRequests.length) {
        const parts = [];
        if (consoleErrors.length) parts.push(`console.error (${consoleErrors.length}):\n  - ${consoleErrors.join('\n  - ')}`);
        if (pageErrors.length) parts.push(`pageerror (${pageErrors.length}):\n  - ${pageErrors.join('\n  - ')}`);
        if (failedRequests.length) parts.push(`failed requests (${failedRequests.length}):\n  - ${failedRequests.join('\n  - ')}`);
        throw new Error(`[${label}] Unexpected browser errors:\n${parts.join('\n')}`);
      }
    },
  };
}
