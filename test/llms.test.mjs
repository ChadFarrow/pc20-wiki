import { test } from 'node:test';
import assert from 'node:assert/strict';

import { renderLlmsTxt, renderLlmsFull, readableMarkdown, publishedNotes } from '../scripts/llms-lib.mjs';

const BASE = 'https://example.test';

const note = (title, slug, data, published = `# ${title}\n\n${title} is a thing.\n`) => ({
  title,
  slug,
  data: { status: 'seed', ...data },
  published,
  plain: `${title} is a thing. More text here.`,
});

const notes = [
  note('Keysend', 'keysend', { type: 'protocol' }),
  note('Boost', 'boost', { type: 'concept' }, '# Boost\n\nA boost pays over [[Keysend]], not [[Unwritten Thing|a stub]].\n'),
  note('Hidden', 'hidden', { type: 'concept', publish: false }),
  note('Odd', 'odd', { type: 'invented' }),
];

const resolveLink = (target) =>
  target === 'Keysend' ? { slug: 'keysend', stub: false } : { slug: 'unwritten-thing', stub: true };

const site = { siteName: 'Wiki', tagline: 'A tagline.', baseUrl: BASE, notes };

test('a publish: false note stays out of both files', () => {
  assert.deepEqual(
    publishedNotes(notes).map((n) => n.slug),
    ['boost', 'keysend', 'odd'],
  );
  const index = renderLlmsTxt({ ...site, pages: [], transcripts: null });
  const full = renderLlmsFull({ ...site, resolveLink });
  for (const text of [index, full]) assert.doesNotMatch(text, /hidden/i);
});

test('llms.txt opens with the H1 and the blockquote, then lists notes by type', () => {
  const text = renderLlmsTxt({
    ...site,
    pages: [{ path: '/timeline/', title: 'Timeline', about: 'history.' }],
    transcripts: null,
  });
  assert.match(text, /^# Wiki\n\n> A tagline\.\n/);
  assert.match(text, /- \[Timeline\]\(https:\/\/example\.test\/timeline\/\): history\./);
  assert.match(
    text,
    /## Concepts\n\n- \[Boost\]\(https:\/\/example\.test\/notes\/boost\/\): Boost is a thing\. \(concept, seed\)/,
  );
  assert.ok(text.indexOf('## Concepts') < text.indexOf('## Protocols'));
  // An unknown type is listed, not lost.
  assert.match(text, /## Other notes\n\n- \[Odd\]/);
});

test('the API section appears only when the transcripts are built', () => {
  assert.doesNotMatch(renderLlmsTxt({ ...site, pages: [], transcripts: null }), /api\/search/);
  const text = renderLlmsTxt({ ...site, pages: [], transcripts: { coverage: { episodes: 12 } } });
  assert.match(text, /https:\/\/example\.test\/api\/search\/\?q=/);
  assert.match(text, /machine captions of 12 episodes/);
  // The cue link opens the newest episode that has a transcript file.
  const skip = renderLlmsTxt({
    ...site,
    pages: [],
    transcripts: { coverage: { episodes: 12, newest: 12, stubs: [12], duplicates: [11] } },
  });
  assert.match(skip, /\/api\/search\/\?e=10&cues=0-40\)/);
});

test('optional parts leave no run of blank lines', () => {
  for (const transcripts of [null, { coverage: { episodes: 3, newest: 3 } }]) {
    for (const pages of [[], [{ path: '/', title: 'Home', about: 'home.' }]]) {
      assert.doesNotMatch(renderLlmsTxt({ ...site, pages, transcripts }), /\n\n\n/);
    }
  }
});

test('a wikilink becomes a link to a written note and plain text for a stub', () => {
  assert.equal(
    readableMarkdown('See [[Keysend]] and [[Unwritten Thing|a stub]] and [[Keysend#How it works|how]].', resolveLink, BASE),
    'See [Keysend](https://example.test/notes/keysend/) and a stub and [how](https://example.test/notes/keysend/).',
  );
});

test('llms-full.txt gives each note its URL, type and status', () => {
  const text = renderLlmsFull({ ...site, resolveLink });
  assert.match(text, /<!-- https:\/\/example\.test\/notes\/boost\/ \| type: concept \| status: seed -->\n\n# Boost/);
  assert.match(text, /A boost pays over \[Keysend\]\(https:\/\/example\.test\/notes\/keysend\/\), not a stub\./);
});
