#!/usr/bin/env node
// Downloads the emulator runtimes into site/:
//   site/boxedwine/    Boxedwine: own build + file systems of the release (Windows programs)
//   site/jsdos/        js-dos player + DOSBox backend (DOS programs)
//   site/emulatorjs/   EmulatorJS + libretro cores (consoles, home computers)
//   site/v86/          v86 x86 PC emulator + SeaBIOS (complete operating systems)
// Each folder also gets the GPL license text and the matching source archives.
// Additionally fetches the coi-serviceworker helper (MIT).
//
// Usage: node scripts/fetch-runtimes.mjs [--force] [--require-build] [--prune]
//   --force          download everything again, also what is already there
//   --require-build  stop with an error when the own Boxedwine build (netplay) cannot be
//                    downloaded, instead of falling back to the release (used by the Pages workflow)
//   --prune          delete files in vendor/ that this run did not use, e.g. old versions
//                    (used by the Pages workflow, so that its cache does not keep growing)
//
// Downloads are cached in vendor/. A cached file is named after its URL (a short hash of the URL
// comes first), so a changed URL is downloaded again even if the file name stays the same.
// Pinned downloads (fixed versions) are checked against their SHA-256 below. The EmulatorJS
// packages follow npm's "latest" tag and cannot be pinned; they are only checked against the
// integrity value the npm registry gives for them.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile, stat } from 'node:fs/promises';
import { constants as zlibConstants, gunzipSync, zstdCompressSync } from 'node:zlib';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip, listZip, readZipEntry, readZipEntryRaw } from '../site/js/zip.js';
import { CORES, SYSTEMS } from '../site/js/systems.js';
import {
  BOXEDWINE_COMMIT, BOXEDWINE_VERSION, BUILD_ASSET, BUILD_NAME, BUILD_SHA256, SOURCE_URL as BUILD_SOURCE_URL, changesText,
} from './build-boxedwine.mjs';

// --- Boxedwine -------------------------------------------------------------
// The emulator (st/, mt/) is our build of Boxedwine's master branch (scripts/build-boxedwine.mjs),
// which has the browser networking netplay needs. The Wine file systems, the readme and the
// fallback emulator come from the last release.
const BOXEDWINE_TAG = '26R1.0';
const BOXEDWINE_ASSET = 'Boxedwine26R1Web.zip';
const BOXEDWINE_SHA256 = 'ebc634e921f7c65980a7094f3efad84873cede8011eb7dd204446ff1de982945';
const BOXEDWINE_RELEASE = `https://github.com/danoon2/Boxedwine/releases/download/${BOXEDWINE_TAG}/${BOXEDWINE_ASSET}`;
const BOXEDWINE_FILES = {
  'SingleThreaded/boxedwine.js': 'st/boxedwine.js',
  'SingleThreaded/boxedwine.wasm': 'st/boxedwine.wasm',
  'MultiThreaded/boxedwine.js': 'mt/boxedwine.js',
  'MultiThreaded/boxedwine.wasm': 'mt/boxedwine.wasm',
  'SingleThreaded/boxedwine.zip': 'wine6/boxedwine.zip',
  'readme.txt': 'README-boxedwine.txt',
};
// The Wine 11 file system for the web that belongs to the built commit (Boxedwine publishes the
// file systems separately on boxedwine.org; tools/buildWine/webgl_filesystems.json, profile web-v48).
const WINE11_FS = {
  url: 'https://boxedwine.org/v2/48/TinyCore15Wine11.0-web.zip',
  version: 48,
  sha256: 'be55b078d6937d4ad5d0fb45d152307121b193a6e51c43d7cab3ae26e001d64e',
};
// The Wine 6 file system in the web release is stripped down and lacks most
// 16-bit Windows modules (e.g. WinG, toolhelp, lzexpand, ole2). They are taken
// from the full Boxedwine Wine 6.0 file system (identical build) and shipped as
// an overlay zip that Boxedwine mounts on top of the root file system.
const WINE6_FULL_FS = {
  url: 'https://boxedwine.org/v2/2/TinyCore15Wine6.0.zip',
  sha256: 'ef1aa2e7d350751e2b324a9aa27beb3c22c82a6207b1a02fa18dbb7ba5551efe',
};
const WIN16_MODULE = /^opt\/wine\/lib\/wine\/[^/]+16\.so$/;
// Further Wine modules missing in the web file system that demos need
// (OpenTTD imports winhttp.dll).
const EXTRA_MODULES = ['winhttp.dll.so', 'jsproxy.dll.so'].map((m) => `opt/wine/lib/wine/${m}`);

// --- js-dos ----------------------------------------------------------------
// js-dos 8.5.4 bundles emulators 8.5.3, which builds DOSBox from js-dos/dosbox.
const JSDOS_VERSION = '8.5.4';
const EMULATORS_VERSION = '8.5.3';
const DOSBOX_COMMIT = '528578d5a6f76afd4d5ef4e722b5670826f1183a';
const JSDOS_TARBALL = `https://registry.npmjs.org/js-dos/-/js-dos-${JSDOS_VERSION}.tgz`;
const JSDOS_SHA256 = 'df90c94ec6a2598f418b8065f3cb644e51561d09925f33c8994adacc5f12dd83';
const JSDOS_FILES = {
  'package/dist/js-dos.js': 'js-dos.js',
  'package/dist/js-dos.css': 'js-dos.css',
  'package/dist/emulators/emulators.js': 'emulators/emulators.js',
  'package/dist/emulators/wdosbox.js': 'emulators/wdosbox.js',
  'package/dist/emulators/wdosbox.wasm': 'emulators/wdosbox.wasm',
  'package/dist/emulators/wlibzip.js': 'emulators/wlibzip.js',
  'package/dist/emulators/wlibzip.wasm': 'emulators/wlibzip.wasm',
};

