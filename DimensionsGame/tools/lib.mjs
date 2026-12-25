// Shared helpers for the capture / perf tools.
import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { build, ROOT, DIM_KEYS } from './build.mjs';

export { ROOT, DIM_KEYS };
export const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
export const CHROME_ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist',
  '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
  '--enable-webgpu-developer-features'];           // un-quantised timestamp queries

export async function launch({ w = 2560, h = 1440, args = [] } = {}) {
  return puppeteer.launch({
    executablePath: CHROME, headless: true, args: [...CHROME_ARGS, ...args],
    defaultViewport: { width: w, height: h, deviceScaleFactor: 1 }, protocolTimeout: 600000,
  });
}

// private dev bundle per tool invocation (concurrent engineers never race on ./index.html).
// lenient = { strict: <dim key> | null, loud }: other authors' broken dimensions are substituted (with a warning per
// problem on stderr) instead of failing the build; the `strict` dimension must be valid. See build() in build.mjs.
export async function buildTemp({ lenient = false } = {}) {
  const dir = join(ROOT, 'out', '.tmp', `${process.pid}-${Date.now().toString(36)}`);
  await mkdir(dir, { recursive: true });
  const out = join(dir, 'index.html');
  await build({ out, quiet: true, lenient });
  const cleanup = () => rm(dir, { recursive: true, force: true });
  return { file: out, url: 'file://' + out, cleanup };
}

// GPU lock via flock(1): captures take a SHARED lock, perf measurements an EXCLUSIVE one.
// The lock is held by a child `flock` process and released when we close its stdin (or when we die).
export async function gpuLock(mode = 'shared') {
  await mkdir(join(ROOT, 'out'), { recursive: true });
  const file = join(ROOT, 'out', '.gpu.lock');
  const child = spawn('flock', [mode === 'exclusive' ? '-x' : '-s', file, 'sh', '-c', 'echo L; exec cat >/dev/null'],
    { stdio: ['pipe', 'pipe', 'inherit'] });
  const t0 = Date.now();
  const note = setTimeout(() => process.stderr.write(`waiting for ${mode} GPU lock (${file})...\n`), 300);
  await new Promise((res, rej) => {
    child.stdout.once('data', res);
    child.once('error', rej);
    child.once('exit', (c) => rej(new Error('flock exited ' + c)));
  });
  clearTimeout(note);
  const waited = Date.now() - t0;
  if (waited > 300) process.stderr.write(`got ${mode} GPU lock after ${(waited / 1000).toFixed(1)} s\n`);
  return () => { child.stdin.end(); };
}

export function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const k = a.slice(2);
    const n = argv[i + 1];
    if (n === undefined || (n.startsWith('--') && !/^--?\d/.test(n))) o[k] = true;
    else { o[k] = n; i++; }
  }
  return o;
}

export function dimIndex(v) {
  if (v === undefined || v === true) return -1;
  if (/^\d+$/.test(String(v))) return +v;
  return DIM_KEYS.indexOf(String(v).toLowerCase());
}

// open the bundle in a page, wait for DG.ready, collect console/validation errors
export async function openPage(browser, url, { w, h, onLog } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') onLog && onLog(m.type(), m.text()); });
  page.on('pageerror', (e) => onLog && onLog('pageerror', e.message));
  await page.goto(url, { waitUntil: 'load' });
  const ok = await page.evaluate(() => DG.ready.then(() => true, (e) => 'init failed: ' + e.message));
  return { page, ok };
}
