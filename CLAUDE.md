# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`pc20-wiki` is a public reference for **Podcasting 2.0** — the namespace, the payments, and
the plumbing underneath — built as a static site from the *PC 2.0 hivemind* Obsidian vault.
Live at **https://pc20-wiki.vercel.app**; the repo is public and Vercel builds `main` on
every push, and no other branch (`vercel.json` `git.deploymentEnabled`; Chad, 2026-12-13: Vercel
only hosts). A PR gets no preview; `.github/workflows/build.yml` runs `npm test` and `npm run build`
on it. One branch's preview: add `"<branch>": true` on that branch only. Undo: delete the `git` block.

A hand-rolled static site generator: ~3,100 lines of plain ESM Node scripts, two runtime
dependencies (`js-yaml`, `marked`), no framework and no build step for the client. One
Vercel function, `api/search.js`, serves the transcript search; everything else is static. 60 notes
today. `README.md` is written for the human and is unusually complete — read it first; this
file covers what a session working on the *code* needs and would otherwise get wrong.

The site is four things layered:

1. **The wiki** — notes, wikilinks, backlinks, stub pages, a link graph, client-side search.
2. **Episode mentions** — each note lists the episodes of the show that discussed its subject
   (`data/mentions.json`, generated from three sibling repos plus the show's captions).
3. **The timeline** — `/timeline/` publishes the show's curated history era by era
   (`data/timeline.json`, from `pc20-timeline`).
4. **Transcript search** — `/transcripts/` searches every caption cue of every episode
   through `api/search.js` (`data/transcripts/`, from the caption cache).

## Commands

```sh
npm run build            # compile content/ → public/. This is what deploys.
npm run build:strict     # warnings fatal (same as lint:notes)
npm test                 # node --test — 314 tests, ~5s
npm run serve            # http://127.0.0.1:8088
npm run check:browser    # headless Chrome against the built site
npm run sync             # mirror the vault into content/ (needs the vault)
npm run update:apps      # data/apps.json   ← Podcast Index apps directory (network)
npm run update:mentions  # data/mentions.json ← the sibling repos
npm run update:timeline  # data/timeline.json ← pc20-timeline's milestones
npm run update:transcripts # data/transcripts/ ← captions/ (the search corpus)
npm run fetch:captions   # captions/ ← the show's SRTs, + pc20-archive's for the gaps (network, gitignored, ~42 MB)
```

`node --test` must be bare — `node --test test/` fails to resolve modules.

## Sibling repos

Read-only sources, all expected at `../`. None of them is needed to `build` or `test`; they
are needed only to regenerate.

| Repo | What this takes from it |
|---|---|
| `pc20-archive` | 2,631 chapter titles with timestamps (eps 12, 23, 68–145) and 100 episodes of show notes (E1–100) |
| `pc20-timeline` | 204 curated milestones, the era/kind/tag vocabulary in `content/eras.yml`, and `data/episodes.json` (E1–E272 on 2026-09-26; refreshed Fridays by `refresh-episodes.sh`) |
| `pc20-clips` | `pc2-clip-checklist.md` (65 flagged moments after dedupe) — and the matching algorithm, ported from `app/search.py` |

## Architecture

### Content is a mirror, not the source

`content/` is a one-way copy of an iCloud Obsidian vault, produced by `npm run sync` and
committed because Vercel has no iCloud. **Never edit `content/` directly** — the next sync
destroys it. Note title = filename = H1 = the wikilink target; slug is `slugify(title)`.

Some of a note does not publish: `dropSections` in `wiki-lib.mjs` drops `## Open questions`
(36 notes today) on the way in, so it lives in Obsidian and never renders, gets outlined or
gets indexed. `loadNotes` therefore carries two bodies — `note.body`, the vault's, which
`buildGraph` and `validateNote` read, and `note.published`, which `render.mjs` and the search
index read. **Keep the graph on the raw body**: three notes reach `Custody` and `NIP-46` only
from an open question, and stripping first would delete those edges silently.

A launchd agent on the author's Mac watches the vault and runs sync → build → commit → push
to `main` with no review step. Consequences worth holding in mind: a note is published about
a minute after it is saved, and **the agent never runs the generators**, so generated data
goes stale silently unless something warns (see *Staleness*).

The push is `scripts/publish-push.sh`. A PR merged on GitHub leaves this checkout behind, and
a plain push is then refused on every run: from 2026-10-23 to 2026-10-30 every publish
committed and none reached the site, while the log said only "push failed". So it fetches
first and rebases the new commit onto `origin/main`. A conflict, or uncommitted changes in the
checkout, leaves the commit local and logs why. The fetch and the push each run under a 120 s
`perl alarm` limit, because `auto-publish.sh` holds its lock while they run.

### Modules

| File | Role |
|---|---|
| `scripts/wiki-lib.mjs` | frontmatter, slugs, wikilinks, the graph, `validateNote`, `adoption` |
| `scripts/render.mjs` | every page, as template literals. No template engine |
| `scripts/build.mjs` | orchestration: load → validate → render → search index → sitemap → llms.txt |
| `scripts/llms-lib.mjs` | `/llms.txt` and `/llms-full.txt` for AI assistants (llmstxt.org), built from the notes — see *llms.txt* |
| `scripts/sync-lib.mjs` / `sync.mjs` | the vault mirror: allowlist, drift, deletions |
| `scripts/source-lib.mjs` | shared by both generators: overridable paths, provenance, missing-source policy |
| `scripts/mentions-lib.mjs` | the matching rules — the risky part of this repo |
| `scripts/captions-lib.mjs` | the transcript tier: SRT → cues, dwell, lift, the four gates |
| `scripts/fetch-captions.mjs` | fills `captions/` from the server and `captions/archive/` from pc20-archive. The only script here that uses the network |
| `scripts/user-agent.mjs` | `USER_AGENT`, `pc20-wiki/<package.json version> (+https://pc20-wiki.vercel.app/)`: every `fetch()` to another host sends it (`fetch-captions.mjs`, `update-apps.mjs`; `test/user-agent.test.mjs` checks both). Bump `version` to change it; do not add a second string |
| `scripts/update-mentions.mjs` | CLI: five sources → `data/mentions.json` |
| `scripts/timeline-lib.mjs` | eras, date placement, entry → note linking |
| `scripts/update-timeline.mjs` | CLI: milestones → `data/timeline.json` |
| `scripts/transcripts-lib.mjs` | the transcript search: corpus format, index, matching, snippets |
| `scripts/update-transcripts.mjs` | CLI: `captions/` → `data/transcripts/` |
| `api/search.js` | the Vercel function — loads the corpus once, answers `GET /api/search/?q=&e=&from=` and `?e=&cues=` |
| `public/assets/transcripts.js` | the `/transcripts/` page: debounced queries, grouped rows, show-more paging, rows that open into their passage, `?q=` in the address |
| `scripts/browser-check.mjs` | drives the real built site over CDP |

`*-lib.mjs` files are pure functions over strings and plain objects — no filesystem — so
every rule has a test naming the behaviour. Keep it that way; it is what makes the matching
rules testable at all.

### Generated but committed

`data/apps.json`, `data/mentions.json` (123 KB), `data/timeline.json` (92 KB), and
`data/transcripts/` (25 MB, one file per episode — see *Transcript search*). All four are
regenerated and committed, because the Vercel builder has neither the sibling
checkouts nor a guarantee of network access. A wiki that silently lost its episode citations
on deploy would be worse than one that never had them.

Each is **optional at build time**: ENOENT is a warning, not an error, and the site builds
without it. Adding a fourth follows the same shape.

**Both generators must be deterministic** — same inputs, byte-identical output. Everything is
sorted explicitly for this reason. `--dry-run` on either is the guard; it should report
"no change" immediately after a real run.

**Keep both diffs comparing whole records.** They did not. The timeline's compared title and
episode, the mentions' compared list lengths, and a run that dropped 34 milestone bodies
reported "no change" — a guard that cannot see the loss it exists to catch is worse than
none, because it is believed. Both rules now live in the `*-lib.mjs` files with tests naming
that failure. Narrowing either one re-opens it.

A real run writes nothing when nothing moved: `writeGenerated` in `source-lib.mjs` keeps the
previous `generated` date rather than stamping today's, so the launchd agent does not commit
a one-line diff every day. `generated` therefore means "the day this data last changed".

## The matching rules (`mentions-lib.mjs`)

This is where the repo is easiest to break subtly. Every rule below was measured against the
real archive, and the numbers are the argument.

### `squash()` and the five-character threshold

`squash()` reduces text to lowercase letters and digits — ported from
`pc20-clips/app/search.py:_squash`. It exists because the show's own text does not agree with
itself: `PodcastIndex.org` / `Podcast Index`, `Boostagrams` / `Boostagram`, `value4value` /
`Value 4 Value`, `pod ping` / `podping`.

Squashing is applied **only when the search form is 5+ squashed characters**; shorter forms
match on word boundaries instead (`SQUASH_MIN`). Without that threshold:

- `Tor` matched ~80 moments and **every one was false** — "Podfather **stor**y time", "Art
  Gener**ator** Splits", "Weathering the **stor**m"
- `NIP` matched six, all false — "mi**nip**ub", "ma**nip**ulation", "a**NIP**hone"

while `RSS`, `Sats`, `LND` and `LNURL` match identically under either rule. The cost of
squashing is concentrated entirely in short forms, where it is total; the gains are all at
ten characters or more. **Do not lower this threshold**, and if you raise it, re-check that
`Boost` (5) still matches "Boostagrams".

### Where aliases live

A note's search forms are its **title + `aliases:` from the vault frontmatter +
`EXTRA_ALIASES`**.

`aliases:` in the vault is the real home: Obsidian owns that key and means the same thing by
it, an alias is a property of the concept, and `sync-lib.mjs` copies note bytes verbatim so
it survives. `validateNote` requires it to be a list of non-empty strings — a typo there would
otherwise cost a note its citations in silence.

`EXTRA_ALIASES` in `mentions-lib.mjs` is the bootstrap and escape hatch, not the default.
**Never add aliases by editing `content/`** — sync will delete them.

Aliases matter more than they look: `Podcast Namespace` matched **zero** moments until
`namespace` was added, because nobody on the show says "Podcast Namespace".

### Two deny mechanisms, for two different problems

1. **Frequency-derived** (`denyForms`, `DENY_EPISODE_THRESHOLD = 4`): any text appearing in
   four or more distinct episodes is furniture. Derived rather than hand-listed because the
   real boilerplate is not guessable — it currently derives 74 forms, including
   `Show Notes` ×97, `Download the mp3` ×81, `Preservepodcasting.com` ×62 and the weekly
   app-list block that would otherwise have handed the Podverse note 22 episodes' worth of
   mentions that are really a footer link. It self-maintains as episodes are added.
2. **Structural** (`STRUCTURAL_BOILERPLATE`): the feed's own template lines — `Podcasting 2.0
   for <date> Episode N: <title>` and `Adam & Dave discuss the week's developments…`. Each
   instance carries a different date and title, so **no frequency count can ever catch them**.
   Left in, they were 144 of 914 mentions, and the Podcasting 2.0 note was 100 copies of its
   own feed header.

`EXTRA_DENY` is the third, per-note and hand-written, for things only reading the report
finds — hosting companies that share a name with a protocol (`RSS.com`, `RSS Blue`).

**`denied()` must be applied by every matcher.** `notesForEntry` in `timeline-lib.mjs`
originally was not, and produced five RSS links on the timeline that were all RSS Blue.

### The report is the quality gate, not the tests

```sh
node scripts/update-mentions.mjs --report            # every matched moment, grouped by note
node scripts/update-mentions.mjs --report --only rss
```

Matching thousands of hand-written labels against 60 titles goes wrong in ways only reading
the output catches. The tests pin the cases already found; the report finds the next one.
Run it and read it after any change to the rules, then tune `EXTRA_DENY` or vault aliases.

Current output (2026-09-26, captions to E272): **951 mentions across 45 of 60 notes and 221
episodes** — 772 curated and **179 from the transcripts**, the second tier described below.

### The transcript tier (`captions-lib.mjs`)

The captions are a **fifth source and a worse one**, and every rule here exists because of
that. A chapter title is somebody deciding "this bit is about X"; a caption line is only
somebody saying the word. Under the plain matching rules above, 481,956 cues from 256
episodes produce roughly **24,000 hits — about 31× the entire curated dataset**, and almost
all of them are worthless. Four gates cut that to 177 on the calibration set (179 on
2026-09-26, with six more episodes; 181 on 2026-09-27, with the 14 from pc20-archive).

**Two cue counts appear below, and they are not a contradiction.** Every calibration number
in this section was measured over **481,956 cues from 256 episodes** — every file that was
not a stub, before the duplicate rule existed. The generator now reads **513,474 cues from
272 episodes** — every episode to E272, on 2026-09-27: the server's four duplicated files (50,
51, 248, 249) and eight stubs are replaced by pc20-archive's Whisper transcripts, two episodes
the server never captioned are added the same way (see *pc20-archive fills the gaps*), and
E267–E272 arrived after the calibration. The
calibration figures stay on the set they were measured over; `data/mentions.json` is the
authority for what is read today.