// --- EmulatorJS ------------------------------------------------------------
// Always the newest stable release: the npm dist-tag "latest" of
// @emulatorjs/emulatorjs (pre-releases are not tagged "latest"). The cores are
// published as one npm package per core with the same version number.
// "latest" cannot be pinned with a SHA-256; the tarballs are checked against the integrity value
// (SHA-512) the npm registry gives for them.
const EJS_REGISTRY = 'https://registry.npmjs.org/@emulatorjs%2f';
// Order of the scripts in data/loader.js; concatenated to emulator.min.js
// because the npm package ships only the unminified sources.
const EJS_SCRIPTS = ['emulator.js', 'nipplejs.js', 'shaders.js', 'storage.js', 'gamepad.js',
  'GameManager.js', 'socket.io.min.js', 'compression.js'];

// --- v86 ---------------------------------------------------------------------
// x86 PC emulator (BSD-2-Clause) from npm; the BIOS images (SeaBIOS, LGPL-3.0)
// come from the bios/ folder of the same v86 commit.
const V86_VERSION = '0.5.494';
const V86_COMMIT = '3d290f2fcdde31e41a70374fc87fc6ba19bc6849';
const V86_TARBALL = `https://registry.npmjs.org/v86/-/v86-${V86_VERSION}.tgz`;
const V86_SHA256 = 'dca62ce13eed80cb3733251103c3770d3ef6e778bdff73cde429b885efef95d4';
// Files from the bios/ folder of V86_COMMIT.
const SEABIOS_BIN_SHA256 = '73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98';
const VGABIOS_BIN_SHA256 = 'a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880';
const BIOS_LICENSE_SHA256 = 'a853c2ffec17057872340eee242ae4d96cbf2b520ae27d903e1b2fef1a5f9d1c';
const V86_FILES = {
  'package/build/libv86.mjs': 'libv86.mjs',
  'package/build/v86.wasm': 'v86.wasm',
  'package/LICENSE': 'LICENSE-BSD-2-Clause.txt',
};
const SEABIOS_VERSION = '1.16.2';

// --- coi-serviceworker -----------------------------------------------------
const COI_COMMIT = '7b1d2a092d0d2dd2b7270b6f12f13605de26f214'; // v0.1.7
const COI_SHA256 = 'e97bbac6017322d48aa54a5bc7ce473c725a4b7376ff245002e0ba71c3dcdd7e';
// GitHub Pages lets browsers keep files for 10 minutes. After an update a browser could so mix old and
// new modules, and then no script of the page starts. With "no-cache" it asks the server each time
// whether its copy is still right (a short answer, no new download).
const COI_PATCHES = [
  ['/*! coi-serviceworker v0.1.7',
    '/*! Modified by RunThemAll: files of the site are always checked with the server. */\n/*! coi-serviceworker v0.1.7'],
  ['            fetch(request)\n',
    '            fetch(request, r.cache === "default" && new URL(r.url).origin === self.location.origin\n'
    + '                ? { cache: "no-cache" } : {})\n'],
  // The browser's memory cache comes before the service worker: it must ask, too.
  ['                    return new Response(response.body, {\n',
    '                    if (new URL(r.url).origin === self.location.origin) newHeaders.set("Cache-Control", "no-cache");\n\n'
    + '                    return new Response(response.body, {\n'],
];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'vendor');
const SITE = join(ROOT, 'site');
const force = process.argv.includes('--force');
const requireBuild = process.argv.includes('--require-build');
const prune = process.argv.includes('--prune');
/** Files in vendor/ that this run used (--prune deletes the others). */
const used = new Set();

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * The place of a download in the cache: vendor/<dir>/<hash of the URL>-<file name>. A new URL
 * gets a new file, even if its file name is the same.
 */
function cachePath(url, dir = '') {
  return join(VENDOR, dir, `${sha256(url).slice(0, 12)}-${decodeURIComponent(url.split('/').pop())}`);
}

/** Why data does not match the expected hash, or '' when it matches (or nothing is expected). */
function hashProblem(data, check) {
  if (check.sha256) {
    const hash = sha256(data);
    if (hash !== check.sha256) return `SHA-256 ${hash}, expected ${check.sha256}`;
  }
  if (check.integrity) {
    const [algo, expected] = check.integrity.split(/-(.*)/s);
    const hash = createHash(algo).update(data).digest('base64');
    if (hash !== expected) return `${algo} ${hash}, expected ${expected} (npm integrity)`;
  }
  return '';
}

/**
 * Downloads url to target, unless it is there already.
 * check.sha256 (hex) or check.integrity (npm, e.g. "sha512-...") is checked for new downloads
 * and for cached files; a cached file that does not match is downloaded again.
 * check.legacy is the old cache name of the file: it is renamed instead of downloaded again.
 */
