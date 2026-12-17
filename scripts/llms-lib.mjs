/**
 * /llms.txt and /llms-full.txt — the site described for AI assistants, in the
 * llmstxt.org format: an H1, a blockquote summary, then sections of links.
 *
 * Both files are built from the same notes the site renders, so they cannot
 * drift from it: a note written in the vault reaches them on the next publish,
 * and a renamed note takes its old URL with it. The only hand-written parts are
 * the prose below and the API description; a change to a public page or to the
 * search API's parameters updates them in the same PR.
 *
 * Pure functions over plain objects, no filesystem, like every *-lib.mjs.
 */

import { summarise } from './render.mjs';

/** Section order for the note list. A type not named here lands in "Other notes". */
export const LLMS_SECTIONS = [
  ['moc', 'Maps of content'],
  ['concept', 'Concepts'],
  ['protocol', 'Protocols'],
  ['spec', 'Specifications'],
  ['tool', 'Tools and apps'],
  ['project', 'Projects'],
  ['source', 'Sources'],
  ['person', 'People'],
];

/**
 * What both files may list. `publish: false` notes never reach content/ — sync
 * drops them — so this filter is the second lock, not the first: a note the
 * author held back must not be described to an assistant either.
 */
export function publishedNotes(notes) {
  return notes
    .filter((note) => note.data?.publish !== false)
    .sort((a, b) => a.title.localeCompare(b.title));
}

export const noteUrl = (baseUrl, slug) => `${baseUrl}/notes/${slug}/`;

function noteLine(note, baseUrl) {
  // Longer than a meta description: an assistant reads the whole line, and the
  // 180-character cut stopped four definitions mid-sentence.
  const summary = summarise(note.plain, 320);
  const facts = [note.data.type, note.data.status].filter(Boolean).join(', ');
  return `- [${note.title}](${noteUrl(baseUrl, note.slug)}): ${summary}${facts ? ` (${facts})` : ''}`;
}

/**
 * pages: the fixed pages, `{ path, title, about }`, from the same list the
 * sitemap is written from, so a page the build drops leaves both files at once.
 */
export function renderLlmsTxt({ siteName, tagline, baseUrl, notes, pages, transcripts }) {
  const listed = publishedNotes(notes);
  const groups = new Map();
  for (const note of listed) {
    const known = LLMS_SECTIONS.some(([type]) => type === note.data.type);
    const key = known ? note.data.type : 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(note);
  }

  const sections = [...LLMS_SECTIONS, ['other', 'Other notes']]
    .filter(([type]) => groups.has(type))
    .map(
      ([type, heading]) =>
        `## ${heading}\n\n${groups
          .get(type)
          .map((note) => noteLine(note, baseUrl))
          .join('\n')}`,
    );

  // An episode the cue link can open: the newest one with a transcript file.
  const coverage = transcripts?.coverage;
  const absent = new Set([
    ...(coverage?.stubs ?? []),
    ...(coverage?.duplicates ?? []),
    ...(coverage?.collisions ?? []),
    ...(coverage?.unpublished ?? []),
  ]);
  let sample = coverage?.newest ?? null;
  while (sample !== null && sample > 0 && absent.has(sample)) sample -= 1;

  const api = transcripts
    ? `## Transcript search API

- [Search the transcripts](${baseUrl}/api/search/?q=podping): \`GET /api/search/?q=<words>\` returns JSON and needs no key. The query needs 3 or more letters or digits and is cut at 100 characters. Add \`&e=<episode>\` to search one episode and \`&from=<row>\` for the next page when \`truncated\` is true. Each item of \`results\` has \`e\` (episode), \`t\` (seconds into the audio), \`n\` (the cue's place in the episode), \`x\` (the caption text) and \`ranges\` (the matched characters). \`episodes\` counts the matches in each episode; \`facts\` gives each matched episode's date (\`d\`), title (\`t\`) and audio URL (\`a\`).
${
        sample
          ? `- [Read the captions around a result](${baseUrl}/api/search/?e=${sample}&cues=0-40): \`GET /api/search/?e=<episode>&cues=<from>-<to>\`, where \`<from>\` and \`<to>\` are \`n\` values and \`<to>\` is not included; at most 100 cues. Add \`&q=<words>\` to mark a query in \`ranges\`. \`lines\` holds the cues, each with \`n\`, \`t\`, \`x\` and \`ranges\`.\n`
          : ''
      }`
    : '';

  // Said before the first H2, because an llmstxt.org section holds links only.
  const captions = transcripts
    ? `\nThe transcript search reads machine captions${
        coverage?.episodes ? ` of ${coverage.episodes} episodes` : ''
      }: they record that a word was said, and they mishear names. The notes are the curated source; cite a note over a caption.\n`
    : '';

  // Optional parts leave empty lines behind; one blank line between blocks.
  const text = `# ${siteName}

> ${tagline}

The wiki covers the Podcasting 2.0 namespace tags, Value 4 Value payments over Lightning, Nostr, and the apps and services built on them. It is a static site built from an Obsidian vault, with ${listed.length} notes. A note's status is \`seed\` (an early draft), \`growing\` or \`evergreen\`; read a seed note as a starting point, not as the full story. Many notes end with a Sources section that links the primary documents; prefer those for exact tag names and values.

A note page can also list the episodes of the Podcasting 2.0 podcast that discussed its subject, with a timestamp where one is known.
${captions}
The site is read-only. It has no accounts, no login, no signer and no payments. To act on what a note describes (a boost, a keysend payment, a Nostr event), use the person's own app, and never ask for a private key.

- [All notes as one text file](${baseUrl}/llms-full.txt): the published text of every note, for one read.
- [Source code](https://github.com/ChadFarrow/pc20-wiki): the build scripts and the mirrored notes, MIT licence.

${pages.length ? `## Pages\n\n${pages.map((page) => `- [${page.title}](${baseUrl}${page.path}): ${page.about}`).join('\n')}` : ''}

${sections.join('\n\n')}

${api}
## Optional

- [Sitemap](${baseUrl}/sitemap.xml): the URL of every page and note.
- [Search index](${baseUrl}/data/search-index.json): JSON, one record per note with its title, type, tags, headings, summary and text.
- [Link graph](${baseUrl}/data/graph.json): JSON, every note and every wikilink between notes.
`;
  return text.replace(/\n{3,}/g, '\n\n');
}

const WIKILINK = /\[\[([^\][|#]+)(?:#([^\][|]+))?(?:\|([^\][]+))?\]\]/g;

/**
 * A note's published markdown with each `[[wikilink]]` made readable: a link to
 * the note's URL when the note is written, plain text when it is still a stub.
 */
export function readableMarkdown(markdown, resolveLink, baseUrl) {
  return String(markdown ?? '').replace(WIKILINK, (_, target, heading, alias) => {
    const text = (alias ?? target).trim();
    const link = resolveLink(target.trim());
    return link.stub ? text : `[${text}](${noteUrl(baseUrl, link.slug)})`;
  });
}

export function renderLlmsFull({ siteName, tagline, baseUrl, notes, resolveLink }) {
  const listed = publishedNotes(notes);
  const body = listed
    .map(
      (note) =>
        `<!-- ${noteUrl(baseUrl, note.slug)} | type: ${note.data.type} | status: ${note.data.status} -->\n\n${readableMarkdown(
          note.published,
          resolveLink,
          baseUrl,
        ).trim()}`,
    )
    .join('\n\n---\n\n');

  return `# ${siteName}: all notes

> ${tagline}

${listed.length} notes, in title order. Each note starts with a comment that gives its URL, type and status. The index is ${baseUrl}/llms.txt.

---

${body}
`;
}