Read the calibration report before touching any number here:

```sh
node scripts/update-mentions.mjs --report --only relay
```

**Gate 1 — gap only.** A note that already has a curated mention in an episode never
consults the transcript for that episode. The better source is therefore never diluted by
the worse one, and the tier can only ever add coverage.

**Gate 2 — furniture, by frequency and by shape.** `denyForms` runs over cue text exactly as
it runs over chapter titles. It cannot touch the boostagram readout — thirty minutes at the
end of every episode, where every line carries a different amount and a different name, so no
two are the same text. `TRANSCRIPT_BOILERPLATE` catches that by shape instead.

**The 3-digit rule is the blunt one, and it stays.** `/\d{3,}/` drops any cue with a run of
three or more digits, which would also drop a line naming TLV record `7629169` or a port —
the exact kind of fact this wiki is for. Measured across the full **481,956**-cue set: **12,187**
carry such a run (2.53%), and **766** of those both match a note and are not obviously a
payment being read aloud. Every one of the 766 belongs to one of the twelve **best**-covered
notes — Podcasting 2.0 246, Boost 171, Bitcoin 82, Podverse 66, Podcast Index 46, Value 4
Value 27, then Splits, Chapters, RSS, Enclosure, Podcast Namespace, Transcripts. **Not one
thin note appears in that list**, and many of the 766 are the show's spoken intro, which the
second pattern catches anyway. So the rule's whole cost lands where citations are already
plentiful and gate 4 caps them regardless, and is **zero** where coverage was the point.
**Do not loosen it.**

