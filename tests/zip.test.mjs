// The old packing methods of PKZIP 1.x ("shrink" and "implode", site/js/zip-old.js): every file of
// four demo ZIPs from about 1990 unpacks with the right size and checksum. Needs `npm run fetch`.
import { readFileSync } from 'node:fs';
import { crc32, listZip, readZipEntry } from '../site/js/zip.js';

const METHODS = { 0: 'stored', 1: 'shrink', 6: 'implode', 8: 'deflate' };
const seen = {};
let failed = 0;
for (const name of ['kye2', 'bangbang', 'dare2drm', 'hyperoid']) {
  const data = new Uint8Array(readFileSync(new URL(`../site/demos/win16/${name}.zip`, import.meta.url)));
  for (const entry of listZip(data)) {
    if (entry.isDir) continue;
    const method = METHODS[entry.method] ?? entry.method;
    try {
      const bytes = await readZipEntry(data, entry);
      if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw new Error('wrong size or checksum');
      seen[method] = (seen[method] ?? 0) + 1;
    } catch (err) {
      failed++;
      console.log(`  FAIL ${name}.zip: ${entry.name} (${method}): ${err.message}`);
    }
  }
}
console.log(`  unpacked: ${Object.entries(seen).map(([m, n]) => `${n} × ${m}`).join(', ')}`);
if (!seen.shrink || !seen.implode) { failed++; console.log('  FAIL no file with "shrink" or "implode" found'); }
console.log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);
