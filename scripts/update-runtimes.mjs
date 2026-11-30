#!/usr/bin/env node
// Checks for new versions of the pinned emulator runtimes and updates them.
//
//   Boxedwine   GitHub release (web build)            danoon2/Boxedwine
//               Only the release: it gives the Wine 6 file system, the readme and the fallback
//               emulator. The emulator that is used (own build of BOXEDWINE_COMMIT in
//               scripts/build-boxedwine.mjs) and the Wine 11 file system (WINE11_FS) are
//               updated by hand, see docs/development.md.
//   js-dos      npm package js-dos, plus the emulators version it was built
//               with and the DOSBox commit of that emulators release
//   v86         npm package v86, plus its git commit and the SeaBIOS version
//               built in that commit
//
// EmulatorJS is not pinned: fetch-runtimes.mjs always takes the newest stable
// release. Demo downloads (demos/demos.json) are not touched, except the
// SkiFree demo, which comes from the Boxedwine release.
//
// Usage:
//   node scripts/update-runtimes.mjs           show what would change (nothing is written)
//   node scripts/update-runtimes.mjs --apply   write the new versions and download them
//
// With --apply the SHA-256 values of the new downloads (BOXEDWINE_SHA256, JSDOS_SHA256, ...)
// are computed and written too; for that the new files are downloaded once more.
//
// After --apply: test the demos (npm run serve), then commit.

import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FETCH_SCRIPT = join(ROOT, 'scripts', 'fetch-runtimes.mjs');
const DEMOS = join(ROOT, 'demos', 'demos.json');
const apply = process.argv.includes('--apply');

async function getJson(url) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'run-them-all-update' };
  if (process.env.GITHUB_TOKEN && url.startsWith('https://api.github.com/')) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function getText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** SHA-256 (hex) of a download. */
async function sha256Of(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return createHash('sha256').update(new Uint8Array(await res.arrayBuffer())).digest('hex');
}

/** Reads `const NAME = '...';` from the fetch script. */
function readConst(source, name) {
  const m = source.match(new RegExp(`^const ${name} = '([^']*)';`, 'm'));
  if (!m) throw new Error(`Constant ${name} not found in fetch-runtimes.mjs.`);
  return m[1];
}

function writeConst(source, name, value) {
  return source.replace(new RegExp(`^(const ${name} = ')[^']*(';)`, 'm'), `$1${value}$2`);
}

// --- Latest upstream versions --------------------------------------------

async function latestBoxedwine() {
  const release = await getJson('https://api.github.com/repos/danoon2/Boxedwine/releases/latest');
  const asset = release.assets.find((a) => /Web\.zip$/i.test(a.name));
  if (!asset) throw new Error(`Boxedwine ${release.tag_name}: no web release (…Web.zip) found.`);
  return { BOXEDWINE_TAG: release.tag_name, BOXEDWINE_ASSET: asset.name };
}

async function latestJsDos() {
  const meta = await getJson('https://registry.npmjs.org/js-dos');
  const version = meta['dist-tags'].latest;
  const pkg = meta.versions[version];
  const emulators = pkg.devDependencies?.emulators ?? pkg.dependencies?.emulators;
  if (!emulators) throw new Error(`js-dos ${version}: emulators version not found.`);
  const emulatorsVersion = emulators.replace(/^[\^~]/, '');
  // DOSBox is a git submodule of the emulators repository.
  const sub = await getJson(`https://api.github.com/repos/caiiiycuk/emulators/contents/native/dosbox?ref=v${emulatorsVersion}`);
  if (sub.type !== 'submodule') throw new Error(`emulators ${emulatorsVersion}: native/dosbox is no longer a submodule.`);
  return { JSDOS_VERSION: version, EMULATORS_VERSION: emulatorsVersion, DOSBOX_COMMIT: sub.sha };
}