**Gate 3 — dwell. `DWELL_FLOOR = 2` hits inside `DWELL_WINDOW = 300` seconds.** This stops a
single passing mention and **nothing else**. It does *not* stop rapid repetition: cues are
about four seconds apart, so three consecutive "boost"s sit well inside a 300-second window
and clear a floor of 2 comfortably. Separating a habit from a segment is gate 4's job.

The floor was tried at 3, 4 and 5 against the whole archive. **3 costs four notes their only
citation — BoostCLI, NIP, Payment Channel, StartOS — and every one of those citations is
true**: NIP's is "Look at your nip 50 sevens" (NIP-57), which is also the answer to whether
`SQUASH_MIN`'s old enemy came back. It did not; NIP gained exactly one transcript mention in
the whole run and it is correct. A floor that deletes the feature's entire purpose to tidy
notes that already have twenty citations is the wrong trade. **It stays at 2.**

**Gate 4 — lift, then rank and cap. `LIFT_MIN = 1`, `TRANSCRIPT_EPISODE_CAP = 6`.** Lift is
a *filter*: a note keeps only the episodes where its hit count is at least `LIFT_MIN` times
its own mean over the episodes that cleared the dwell floor. Because max ≥ mean always, lift
can never empty a note, and where counts tie — which a floor of 2 makes the ordinary outcome
— it does nothing at all and the cap decides alone. Ties go to the **newer** episode, because
E146 onward is what nothing else cites.

