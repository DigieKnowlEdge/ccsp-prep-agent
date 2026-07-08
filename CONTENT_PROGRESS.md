# Content progress

Target: a CAT-drawable question bank large enough to support 20+ full-length
(150-item) adaptive sessions without noticeable repetition, plus a flashcard
deck covering every subtopic in all 6 domains. That's roughly **3,000
question-equivalents** at full scale — this is tracked as an ongoing build,
not a one-shot generation.

## Batch log

| Batch | Date | Questions added | Flashcards added | Running total (Q / FC) | Notes |
|---|---|---|---|---|---|
| 1 (seed) | 2026-07-08 | 117 | 88 | 117 / 88 | First pass, all 6 domains, counts roughly proportional to official domain weights (D2 heaviest at 20%). Built against the **current (pre Aug-1-2026) CCSP outline** per user's "not scheduled yet" answer — see note below. |
| 2 (gap-fill) | 2026-07-08 | 19 | 19 | 136 / 107 | Cross-checked batch 1's subtopic coverage against the table of contents of the user-supplied *ISC2 CCSP Official Study Guide, 3rd Edition* (Chapple & Seidl, Wiley/Sybex 2023) and closed the gaps it surfaced: Zero Trust, secrets management, sandboxing, hashing, certificate authorities/PKI, honeypots, bastion hosts, IDS vs. IPS, build-vs-buy, cloud bursting, problem/release/CSI (ITSM), and named US/international law & standards (HIPAA/HITECH, GLBA, SOX, ISO/IEC 27018, tort/negligence, contract exit strategy). See "Source verification" below for how this was done without reproducing the book's text. |

## Per-domain running counts

| Domain | Weight | Questions | Flashcards |
|---|---|---|---|
| D1 — Cloud Concepts, Architecture and Design | 17% | 21 | 16 |
| D2 — Cloud Data Security | 20% | 26 | 18 |
| D3 — Cloud Platform and Infrastructure Security | 17% | 24 | 19 |
| D4 — Cloud Application Security | 17% | 23 | 18 |
| D5 — Cloud Security Operations | 16% | 21 | 17 |
| D6 — Legal, Risk and Compliance | 13% | 21 | 19 |

## Source verification (batch 2)

The user supplied a zipped PDF of the **ISC2 CCSP Certified Cloud Security
Professional Official Study Guide, 3rd Edition** (Mike Chapple & David
Seidl, published by John Wiley & Sons / Sybex, 2023, ISBN
978-1-119-90937-8) — a purchased, copyrighted textbook whose copyright page
explicitly prohibits reproduction "in any form or by any means... without
either the prior written permission of the Publisher." That constrains how
it could be used here:

- **Used for**: extracting the chapter/section table of contents (10
  chapters, purely structural/factual) and cross-referencing it against the
  subtopics already tagged in `data.js`, to find topics the seed bank hadn't
  covered yet. See `docs/study-guide-crosswalk.md` for that chapter-to-app
  mapping.
- **Not used for**: copying any body text, explanations, or the book's own
  end-of-chapter review questions. Every question and flashcard in batch 2
  is original — written from general CCSP/CBK knowledge to close the
  identified gaps, not transcribed or paraphrased line-by-line from the PDF.
- The PDF itself was **not** added to this repository or the hosted
  Artifact; it stays local to where the user uploaded it.

If you want deeper cross-referencing later (e.g., checking specific answer
explanations against the book's wording for accuracy), that's fine to do
interactively, but bulk extraction of body text into `data.js` should still
be avoided for the same copyright reason.

## Why this shape

The real CCSP exam draws adaptively from one large item pool per domain
rather than shipping 20 static, non-overlapping 150-question tests. This app
mirrors that: `buildSession(length)` in `app.js` samples from the shared bank
using the official domain weights and a simplified difficulty-adaptive
selector. Growing the **bank**, not authoring more static "sets", is what
increases effective exam variety — so future batches should add tagged
questions/flashcards directly into `data.js`, not new files.

## Expansion plan for the 30-day sprint

- Keep the weighting proportional to domain weight as the bank grows (D2
  gets the largest share, D6 the smallest).
- Prioritize whichever domains the in-app dashboard flags as weakest once
  real practice data exists.
- Aim for roughly 100-150 net new questions per session/day until the bank
  comfortably supports full 150-item sessions with minimal repeats within a
  single sitting (roughly 600-900 questions is enough for that; 3,000 is the
  stretch target for near-zero repetition across many full sittings).
- Add flashcards alongside new question subtopics so every tested concept
  also has a corresponding recall card.

## ⚠️ Aug 1, 2026 outline change

ISC2 is publishing a refreshed CCSP exam outline effective **August 1,
2026**, adding AI/ML security content across all six domains (e.g., a new
"Comprehend AI/ML" section in Domain 1, "AI/ML data protection" in Domain 2).
Batch 1 was built against the **current outline**. If the real exam date
ends up landing on/after Aug 1, 2026, a follow-up content batch should add an
`ai-ml` subtopic tag to each affected domain — the schema (`sub` field)
already supports this without any structural changes.

## How to add content

Append objects to the `questions` or `flashcards` arrays in `data.js`,
following the existing shape (`id`, `domain`, `sub`, `diff` for questions,
`front`/`back` for flashcards). IDs should follow the `<domain>-q##` /
`<domain>-f##` convention, continuing the numbering already used in that
domain. After editing, sanity-check with:

```bash
node -e "
const vm = require('vm'); const fs = require('fs');
const sandbox = { window: {} }; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('data.js','utf8'), sandbox);
const d = sandbox.window.CCSP_DATA;
console.log('questions', d.questions.length, 'flashcards', d.flashcards.length);
"
```