/** package.json from an npm tarball (.tgz). */
async function packageJsonFromTarball(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const tar = gunzipSync(new Uint8Array(await res.arrayBuffer()));
  const text = (from, len) => new TextDecoder().decode(tar.subarray(from, from + len)).replace(/\0.*$/s, '');
  for (let pos = 0; pos + 512 <= tar.length;) {
    const name = text(pos, 100);
    if (!name) break;
    const size = parseInt(text(pos + 124, 12).trim() || '0', 8);
    if (name === 'package/package.json') return JSON.parse(text(pos + 512, size));
    pos += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${url}: package.json missing`);
}

async function latestV86() {
  const meta = await getJson('https://registry.npmjs.org/v86/latest');
  const version = meta.version.replace(/\+.*$/, '');
  // Only the package.json inside the tarball carries the commit ("0.5.476+g9457e7a").
  const pkg = await packageJsonFromTarball(meta.dist.tarball);
  const short = (pkg.version.match(/\+g([0-9a-f]+)/) ?? [])[1] || meta.gitHead;
  if (!short) throw new Error(`v86 ${version}: commit not found.`);
  const commit = (await getJson(`https://api.github.com/repos/copy/v86/commits/${short}`)).sha;
  const script = await getText(`https://raw.githubusercontent.com/copy/v86/${commit}/bios/fetch-and-build-seabios.sh`);
  const seabios = (script.match(/git checkout rel-([0-9.]+)/) ?? [])[1];
  if (!seabios) throw new Error(`v86 ${version}: SeaBIOS version not found.`);
  return { V86_VERSION: version, V86_COMMIT: commit, SEABIOS_VERSION: seabios };
}

// --- SHA-256 of the new downloads (only with --apply) -----------------------

const boxedwineHashes = async (v) => ({
  BOXEDWINE_SHA256: await sha256Of(`https://github.com/danoon2/Boxedwine/releases/download/${v.BOXEDWINE_TAG}/${v.BOXEDWINE_ASSET}`),
});
const jsDosHashes = async (v) => ({
  JSDOS_SHA256: await sha256Of(`https://registry.npmjs.org/js-dos/-/js-dos-${v.JSDOS_VERSION}.tgz`),
});
async function v86Hashes(v) {
  const bios = `https://raw.githubusercontent.com/copy/v86/${v.V86_COMMIT}/bios/`;
  return {
    V86_SHA256: await sha256Of(`https://registry.npmjs.org/v86/-/v86-${v.V86_VERSION}.tgz`),
    SEABIOS_BIN_SHA256: await sha256Of(`${bios}seabios.bin`),
    VGABIOS_BIN_SHA256: await sha256Of(`${bios}vgabios.bin`),
    BIOS_LICENSE_SHA256: await sha256Of(`${bios}COPYING.LESSER`),
  };
}

// --- Main ------------------------------------------------------------------

async function main() {
  let source = await readFile(FETCH_SCRIPT, 'utf8');
  const components = [
    ['Boxedwine', latestBoxedwine, boxedwineHashes],
    ['js-dos', latestJsDos, jsDosHashes],
    ['v86', latestV86, v86Hashes],
  ];

  const changes = [];
  const updated = []; // [wanted versions, hash function] of each component with an update
  for (const [label, latest, hashes] of components) {
    let wanted;
    try {
      wanted = await latest();
    } catch (err) {
      console.log(`${label}: check failed – ${err.message}`);
      continue;
    }
    const diffs = Object.entries(wanted).filter(([name, value]) => readConst(source, name) !== value);
    if (diffs.length === 0) {
      console.log(`${label}: up to date (${Object.values(wanted)[0]})`);
      continue;
    }
    console.log(`${label}: update available`);
    for (const [name, value] of diffs) {
      console.log(`  ${name}: ${readConst(source, name)} → ${value}`);
      changes.push([name, readConst(source, name), value]);
    }
    updated.push([wanted, hashes]);
  }
  console.log('EmulatorJS: always downloaded in its newest stable version.');
  console.log('Boxedwine build (BOXEDWINE_COMMIT) and Wine 11 file system (WINE11_FS): not checked, update by hand.');

  if (changes.length === 0) {
    console.log('\nEverything is up to date.');
    return;
  }
  if (!apply) {
    console.log('\nNothing changed. Use --apply to write the new versions and download them.');
    return;
  }

  console.log('\nComputing the SHA-256 of the new downloads …');
  for (const [wanted, hashes] of updated) {
    for (const [name, value] of Object.entries(await hashes(wanted))) {
      if (readConst(source, name) !== value) changes.push([name, readConst(source, name), value]);
    }
  }

  // The SkiFree demo is part of the Boxedwine release: keep its URL and SHA-256 in step.
  const oldRelease = `https://github.com/danoon2/Boxedwine/releases/download/${readConst(source, 'BOXEDWINE_TAG')}/${readConst(source, 'BOXEDWINE_ASSET')}`;
  const oldReleaseHash = readConst(source, 'BOXEDWINE_SHA256');
  for (const [name, , value] of changes) source = writeConst(source, name, value);
  const newRelease = `https://github.com/danoon2/Boxedwine/releases/download/${readConst(source, 'BOXEDWINE_TAG')}/${readConst(source, 'BOXEDWINE_ASSET')}`;
  await writeFile(FETCH_SCRIPT, source);
  console.log('\nscripts/fetch-runtimes.mjs updated.');
  if (newRelease !== oldRelease) {
    const demos = await readFile(DEMOS, 'utf8');
    if (demos.includes(oldRelease)) {
      const newReleaseHash = readConst(source, 'BOXEDWINE_SHA256');
      await writeFile(DEMOS, demos.split(oldRelease).join(newRelease).split(oldReleaseHash).join(newReleaseHash));
      console.log('demos/demos.json: SkiFree download link and SHA-256 set to the new Boxedwine release.');
    }
  }

  console.log('\nDownloading the new versions …\n');
  const run = spawnSync(process.execPath, [FETCH_SCRIPT, '--force'], { stdio: 'inherit', cwd: ROOT });
  if (run.status !== 0) {
    console.log('\nThe download failed. The new version is probably built differently;');
    console.log('scripts/fetch-runtimes.mjs has to be adapted (see or undo the changes with git diff).');
    process.exit(run.status ?? 1);
  }
  console.log('\nDone. Now test the demos (npm run serve) and then commit.');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