Raising lift to 1.5 costs ten notes their only citation, including `Reverse Proxy`, whose one
line — "reverse proxy on it to basically proxy those WebSocket from Dobby" — is the case the
design named as the feature working. **It stays at 1.** The cap governs the *data*, not just
the page, because 819 note-episode pairs clear lift and an uncapped file helps nobody; the
page shows 4 (`MENTION_TRANSCRIPT_CAP`), so 6 in the data leaves "and N more episodes"
something true to say. Reading all 41 notes at the cap, **none is flooded** — the sixth
citation is still a real one, e.g. Boost E183 "a boost UU ID. Yeah, as an optional value on
the TLV". **It stays at 6.**

**`Sats` is the weakest note that survives the gates, and it was left that way knowingly.**
Its six transcript lines are the show using the word rather than discussing it — E201 36:46
"sats in there so I can, so I" is the clearest example. Nothing was moved for it because
every lever that would reach it is blunt: a higher floor or a tighter lift cutoff deletes a
thin note's *only* true citation long before it touches `Sats`, which already carries 18
curated mentions that gate 1 protects. If it ever reads badly on the page, the lever is
`EXTRA_DENY`, per-note and hand-written — the same remedy as `RSS Blue`, and for the same
reason: a per-note problem needs a per-note rule, not a global threshold.

**Two senses of one word is the failure mode left, and `EXTRA_DENY` is the only lever for
it.** `Relay` E264 is forty seconds of Adam wiring a garage door — five hits in one window,
the densest Relay passage in the entire run. No floor and no lift cutoff can reach a passage
that dense. Three phrases (`micro switch`, `relay was activated`, `relay is deactivated`)
remove it, and the note keeps its Nostr citations. Same shape as `RSS Blue` above.

**The server serves one transcript at two URLs.** `PC20-50`/`PC20-51` and
`PC20-248`/`PC20-249` are byte-identical pairs — confirmed against the origin, not a fetch
bug. One of each pair is not that episode's transcript and **nothing in the file says which**,
so `collectCaptions` drops both copies and names them, the same treatment a stub gets. Left
in, `Sats` and `StartOS` each cited the same words at the same timestamp under two
consecutive episodes. The spoken intro looks like an arbiter and is not: six of 258 files
name an episode in their opening cues that differs from the file name, and only those two are
real — the other four are the transcriber splitting a number, as in E152's "episode 150 to
drop the talk".

**pc20-archive fills the gaps, and only the gaps.** Since 2026-09-27 the sibling repo publishes
Whisper transcripts (large-v3-turbo, see its `captions/README.md`) for the 14 episodes the
server has none for: the eight stubs (22, 46, 86, 204, 222, 226, 228, 256), both halves of each
pair (50, 51, 248, 249) and the two never published (10, 244). They are on GitHub Pages at
`https://chadfarrow.github.io/pc20-archive/captions/`, under the server's own file names.
`fetch-captions.mjs` asks there for each gap and keeps the copy in `captions/archive/`, leaving
the server's file where it is; `collectCaptions(files, archive)` reads an archive file only for
an episode whose server file is a stub, a duplicate or absent, and lists it on `archived`. So a
stub the server finishes wins again on the next run, and nothing keeps a list of the 14. A
duplicate is judged on the server's files alone — filling one half of a pair must not turn the
other half into a unique, trusted file. Matching each against a transcript of both episodes'
audio settled the pairs (the file is E51's and E248's), but the rule never needed that.
Whisper writes "boost-agrams", which the server never does, so `TRANSCRIPT_BOILERPLATE`
allows a hyphen: without it `Boostagram` took its first transcript citation, from E222.

### Coverage is the ceiling, not vocabulary

This held for the curated sources and the transcripts moved it, but only so far. 23 notes had
no mentions; probing all of them turned up exactly one recoverable by alias (StartOS ←
`start9`), because chapter titles stop at **E145** and show notes at **E100** and most of
those tools came up after that. The transcripts reach E272, which is why 42 notes now carry
one and **41 episodes are cited by nothing else** (2026-09-26). **11 of the 56 matchable notes
still have nothing** — Lightning.Pub, RaspiBlitz, extractlv, NIP-46 and the rest are simply not in any
source. Do not go hunting for more aliases expecting a yield.

## The timeline

`/timeline/` renders `data/timeline.json`: 204 milestones, oldest first, grouped into the 9
eras that have entries, with an era index at the top. 117 link to a note; 69 carry a body.

