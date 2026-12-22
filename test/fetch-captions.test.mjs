/**
 * scripts/fetch-captions.mjs, run as the Friday job runs it, with fetch() replaced:
 * no request leaves the machine.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);

const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const srt = (word) =>
  Array.from({ length: 60 }, (_, i) => {
    const at = `00:00:${String(i).padStart(2, '0')}`;
    return `${i + 1}\n${at},000 --> ${at},900\n${word} ${i}\n`;
  }).join('\n');

/** Run the script against `served` (URL → body); every other URL is a 404. */
async function fetchCaptions({ episodes, served }) {
  const dir = await mkdtemp(join(tmpdir(), 'pc20-fetch-'));
  try {
    const list = join(dir, 'episodes.json');
    const stub = join(dir, 'stub.mjs');
    await writeFile(list, JSON.stringify({ episodes }));
    await writeFile(
      stub,
      `const served = ${JSON.stringify(served)};
globalThis.fetch = async (url) => {
  console.log('GET ' + url);
  return url in served ? new Response(served[url]) : new Response('no', { status: 404 });
};\n`,
    );
    const { stdout } = await run(process.execPath, [
      '--import', pathToFileURL(stub).href,
      join(ROOT, 'scripts', 'fetch-captions.mjs'),
      '--captions', join(dir, 'captions'), '--episodes', list,
    ]);
    return stdout;
  } finally {
    await rm(dir, { recursive: true });
  }
}

test('captions are asked for on files.curry.com, where the show moved its files in December 2026', async () => {
  const url = 'https://files.curry.com/PC20-01-Captions.srt';
  const out = await fetchCaptions({ episodes: [{ number: 1, date: day(30) }], served: { [url]: srt('one') } });
  assert.match(out, new RegExp(`GET ${url}`));
  assert.doesNotMatch(out, /nashownotes/);
  assert.match(out, /^fetched 1, 0 not published$/m);
  assert.doesNotMatch(out, /^overdue/m);
});

test('an episode older than 10 days with no transcript is named; a newer one is not', async () => {
  const ages = { 1: 30, 2: 12, 3: 4 };
  const out = await fetchCaptions({
    episodes: [1, 2, 3].map((number) => ({ number, date: day(ages[number]) })),
    served: { 'https://files.curry.com/PC20-01-Captions.srt': srt('one') },
  });
  assert.match(out, new RegExp(`^overdue: no transcript after 10 days for E2 \\(${day(12)}\\)$`, 'm'));
});

test('the Friday job copies the overdue line to its log', async () => {
  const job = await readFile(join(ROOT, 'scripts', 'refresh-episodes.sh'), 'utf8');
  assert.match(job, /grep '\^overdue: ' \/tmp\/pc20-refresh-captions\.log/);
});