async function download(url, target, check = {}) {
  used.add(resolve(target));
  if (!force && check.legacy && !await exists(target) && await exists(check.legacy)) {
    await mkdir(dirname(target), { recursive: true });
    await rename(check.legacy, target);
    console.log(`  cache: renamed ${check.legacy} to ${target}`);
  }
  if (!force && await exists(target)) {
    const problem = hashProblem(await readFile(target), check);
    if (!problem) {
      console.log(`  present: ${target}`);
      return;
    }
    console.log(`  cached file does not match (${problem}), downloading again: ${target}`);
  }
  console.log(`  downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  const data = new Uint8Array(await res.arrayBuffer());
  const problem = hashProblem(data, check);
  if (problem) throw Object.assign(new Error(`${url}: ${problem}`), { hashMismatch: true });
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

/** join(base, name), but stops when name (from an archive) would end up outside base. */
function inside(base, name) {
  const path = resolve(base, name);
  if (!path.startsWith(resolve(base) + sep)) throw new Error(`Archive entry outside the target folder: ${name}`);
  return path;
}

async function writeOut(target, data) {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

/** Minimal reader for (ustar) tar archives: returns Map<name, Uint8Array>. */
function readTar(data) {
  const files = new Map();
  const text = (from, len) => new TextDecoder().decode(data.subarray(from, from + len)).replace(/\0.*$/s, '');
  for (let pos = 0; pos + 512 <= data.length;) {
    const name = text(pos, 100);
    if (!name) break;
    const size = parseInt(text(pos + 124, 12).trim() || '0', 8);
    const type = text(pos + 156, 1);
    const prefix = text(pos + 345, 155);
    const full = prefix ? `${prefix}/${name}` : name;
    // pax headers (x, g) and GNU long names (L, K) would change the names of the next entries.
    if (type && 'xgLK'.includes(type)) throw new Error(`tar: entry type "${type}" (pax or GNU long name) is not supported (${full})`);
    if (type === '0' || type === '') files.set(full, data.slice(pos + 512, pos + 512 + size));
    pos += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

// Boxedwine master, built by scripts/build-boxedwine.mjs (locally, or by the GitHub workflow
// "Build Boxedwine" as a release asset of this repository).
const BOXEDWINE_BUILD_URL = `https://github.com/Ralf1108/RunThemAll/releases/download/${BUILD_NAME}/${BUILD_ASSET}`;

/**
 * The own build (st/ and mt/ boxedwine.js + .wasm) as Map<name, loader>, or null: then the release's files are used.
 * A local build (scripts/build-boxedwine.mjs) in vendor/boxedwine-build/ is used as it is, even if its
 * SHA-256 differs from the published one (BUILD_SHA256); with --require-build the published file is used.
 */
async function ownBoxedwineBuild() {
  const local = join(VENDOR, 'boxedwine-build', BUILD_ASSET);
  used.add(resolve(local));
  const localBuild = !force && !requireBuild && BUILD_SHA256 && await exists(local)
    && sha256(await readFile(local)) !== BUILD_SHA256;
  if (localBuild) {
    console.log(`  using the local build ${local} (not the published release asset)`);
  } else {
    try {
      await download(BOXEDWINE_BUILD_URL, local, { sha256: BUILD_SHA256 });
    } catch (err) {
      if (requireBuild || err.hashMismatch) {
        throw new Error(`${BUILD_ASSET} (needed for netplay) is not available: ${err.message}`);
      }
      console.warn(`  WARNING: ${BUILD_ASSET} is not available (${err.message}).`);
      console.warn(`  Using the emulator of the Boxedwine ${BOXEDWINE_TAG} release: Windows programs work, but without netplay.`);
      console.warn('  Build it with scripts/build-boxedwine.mjs or run the workflow "Build Boxedwine".');
      return null;
    }
    if (!BUILD_SHA256) {
      console.warn(`  NOTE: BUILD_SHA256 in scripts/build-boxedwine.mjs is empty, so ${BUILD_ASSET} is not checked.`);
      console.warn(`  Its SHA-256 is ${sha256(await readFile(local))}; set it there once this is the published asset.`);
    }
  }
  const zip = new Uint8Array(await readFile(local));
  return new Map(listZip(zip).map((e) => [e.name, () => readZipEntry(zip, e)]));
}

async function fetchBoxedwine() {
  console.log(`Boxedwine ${BOXEDWINE_TAG}`);
  const out = join(SITE, 'boxedwine');
  const release = cachePath(BOXEDWINE_RELEASE);
  await download(BOXEDWINE_RELEASE, release, { sha256: BOXEDWINE_SHA256, legacy: join(VENDOR, BOXEDWINE_ASSET) });
  const own = await ownBoxedwineBuild();
  if (own) console.log(`  emulator from ${BUILD_NAME} (Boxedwine ${BOXEDWINE_VERSION})`);

  const archive = new Uint8Array(await readFile(release));
  const entries = new Map(listZip(archive).map((e) => [e.name, e]));
  for (const [from, to] of Object.entries(BOXEDWINE_FILES)) {
    const entry = entries.get(from);
    if (!entry) throw new Error(`Missing in the Boxedwine release: ${from}`);
    let data = own?.has(to) ? await own.get(to)() : await readZipEntry(archive, entry);
    if (to.endsWith('boxedwine.js')) data = patchBoxedwineJs(data, to, Boolean(own));
    if (to === 'README-boxedwine.txt') {
      const ownNote = own ? `\nThe emulator files (st/, mt/) are an own build (${BUILD_NAME}) of Boxedwine ${BOXEDWINE_VERSION},\n`
        + 'not of this release; see source/RunThemAll-changes.txt. The Wine 6 file system is from this release,\n'
        + `the Wine 11 file system (v${WINE11_FS.version}) from ${WINE11_FS.url}.\n` : '';
      data = new TextEncoder().encode(new TextDecoder().decode(data) + BOXEDWINE_CHANGE_NOTE + ownNote);
    }
    await writeOut(join(out, to), data);
    console.log(`  ${to}`);
  }

  await buildWin16Overlay(entries.get('SingleThreaded/boxedwine.zip'), archive, join(out, 'wine6', 'win16-extras.zip'));

  // Wine 11: the newer file system from boxedwine.org (checked against its SHA-256).
  const wine11 = cachePath(WINE11_FS.url);
  await download(WINE11_FS.url, wine11,
    { sha256: WINE11_FS.sha256, legacy: join(VENDOR, `TinyCore15Wine11.0-web-v${WINE11_FS.version}.zip`) });
  await mkdir(join(out, 'wine11'), { recursive: true });
  await copyFile(wine11, join(out, 'wine11', 'boxedwine.zip'));
  console.log(`  wine11/boxedwine.zip (file system v${WINE11_FS.version})`);

  // Source of the release (file systems) and, for the own build, of the built commit.
  const source = `https://github.com/danoon2/Boxedwine/archive/refs/tags/${BOXEDWINE_TAG}.tar.gz`;
  await download(`https://raw.githubusercontent.com/danoon2/Boxedwine/${BOXEDWINE_TAG}/license.txt`,
    join(out, 'LICENSE-GPL-2.0.txt'));
  await download(source, join(out, 'source', `Boxedwine-${BOXEDWINE_TAG}-source.tar.gz`));
  if (own) {
    await download(BUILD_SOURCE_URL, join(out, 'source', `Boxedwine-${BOXEDWINE_COMMIT.slice(0, 8)}-source.tar.gz`));
    await writeOut(join(out, 'source', 'RunThemAll-changes.txt'), changesText());
  }
  await writeOut(join(out, 'version.json'), JSON.stringify({
    tag: own ? BOXEDWINE_VERSION : BOXEDWINE_TAG,
    source: own ? BUILD_SOURCE_URL : source,
    build: own ? BUILD_NAME : null,
    filesystems: { wine6: BOXEDWINE_RELEASE, wine11: WINE11_FS.url },
  }, null, 2) + '\n');
}

// Change to Boxedwine (GPL 2.0, section 2a: changed files carry a notice): SDL takes the device
// screen (emscripten_get_screen_size) as the display and switches to fullscreen when the Windows
// screen is larger, which on phones is nearly always the case: the first touch then asks the
// browser for fullscreen of the canvas, and the picture stays black if the browser refuses.
// Reporting a screen size of at least 4096 x 4096 keeps Boxedwine in the page; js/fit.js scales
// the picture as for every emulator. The code is readable in the release and minified in our
// build, so each change has a form for both.
const BOXEDWINE_CHANGE_DATE = '2026-12-03';
const BOXEDWINE_PATCHES = ['width', 'height'].map((d) => [
  [`HEAP32[((${d})>>2)] = screen.${d};`, `HEAP32[((${d})>>2)] = Math.max(screen.${d}, 4096);`],
  [`[${d}>>>2>>>0]=screen.${d}`, `[${d}>>>2>>>0]=Math.max(screen.${d},4096)`],
]);
// Pause for the multithreaded build (mt/): Windows programs run in workers there, which the page
// cannot stop (Module.pauseMainLoop only knows a loop on the page's thread). Every thread reads the
// clock with each system call, so while the page has set a shared flag (js/emulator.js), the clock
// functions of the workers wait. The exports go through a function of the page, which holds back
// calls into Boxedwine meanwhile: a waiting thread may own a lock the page would wait for forever.
// Both builds: the monotonic clock lags behind by the time the program was paused, so it sees no
// jump (the counters of the own build use it, see PATCHES in build-boxedwine.mjs); the date and time
// stay right. The workers read the lag next to the flag, the page's thread asks Module.boxedwineLag.
const PAUSE_WAIT = 'if(ENVIRONMENT_IS_PTHREAD&&Module["boxedwinePause"])while(Atomics.load(Module["boxedwinePause"],0))Atomics.wait(Module["boxedwinePause"],0,1);';
const PAGE_LAG = '(Module["boxedwineLag"]?Module["boxedwineLag"]():0)';
const THREAD_LAG = `(ENVIRONMENT_IS_PTHREAD?(Module["boxedwinePause"]?Atomics.load(Module["boxedwinePause"],1):0):${PAGE_LAG})`;
const BOXEDWINE_CLOCK_PATCHES = [ // st/
  ['var _emscripten_get_now=()=>performance.now();', `var _emscripten_get_now=()=>performance.now()-${PAGE_LAG};`],
];
const BOXEDWINE_PAUSE_PATCHES = [ // mt/
  ['var _emscripten_get_now=()=>performance.timeOrigin+performance.now();',
    `var _emscripten_get_now=()=>{${PAUSE_WAIT}return performance.timeOrigin+performance.now()-${THREAD_LAG}};`],
  ['var _emscripten_date_now=()=>Date.now();', `var _emscripten_date_now=()=>{${PAUSE_WAIT}return Date.now()};`],
  ['cmd:"load",handlers,wasmMemory,wasmModule}', 'cmd:"load",handlers,wasmMemory,wasmModule,boxedwinePause:Module["boxedwinePause"]}'],
  ['wasmMemory=msgData.wasmMemory;', 'Module["boxedwinePause"]=msgData.boxedwinePause;wasmMemory=msgData.wasmMemory;'],
  ['function assignWasmExports(wasmExports){',
    'function assignWasmExports(wasmExports){if(!ENVIRONMENT_IS_PTHREAD&&Module["boxedwineWrapExports"])wasmExports=Module["boxedwineWrapExports"](wasmExports);'],
];
const BOXEDWINE_CHANGE_NOTE = `

Changes by RunThemAll (${BOXEDWINE_CHANGE_DATE})
------------------------------------
st/boxedwine.js and mt/boxedwine.js: the screen size reported to SDL is at least 4096 x 4096, so
that Boxedwine does not switch to fullscreen on small screens (phones).
mt/boxedwine.js of the own build: the threads can be paused (the clock functions of the workers
wait while a shared flag is set, and the page can wrap the exports).
st/boxedwine.js and mt/boxedwine.js of the own build: the monotonic clock can lag behind by the
time the program was paused.
The changes are made by scripts/fetch-runtimes.mjs in https://github.com/Ralf1108/RunThemAll; the
Boxedwine source is in source/, RunThemAll's changes to it in source/RunThemAll-changes.txt.
`;

function patchBoxedwineJs(data, name, own) {
  let text = new TextDecoder().decode(data);
  for (const forms of BOXEDWINE_PATCHES) {
    const form = forms.find(([from]) => text.split(from).length === 2);
    if (!form) throw new Error(`Boxedwine patch: expected "${forms[0][0]}" (or its minified form) once in ${name}`);
    text = text.replace(form[0], form[1]);
  }
  const pause = own && name.startsWith('mt/'); // the release's emulator has no pause
  for (const [from, to] of pause ? BOXEDWINE_PAUSE_PATCHES : own ? BOXEDWINE_CLOCK_PATCHES : []) {
    if (text.split(from).length !== 2) throw new Error(`Boxedwine patch (pause): expected "${from}" once in ${name}`);
    text = text.replace(from, () => to);
  }
  const notice = `// Modified by RunThemAll on ${BOXEDWINE_CHANGE_DATE}: the screen size reported to SDL is at least\n`
    + `// 4096 x 4096 (no fullscreen on small screens)${pause ? '; the threads can be paused' : ''}${own ? '; the monotonic clock can lag' : ''}.\n`
    + '// See README-boxedwine.txt. License: GPL 2.0.\n';
  return new TextEncoder().encode(notice + text);
}

async function buildWin16Overlay(webRootEntry, releaseArchive, target) {
  console.log('Wine 6: adding 16-bit modules ...');
  const fullPath = cachePath(WINE6_FULL_FS.url);
  await download(WINE6_FULL_FS.url, fullPath, // ~140 MB, slow server
    { sha256: WINE6_FULL_FS.sha256, legacy: join(VENDOR, 'TinyCore15Wine6.0.zip') });

  const webRoot = await readZipEntry(releaseArchive, webRootEntry);
  const present = new Set(listZip(webRoot).map((e) => e.name));
  const full = new Uint8Array(await readFile(fullPath));
  const missing = listZip(full)
    .filter((e) => (WIN16_MODULE.test(e.name) || EXTRA_MODULES.includes(e.name)) && !present.has(e.name));
  if (missing.length === 0) throw new Error('No missing 16-bit modules found – did the file system change?');

  // Copy the entries still compressed, exactly as in the full file system.
  const files = missing.map((e) => ({ name: e.name, raw: readZipEntryRaw(full, e) }));
  const zip = new Uint8Array(await createZip(files).arrayBuffer());
  await writeOut(target, zip);
  console.log(`  wine6/win16-extras.zip (${files.length} modules, ${(zip.length / 1024).toFixed(0)} KB)`);
}

async function fetchJsDos() {
  console.log(`js-dos ${JSDOS_VERSION}`);
  const out = join(SITE, 'jsdos');
  const tarball = cachePath(JSDOS_TARBALL);
  await download(JSDOS_TARBALL, tarball, { sha256: JSDOS_SHA256, legacy: join(VENDOR, `js-dos-${JSDOS_VERSION}.tgz`) });

  const files = readTar(gunzipSync(await readFile(tarball)));
  for (const [from, to] of Object.entries(JSDOS_FILES)) {
    const data = files.get(from);
    if (!data) throw new Error(`Missing in the js-dos package: ${from}`);
    await writeOut(join(out, to), data);
    console.log(`  ${to}`);
  }

  const sources = {
    [`js-dos-${JSDOS_VERSION}-source.tar.gz`]:
      `https://github.com/caiiiycuk/js-dos/archive/refs/tags/v${JSDOS_VERSION}.tar.gz`,
    [`emulators-${EMULATORS_VERSION}-source.tar.gz`]:
      `https://github.com/caiiiycuk/emulators/archive/refs/tags/v${EMULATORS_VERSION}.tar.gz`,
    [`dosbox-${DOSBOX_COMMIT.slice(0, 7)}-source.tar.gz`]:
      `https://github.com/js-dos/dosbox/archive/${DOSBOX_COMMIT}.tar.gz`,
  };
  for (const [name, url] of Object.entries(sources)) await download(url, join(out, 'source', name));
  await download(`https://raw.githubusercontent.com/caiiiycuk/emulators/v${EMULATORS_VERSION}/LICENSE`,
    join(out, 'LICENSE-GPL-2.0.txt'));
  await writeOut(join(out, 'version.json'), JSON.stringify({
    jsdos: JSDOS_VERSION,
    emulators: EMULATORS_VERSION,
    dosbox: DOSBOX_COMMIT,
    sources: Object.keys(sources).map((n) => `source/${n}`),
  }, null, 2) + '\n');
}

async function fetchV86() {
  console.log(`v86 ${V86_VERSION}`);
  const out = join(SITE, 'v86');
  const tarball = cachePath(V86_TARBALL);
  await download(V86_TARBALL, tarball, { sha256: V86_SHA256, legacy: join(VENDOR, `v86-${V86_VERSION}.tgz`) });
  const files = readTar(gunzipSync(await readFile(tarball)));
  for (const [from, to] of Object.entries(V86_FILES)) {
    const data = files.get(from);
    if (!data) throw new Error(`Missing in the v86 package: ${from}`);
    await writeOut(join(out, to), data);
    console.log(`  ${to}`);
  }
  const raw = `https://raw.githubusercontent.com/copy/v86/${V86_COMMIT}/bios/`;
  const bios = { 'seabios.bin': SEABIOS_BIN_SHA256, 'vgabios.bin': VGABIOS_BIN_SHA256, 'COPYING.LESSER': BIOS_LICENSE_SHA256 };
  for (const [name, hash] of Object.entries(bios)) {
    const target = cachePath(raw + name, 'v86');
    await download(raw + name, target, { sha256: hash, legacy: join(VENDOR, 'v86', name) });
    await writeOut(join(out, 'bios', name === 'COPYING.LESSER' ? 'LICENSE-LGPL-3.0.txt' : name), await readFile(target));
  }
  const sources = {
    [`v86-${V86_COMMIT.slice(0, 7)}-source.tar.gz`]: `https://github.com/copy/v86/archive/${V86_COMMIT}.tar.gz`,
    [`seabios-${SEABIOS_VERSION}-source.tar.gz`]:
      `https://github.com/coreboot/seabios/archive/refs/tags/rel-${SEABIOS_VERSION}.tar.gz`,
  };
  for (const [name, url] of Object.entries(sources)) await download(url, join(out, 'source', name));
  await writeOut(join(out, 'version.json'), JSON.stringify({
    v86: V86_VERSION,
    commit: V86_COMMIT,
    seabios: SEABIOS_VERSION,
    sources: Object.keys(sources).map((n) => `source/${n}`),
  }, null, 2) + '\n');
}

async function npmPackage(name, version = 'latest') {
  const res = await fetch(`${EJS_REGISTRY}${name}/${version}`);
  if (!res.ok) throw new Error(`npm: @emulatorjs/${name}@${version} not found (${res.status})`);
  return res.json();
}

async function npmFiles(meta) {
  const tarball = cachePath(meta.dist.tarball, 'emulatorjs');
  const legacy = join(VENDOR, 'emulatorjs', `${meta.name.split('/')[1]}-${meta.version}.tgz`);
  if (!meta.dist.integrity) throw new Error(`npm: ${meta.name}@${meta.version} has no integrity value`);
  await download(meta.dist.tarball, tarball, { integrity: meta.dist.integrity, legacy });
  return readTar(gunzipSync(await readFile(tarball)));
}

/** A file from an npm package (readTar result), with a clear error when a new release lacks it. */
function packageFile(files, name, what) {
  const data = files.get(name);
  if (!data) throw new Error(`Missing in the ${what} package: ${name.replace(/^package\//, '')}`);
  return data;
}

async function fetchEmulatorJs() {
  const loader = await npmPackage('emulatorjs');
  const version = loader.version;
  console.log(`EmulatorJS ${version} (newest stable version)`);
  const out = join(SITE, 'emulatorjs');
  const data = join(out, 'data');

  const files = await npmFiles(loader);
  for (const [name, content] of files) {
    if (!name.startsWith('package/data/') || name.startsWith('package/data/cores/')) continue;
    await writeOut(inside(data, name.slice('package/data/'.length)), content);
  }
  const scripts = EJS_SCRIPTS.map((f) => new TextDecoder().decode(packageFile(files, `package/data/src/${f}`, 'EmulatorJS')));
  await writeOut(join(data, 'emulator.min.js'), scripts.join(';\n'));
  await writeOut(join(data, 'emulator.min.css'), packageFile(files, 'package/data/emulator.css', 'EmulatorJS'));
  await writeOut(join(out, 'LICENSE-GPL-3.0.txt'), packageFile(files, 'package/LICENSE', 'EmulatorJS'));

  const cores = [];
  for (const core of CORES) {
    let meta;
    try {
      meta = await npmPackage(`core-${core}`, version);
    } catch {
      meta = await npmPackage(`core-${core}`);
      console.warn(`  WARNING: core ${core} has no version ${version}, using its newest version ${meta.version}`);
    }
    const coreFiles = await npmFiles(meta);
    let count = 0;
    for (const [name, content] of coreFiles) {
      if (name.endsWith('.data')) {
        await writeOut(inside(join(data, 'cores'), name.slice('package/'.length)), content);
        count++;
      } else if (name.startsWith('package/reports/')) {
        await writeOut(inside(join(data, 'cores', 'reports'), name.slice('package/reports/'.length)), content);
      }
    }
    if (count === 0) throw new Error(`Core ${core}: no .data files found`);
    const repo = (meta.repository?.url || '').replace(/^git\+/, '').replace(/\.git$/, '');
    cores.push({ core, version: meta.version, repo, license: meta.license || '' });
    console.log(`  core ${core} ${meta.version}`);
  }

  const source = `https://github.com/EmulatorJS/EmulatorJS/archive/refs/tags/v${version}.tar.gz`;
  await download(source, join(out, 'source', `EmulatorJS-${version}-source.tar.gz`));
  await writeOut(join(out, 'version.json'), JSON.stringify({ version, source, cores }, null, 2) + '\n');
  await writeOut(join(out, 'cores.html'), coresPage(version, source, cores));
}

/** Credits page listing every libretro core with its source repository. */
function coresPage(version, source, cores) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const systemsOf = (core) => SYSTEMS.filter((s) => s.core === core).map((s) => s.label).join(', ');
  const rows = cores.map((c) => `<tr><td>${esc(systemsOf(c.core))}</td><td><code>${esc(c.core)}</code></td>`
    + `<td>${esc(c.version)}</td><td><a href="${esc(c.repo)}">${esc(c.repo.replace('https://github.com/', ''))}</a></td>`
    + `<td>${esc(c.license)}</td></tr>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>RunThemAll – EmulatorJS cores</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:1000px;padding:0 1rem}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:.35rem .5rem;text-align:left}
code{font-size:.9em}</style></head><body>
<h1>Console and home computer emulation</h1>
<p>RunThemAll uses <a href="https://emulatorjs.org">EmulatorJS</a> ${esc(version)}
(<a href="https://github.com/EmulatorJS/EmulatorJS">GitHub</a>, GPL-3.0,
<a href="LICENSE-GPL-3.0.txt">licence</a>, <a href="source/EmulatorJS-${esc(version)}-source.tar.gz">source</a>)
with the following libretro cores. They are taken unchanged from the npm packages <code>@emulatorjs/core-*</code>.
Every core file contains its own licence text; the source code is in the linked repositories.
Some cores (e.g. Snes9x, Genesis Plus GX, PicoDrive, FBNeo, MAME 2003-Plus) do not allow commercial use.</p>
<table><thead><tr><th>System</th><th>Core</th><th>Version</th><th>Source</th><th>Licence file</th></tr></thead>
<tbody>
${rows}
</tbody></table>
<p><a href="../">Back to RunThemAll</a></p>
</body></html>
`;
}

async function fetchCoi() {
  console.log('coi-serviceworker');
  const url = `https://raw.githubusercontent.com/gzuidhof/coi-serviceworker/${COI_COMMIT}/coi-serviceworker.js`;
  const cached = cachePath(url);
  await download(url, cached, { sha256: COI_SHA256 });
  let text = await readFile(cached, 'utf8');
  for (const [from, to] of COI_PATCHES) {
    if (text.split(from).length !== 2) throw new Error(`coi-serviceworker patch: expected "${from}" once`);
    text = text.replace(from, () => to);
  }
  await writeOut(join(SITE, 'coi-serviceworker.js'), text);
}

/**
 * Repacks a demo ZIP: removes a leading folder (`strip`) and adds files from
 * other downloads (`add`: [{ url, entry, path }], e.g. OpenGFX for OpenTTD).
 * Entries are copied still compressed.
 */
async function bundleDemo(demo, data) {
  const files = listZip(data)
    .filter((e) => !e.isDir)
    .map((e) => ({ name: demo.strip && e.name.startsWith(demo.strip) ? e.name.slice(demo.strip.length) : e.name,
      raw: readZipEntryRaw(data, e) }));
  for (const extra of demo.add ?? []) {
    const cached = cachePath(extra.url, join('demos', demo.id));
    await download(extra.url, cached, { sha256: demoHash(demo, extra), legacy: legacyDemoPath(demo, extra.url) });
    const archive = new Uint8Array(await readFile(cached));
    const entry = listZip(archive).find((e) => e.name === extra.entry);
    if (!entry) throw new Error(`Demo ${demo.id}: ${extra.entry} not in ${extra.url}`);
    files.push({ name: extra.path, raw: readZipEntryRaw(archive, entry) });
  }
  return new Uint8Array(await createZip(files).arrayBuffer());
}

/**
 * Splits a disk image into fixed-size parts named the way v86 requests them
 * with `use_parts` (`name-<start>-<end>.iso.zst`) and compresses each with zstd,
 * which v86 decompresses itself. GitHub Pages allows at most 100 MB per file,
 * and the browser only downloads the parts the guest system reads.
 */
async function writeImageParts(target, data, chunk) {
  const match = target.match(/\.[^./]+$/);
  const ext = match ? match[0] : '';
  const base = target.slice(0, target.length - ext.length);
  let bytes = 0;
  let count = 0;
  for (let start = 0; start < data.length; start += chunk) {
    const part = new Uint8Array(chunk); // last part padded with zeros (v86 expects full chunks)
    part.set(data.subarray(start, Math.min(start + chunk, data.length)));
    const packed = zstdCompressSync(part, { params: { [zlibConstants.ZSTD_c_compressionLevel]: 19 } });
    await writeOut(`${base}-${start}-${start + chunk}${ext}.zst`, packed);
    bytes += packed.length;
    count++;
  }
  return { count, bytes };
}

/** The SHA-256 of a demo download (demos.json: "sha256" next to every "url"). */
function demoHash(demo, item) {
  if (!/^[0-9a-f]{64}$/.test(item.sha256 ?? '')) throw new Error(`Demo ${demo.id}: "sha256" missing for ${item.url}`);
  return item.sha256;
}

/** Where demos were cached before the cache names had the URL hash (renamed, not downloaded again). */
function legacyDemoPath(demo, url) {
  return join(VENDOR, 'demos', demo.id, decodeURIComponent(url.split('/').pop()));
}

/**
 * Demo programs (demos/demos.json): downloaded from their original release,
 * optionally one entry taken out of a ZIP, and placed in site/demos/. Entries
 * with `local` are copied from demos/local/ instead (built from source by us).
 */
async function fetchDemos() {
  console.log('Demos');
  const list = JSON.parse(await readFile(join(ROOT, 'demos', 'demos.json'), 'utf8'));
  const published = [];
  for (const demo of list) {
    // Picture for the demo list (cover, logo or title screen, see demos/pictures/README.md), if there is one.
    const picture = join(ROOT, 'demos', 'pictures', `${demo.id}.webp`);
    if (await exists(picture)) {
      await writeOut(join(SITE, 'demos', 'pictures', `${demo.id}.webp`), await readFile(picture));
      demo.picture = `pictures/${demo.id}.webp`;
    }
    if (demo.local) {
      // Built by us from source (see demos/local/README.md), stored in the repository.
      await writeOut(join(SITE, 'demos', demo.file), new Uint8Array(await readFile(join(ROOT, 'demos', demo.local))));
      const { local, ...rest } = demo;
      published.push(rest);
      console.log(`  ${demo.file} (${demo.title}, from demos/local)`);
      continue;
    }
    // Reuse the Boxedwine release that is already cached.
    const source = demo.url === BOXEDWINE_RELEASE ? cachePath(BOXEDWINE_RELEASE) : cachePath(demo.url, join('demos', demo.id));
    await download(demo.url, source, { sha256: demoHash(demo, demo), legacy: legacyDemoPath(demo, demo.url) });
    let data = new Uint8Array(await readFile(source));
    if (demo.strip || demo.add) data = await bundleDemo(demo, data);
    if (demo.entry) {
      const entry = listZip(data).find((e) => e.name === demo.entry);
      if (!entry) throw new Error(`Demo ${demo.id}: ${demo.entry} not in the archive`);
      data = await readZipEntry(data, entry);
    }
    const { url, sha256: _hash, entry, strip, add, chunk, ...rest } = demo;
    if (chunk) {
      // Large disk images: zstd-compressed parts that v86 loads on demand.
      const parts = await writeImageParts(join(SITE, 'demos', demo.file), data, chunk);
      published.push({ ...rest, source: url, image: { size: data.length, chunk } });
      console.log(`  ${demo.file} (${demo.title}, ${parts.count} parts, ${(parts.bytes / 1048576).toFixed(0)} MB compressed)`);
      continue;
    }
    await writeOut(join(SITE, 'demos', demo.file), data);
    published.push({ ...rest, source: url });
    console.log(`  ${demo.file} (${demo.title})`);
  }
  await writeOut(join(SITE, 'demos', 'demos.json'), JSON.stringify(published, null, 2) + '\n');
}

async function main() {
  await fetchBoxedwine();
  await fetchJsDos();
  await fetchEmulatorJs();
  await fetchV86();
  await fetchDemos();
  await fetchCoi();
  if (prune) await pruneVendor();
  console.log('Done.');
}

/** --prune: deletes files in vendor/ that this run did not use (old versions in the CI cache). */
async function pruneVendor() {
  for (const entry of await readdir(VENDOR, { recursive: true, withFileTypes: true })) {
    const path = resolve(entry.parentPath ?? entry.path, entry.name);
    if (entry.isFile() && !used.has(path)) {
      await rm(path);
      console.log(`  pruned ${path}`);
    }
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