**The entries are primary evidence.** They came from someone relistening to the whole run
from E1 and marking what mattered — not from compiling feeds. A milestone title therefore
**outranks any chapter title annotating it**: the 69 bodies are written from chapter titles
and show notes, so a body adds context and must never correct the entry.

**Coverage is uneven on purpose.** About 0.5 entries per episode across 2020–22 against 1.2
across 2023–24, because that early relisten skipped a great deal that had already been
overtaken by the time it was heard again. A thin era means "less was still standing", never
"less happened". **Do not try to even it out by inferring entries from chapter titles.**

Placement is by **date**, not episode range — the last era whose `start` is on or before the
entry's date — which is what makes the eras gapless. An entry that cannot be dated is dropped
and named on stderr rather than guessed at.

**The milestone text lives in `pc20-timeline`, not here.** `data/timeline.json` is generated
from those files, so a body that exists only in the generated copy is one regeneration away
from deletion — and `--dry-run` will not warn you, unless the comparison stays as wide as it
now is. If a body has to be recovered from `data/timeline.json`, it goes back into the
milestone file; the entry's `id` is that file's name.

Only the seeded `TODO: add context for this milestone` line is dropped at generation, not the
whole body: nine milestones write which episodes of the relisten the entry spans underneath
it, and dropping the body wholesale deleted that. 135 milestones still have nothing but the
seed. Most of them cannot be written from the archive at all — chapter titles stop at E145
and show notes at E100, so 117 of them sit outside both sources, and of the 53 that were in
range, 24 were probed and had nothing worth adding.

**Ordering differs from the mentions section on purpose.** The timeline is oldest-first
because it is a history; a note's mentions are newest-first because that list is capped
(8 episodes × 3 moments) and the recent end is the useful slice.

## Client-side search

The whole index ships as `public/data/search-index.json` (107 KB) and is scored in the
browser — no library, no server. Lazily fetched on first focus. Scoring ladder in
`public/assets/site.js`:

```
title === term      100
title.startsWith     60
title.includes       40
tags.includes        25
headings.includes    18
text.includes         6
moments.includes      4   ← mention text, squashed
```

Any term scoring 0 zeroes the note, so extra words narrow rather than broaden.

**Mention text is deliberately the bottom rung.** It is the show's vocabulary, not the wiki's;
ranked higher, a common word like "fountain" or "alby" would flood an eight-row dropdown.
Ranked here it only ever adds notes that would otherwise return nothing — `steno` now reaches
Transcripts, `hypercatcher` reaches Chapters.

`squash()` is applied **only** to the `moments` comparison. Squashing the other fields would
silently re-rank every existing result to fix a problem only the show's own text has.

`.search__eps` (the "27 episodes" count) is a **sibling** of `.search__title`, never inside
it — `browser-check.mjs` asserts on that element's exact text.

## Transcript search

`/transcripts/` and `api/search.js`, with the rules in `transcripts-lib.mjs`. The header
search in `site.js` cannot do this job: its index ships to the browser, and the transcripts
are 27 MB across 482,049 cues. So a function holds them in memory and answers each query.

**Measured on the full corpus (M4):** load 0.4–0.5 s, heap ~90 MB after GC; a query 5–15 ms,
and "the" — 130,323 whole-word hits — 40 ms. At that size an inverted index buys nothing,
the same conclusion `pc20-clips/app/search.py` reached.

**The matching is the mentions' matching, not a new one.** `squash()` and `SQUASH_MIN` come
from `mentions-lib.mjs`: five squashed characters or more match squashed, over a haystack
with no separators, so "pod ping" and a phrase straddling a caption break both match;
shorter queries match whole words over the cue text, so `tor` does not find "story". A
match that runs from one episode's last cue into the next episode's first is dropped.

**One rule the mentions do not have: a squashed match that crosses a word break must join
whole words** (`holdsAsWords`). It must start where a word starts, and end where a word ends
or before an ending (`s`, `es`, `d`, `ed`, `er`, `ers`, `ing`, `ings`) shorter than the part
of the word matched. Inside one written word, a match still always holds. Without the rule,
"nostr" found "no straight", "Beano street" and "Dawn Ostroff" — 29 false cues of 382 — and
"there" found "the reason" and "right here" in 4,432 cues. The prefix match inside a word
must stay: the captions write Nostr as "nostra", "nostre" or "nostril" 289 times and as
"nostr" 59 times. (They also write "noster" 423 times, which no squashed match of "nostr"
can find.) The cost, measured: "Podcasting 2.0" written with a digit straight after
it (12 of 2,674 cues). The mentions do not need the rule, because their dwell and lift gates
drop a lone stray hit; `data/mentions.json` held none of these. The highlight ranges use the
same rule, so a snippet never marks a match the search did not count.

**Limits that keep the load bounded:** a query needs 3 squashed characters and is cut to
100; the first answer is the newest 100 rows (500 inside one episode), with a count for
every episode so the page can say "802 matches in 156 episodes" and offer each; the page
waits 400 ms after typing and aborts a query that a newer one replaced; responses carry
`s-maxage=86400`. `episodes` counts every hit regardless of the cap and the episode filter.

