/* CONTEXA - the texts for the Chrome Web Store dashboard, one file per field.
 *
 *   node scripts/store-text.mjs        writes store-text/*.txt (git-ignored)
 *
 * publishing/STORE-LISTING.md and SUBMISSION.md hold the texts between notes that are not
 * for the store. On 2026-12-28 the whole listing file went into the description field and
 * 0.9.101 was rejected for keyword spam. So nobody pastes from the .md files: open a file
 * from store-text/, select all, copy, paste.
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
// the first fenced block after a line that starts with `mark`
function block(src, mark) {
  const i = src.indexOf('\n' + mark), m = i < 0 ? null : src.slice(i).match(/\n```\n([\s\S]*?)\n```/);
  if (!m) throw new Error('no text under ' + mark);
  return m[1].trim();
}
const para = s => s.split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ')).join('\n\n');   // SUBMISSION.md wraps its lines

export function storeText() {
  const list = read('publishing/STORE-LISTING.md'), sub = read('SUBMISSION.md');
  return [
    ['1-description.txt', 16000, block(list, '## Detailed description')],
    ['2-single-purpose.txt', 1000, para(block(sub, '## Privacy tab'))],
    ['3-storage.txt', 1000, para(block(sub, '`storage`'))],
    ['4-host-permission.txt', 1000, para(block(sub, '`all hosts in one field`'))],
    // only if the dashboard asks for each address on its own
    ['5-only-claude-ai.txt', 1000, para(block(sub, '`https://claude.ai/*`'))],
    ['6-only-api-anthropic-com.txt', 1000, para(block(sub, '`https://api.anthropic.com/*`'))],
    ['7-only-contexa-api.txt', 1000, para(block(sub, '`https://contexa-api.'))],
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = join(ROOT, 'store-text');
  rmSync(out, { recursive: true, force: true }); mkdirSync(out);
  for (const [name, max, text] of storeText()) {
    if (text.length > max) throw new Error(`${name}: ${text.length} of ${max} characters`);
    writeFileSync(join(out, name), text.replace(/\n/g, '\r\n'));
    console.log(`ok  store-text/${name}  ${text.length} of ${max}`);
  }
}