**Every match is reachable, a page at a time.** `from=<row>` skips that many rows of the
same order and returns the next `TRANSCRIPT_MORE_CAP` (500); `truncated` says whether more
remain. The page's `.tsearch__next` button at the end of the list asks for them and appends —
a page can end partway through an episode, so `append()` continues that episode's group
rather than opening a second heading, and drops an episode's "Show all" once it is complete.
Loading everything at once was the rejected design: "the" is 130,323 rows, 26 MB of JSON.
The button is `tsearch__next`, not `tsearch__more`, because `browser-check` clicks the first
`.tsearch__more` and expects a per-episode button.

**A row opens into the passage around it.** A click anywhere in a row but its timestamp
(or Enter on its focused text) asks the same function for that episode's cues by place —
`?e=<episode>&cues=<from>-<to>&q=` — and shows about 40 s each side, with "Earlier" and
"Later" for 24 cues (~80 s) more. Each search row carries `n`, its cue's place in the
episode (`index.bounds` gives each episode's range), because `t` cannot: two cues can start
in the same second. `transcriptContext` clamps to the episode, so a request can never read
into the next one, caps the span at `TRANSCRIPT_CONTEXT_MAX` (100), and marks the query over
the joined lines before splitting each range, so a match on a caption break is marked in both
halves. The page, not the function, joins the cues into paragraphs (a sentence end breaks one
after 3 cues, and 8 is the limit — 90% of the show's sentences fit): it regroups every loaded
cue after each step, so no seam shows where two answers meet. "Earlier" measures the passage
before and after and scrolls by the difference, so new text appears under the button pressed;
`overflow-anchor: none` keeps the browser from adjusting as well.

**The corpus.** `data/transcripts/NNN.txt`, `seconds<TAB>text` per cue, plus `index.json`
(episode facts; `archived`, the episodes read from pc20-archive, which the page names with a
link; stubs, duplicates, and `unpublished` — episodes with no caption file at
all). One file per episode so git stores each transcript once; a single compressed file
would be a new 10 MB blob every week. `vercel.json`'s `includeFiles` puts it in the
function — **a `readdir` is invisible to Vercel's file tracing**, so without that line the
function deploys with no corpus. `update-transcripts.mjs` removes an episode's file only
when it has become a stub, duplicate or collision; an episode merely absent from the cache
keeps its committed text, so a half-filled cache cannot delete from the live search.

**A timestamp plays in the page.** `transcripts.js` intercepts a plain click on a
`.tsearch__at` link and plays it in one shared `<audio>` docked at the bottom (`.tplayer`,
built on first use), seeking once `loadedmetadata` fires for a new file — a seek before that
is lost. `play()` is called inside the click so browsers count it as the reader's gesture.
The link stays a real `href` to `<mp3>#t=<s>`: a modified click (new tab) and a page with no
JavaScript still get the file. It depends on `files.curry.com` answering range requests
(`206`), which it does; `browser-check` asserts the seek lands on the clicked second.

**Caption text reaches the page only through `textContent`.** It contains `<`, `&` and
quotes; the API returns it raw on purpose (a test pins that), and escaping twice would show
"&lt;".

**On a phone the nav link is hidden.** A fourth masthead link squeezed the header search to
0 px at 390 px — the one-row masthead in the phones block is deliberate, see the comment
there. `.masthead__nav a.masthead__wide` hides it; the header search dropdown's last row,
"Search the transcripts for …", is the way in at every width, and Enter takes it when no
note matched. `browser-check` asserts both the fit and the search box's width.

**Locally, `npm run serve` has no API.** `browser-check.mjs` answers `/api/search` itself by
calling the real `GET` export, so the checks drive the code Vercel runs. For hand testing,
do the same or use `vercel dev`.

## New episodes arrive on their own

`scripts/refresh-episodes.sh`, run Fridays at 22:00 local time by the `com.chadfarrow.pc20-wiki-episodes`
agent (installed with the publish agent by `scripts/install-agent.sh`):

1. rebuilds `pc20-timeline/data/episodes.json` from the live feed, and commits it only when an
   episode line changed — `build-episodes.mjs` restamps `generated` on every run, so a raw
   diff always differs. It pushes only when that commit is the only one ahead of origin, so
   the author's unpushed work is never published by a timer;
2. runs `fetch-captions.mjs`, which asks the show's server for what is missing or a stub, then
   pc20-archive for any episode the server still leaves without a usable transcript.

It never builds or publishes. `auto-publish.sh` runs every generator on every pass, so the
new episode reaches the mentions and the transcript search within 15 minutes of arriving
here. Log: `~/Library/Logs/pc20-wiki-episodes.log`; quiet runs log nothing, but an episode older than
10 days with no usable transcript is named every week (`overdue:`, from `fetch-captions.mjs`). It
can name only what the episode list holds: E279 and E280 were missing from the list itself, because
`pc20-timeline` refused the new file host until 2026-12-22.

**It is separate from `auto-publish.sh` because it uses the network.** It talks to two
remote servers, and either can stall; `auto-publish.sh` holds a lock while it runs, so a stall
inside it would stop notes publishing too. Every step here runs under a `perl alarm` limit
(macOS has no `timeout`), and each caption request has its own 30 s limit.

**Nothing in this repo reads the NAS.** `/Volumes/pc20-archive` is the owner's personal
backup of the show's files, kept by `pc20-archive/sync-nas.mjs` on its own agent. The wiki
used to copy captions from it first; that was removed on 2026-09-26 at the owner's request,
so an unmounted, stale or hung share can never change what the public site publishes. Do not
add a NAS read back as an optimisation — the saving is one request per new episode. The share
now also holds pc20-archive's 14 Whisper transcripts in place of the server's stubs; the wiki
takes the same files from GitHub Pages instead, like everything else, over the network.

## Staleness

The launchd agent now runs both generators on every publish, before the build, so an alias
added in Obsidian reaches the site on the same run. A sibling that is not checked out is
logged and skipped, and the committed data stands. This is why `writeGenerated` in
`source-lib.mjs` keeps the previous `generated` date when nothing else moved — on a timer,
that stamp would otherwise be the only line that ever changed.

The warnings below still matter, because a checkout somewhere else may have no siblings at
all, and because `npm run update:apps` is still run by hand.

`data/mentions.json` records a `notes` fingerprint of the forms each note was matched on, and
`build.mjs` warns in both directions: when a note's current forms differ from the recorded
ones, and when a matchable note has no record at all. Both are warnings, so `build:strict`
fails on them — which is the point.

**The captions have no git revision to record, and what stands in for one is weaker than it
looks.** Their provenance entry holds the usable episode count, the newest episode, the stub
list, the duplicate list, the `archived` list and `records` — a **cue count, not a content hash**. That catches a
cache that is short, stale at the top end, or has gained stubs. It does not catch an episode
re-transcribed in place with the same number of cues. `npm run fetch:captions --force` is the
only way to be certain of that case; a hash over the cue text is the fix if it ever matters.

A **stub heals on an ordinary run**, so `--force` is not needed for one. `fetch-captions.mjs`
reads each file before it decides to skip it, and a file holding fewer than `CAPTION_MIN_CUES`
cues counts as absent. The cost is one read per episode and one request per stub. Before this,
an existence test skipped a stub for ever, and eight episodes stayed out of the cache no matter
how often the fetcher ran.

## llms.txt

The build writes `public/llms.txt` and `public/llms-full.txt` (llmstxt.org format) with the sitemap,
and both are git-ignored like `public/index.html`. The note list (title, URL, first sentence, type,
status) and the full text come from the same `notes` the site renders, so a note reaches them on the
next publish and cannot drift. `publish: false` notes never reach `content/`; `publishedNotes` in
`llms-lib.mjs` drops them a second time. The fixed pages come from the `pages` list in `build.mjs`,
the one the sitemap uses.

Two parts are hand-written: the prose in `renderLlmsTxt` and the *Transcript search API* section.
**A change to a public page, a link form or the API's parameters updates `llms-lib.mjs` in the same
PR.** `site.test.mjs` fails when the file names a page or file the build did not make, or misses a
note. It cannot check the API text: read it against `api/search.js`.

## Conventions & gotchas

- **`build.mjs` calls `await main()` at module scope.** It exports `loadNotes`, but importing
  it runs a build. `update-mentions.mjs` reads notes itself for this reason.
- **A new generated output directory needs three edits**, not one: the `rm` cleanup list in
  `build.mjs` (so a rename cannot leave an orphan URL), the `pages` list (the sitemap and llms.txt both read it), and `.gitignore`.
  `public/timeline/` was committed as build output once because the third was missed.
- **`public/` is generated except** `assets/`, `robots.txt` and `sitemap.xml`, which are
  committed. JS and CSS edits are live on refresh; `.mjs` changes need a rebuild.
- **`browser-check` installs a real error hook.** `window.__err` used to be read by the
  "no console errors" check and never set by anything, so that check could not fail. It is
  now set by `Page.addScriptToEvaluateOnNewDocument` before the first navigation.
- **`check:browser` is macOS-first.** `CHROME=<path>` and `CHROME_FLAGS=--no-sandbox` make it
  run in a container. In a sandbox that blocks Google Fonts it still fails the search
  assertions — the page's fetch of the search index stalls behind the blocked font requests,
  and `document.readyState` never leaves `interactive`. **This is not a regression**; confirm
  against a clean `HEAD` worktree before believing otherwise, and drive the page with the
  font `<link>`s stripped to test search behaviour.
- **Milestone and chapter text is external content.** It contains `&`, `<`, `?`, apostrophes
  and emoji. Everything goes through `escapeHtml`, and the timeline's bodies through the same
  `marked` instance as notes, which escapes raw HTML rather than executing it.
- **No escape sentinels in string literals.** A `'\0'` written as a real NUL byte made
  `update-mentions.mjs` binary to `grep` and `git diff`. If a value can be absent, branch on
  it.
- **Tests are plain `node --test`** against `tmp_path`-style temp dirs, no mocking library.
  `site.test.mjs` spawns the real `build.mjs` and asserts against the built HTML; assertions
  are **derived from the data**, never pinned to today's episode numbers, because the archive
  changes. Watch for substring collisions when counting classes — `entry__notes` contains
  `entry__note`.

## Transcripts are a source now, and the raw SRTs are still not in git

They were not, and the section that said so is what the transcript tier replaced.

- **The SRTs are still not in git.** 270 files, **39 MB**, and `captions/` is in
  `.gitignore`. Vercel never sees them. What ships is derived: `data/mentions.json`, and —
  since the transcript search — the cue text itself in `data/transcripts/`. That second one
  was a deliberate change of policy, made by the owner on 2026-09-26: the full text is now
  readable in the public repo. The show serves the same text publicly already.
- **Fetched by a launchd agent now, Fridays at 22:00** — see *New episodes arrive on their own*.
  The show moved its files from `mp3s.nashownotes.com` to `files.curry.com` in December 2026. The
  old host redirects, E1–E278 keep it in their audio links, and E279 on have the new one: do not
  rewrite the old links, and never test an audio link for one host only.
  `npm run fetch:captions` fills the cache from
  `https://files.curry.com/PC20-<NN>-Captions.srt` (single digits zero-padded — `PC20-7`
  is a 404, `PC20-07` is not), skipping what is present **and usable** — a stub is asked for
  again, and the run says how many cleared; `--force` refetches everything. Then it asks
  pc20-archive for every episode still without a usable transcript, into `captions/archive/`
  (see *pc20-archive fills the gaps*). It is the only
  script here that touches the network, and it reads nothing from the NAS (see *New
  episodes arrive on their own*). It asks for episodes up to the newest in
  `pc20-timeline/data/episodes.json`; that was a literal `266` until 2026-09-26, and only a
  copy off the NAS was hiding it — from the server alone, no later episode would ever have
  been fetched. It writes through a temp
  file and a rename, because `auto-publish.sh` reads the cache on its own schedule, and every
  request has a 30 s limit.
- **The generator still reads only files.** `update-mentions.mjs` reads `captions/` exactly
  as it reads the four sibling checkouts, behind `--captions` / `PC20_CAPTIONS`, and fails
  the same way when it is absent. No network, ever.
- **Transcript text stays out of the search index; transcript episodes do not.** `build.mjs`
  builds each note's `moments` (the text a search match is scored against) from mention text
  filtered to exclude source `t`, and builds `episodes` (the count shown beside a result) from
  the full mention list. Moment text is deliberately the bottom rung of the scoring ladder so
  a common word cannot flood the dropdown, and transcript text is the show's vocabulary at its
  noisiest — importing it would roughly double the index and every transcription error with
  it. The episode count carries no such risk, and leaving transcript episodes out of it would
  make a note's page and its own search result disagree — `Tor`'s page says six episodes, so
  search must not say zero. Adding transcript text to `moments` later is easy — the report now
  shows what the text looks like — but it is not in this version.

The prediction that the *shape* of the feature had to change was right, and the four gates in
*The transcript tier* above are that shape. So is the two-tier page cap: the page shows up to
8 curated episodes and then up to 4 transcript ones (`MENTION_EPISODE_CAP` and
`MENTION_TRANSCRIPT_CAP`), because transcript-only episodes are by definition the newest ones
and a single newest-first cap would let the weaker source evict the better one.

**The caps need an escape hatch, and `<details>` is it.** Between the two episode caps and
`MENTION_MOMENT_CAP`, the pages rendered **385 of 949 moments — 41%** — while the heading
above them counted all 949. Boost was the worst: "125 moments across 72 episodes", 15 shown,
then the line "and 60 more episodes, back to E23" and no way to reach any of them. The digest
is still the right default, so it did not change; below it `mentionsSection` now emits the
**complete** list inside a closed `<details>`, and every moment in `data/mentions.json` is
reachable. No script — it opens with JavaScript off. The cost is page weight: Boost went from
13 KB to 45 KB, and all 60 note pages together are 892 KB.

Cap assertions in `test/render.test.mjs` must scope themselves to the digest with `digestOf`.
Against the whole section they now pass trivially, because the expansion contains everything.

`pc20-clips/app/search.py:_squash` was ported and is the reason `squash()` exists. Its
`Index.variants` — which catches the transcriber's mis-hearings, "pod ping" for podping,
"wavelake" for wavlake — was **not**, deliberately. `squash()` already handles "pod ping",
and the report does not show a mis-hearing costing a note a citation. If that changes, this
is where to start.

**It has changed once, and it did not matter.** All 12 matchable notes with no mentions were
searched against the raw cues with every gate off. Ten are absent from the archive under every
spelling tried — the show has never said "RaspiBlitz", "Bitcoin Connect", "NIP-46" or
"extractlv" once. Two match only as false positives that the gates correctly reject:
`Lightning.Pub` on "lightning PUBKEY" and "a real lightning pub", `OnlyBoosts` on the ordinary
phrase "only boosts". (OnlyBoosts has since been named for real: E267 and E272 say
"onlyboosts.social", and it gained its first two citations on 2026-09-26.) The exception is **Podping Gossipwriter**, E251 at 3346s: "this new
gossip writer into the pod ping" is a true mention, and it is invisible twice over — the
title squashes to `podpinggossipwriter` and never meets the split words, and it is a lone hit,
which gate 3 exists to drop. An alias of `Gossipwriter` fixes the first half. Nothing fixes
the second half except `DWELL_FLOOR = 1`, which the gate is there to prevent.
