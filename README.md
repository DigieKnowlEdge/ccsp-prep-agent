# CCSP Prep Agent

A standalone, zero-setup study tool for the ISC2 CCSP exam: flashcards for
learning, adaptive practice exams for exam-level assessment, and a dashboard
that tracks weak/strong areas across your prep sprint.

It is intentionally decoupled from the rest of this repository (no shared
auth, database, or backend) — it's a personal study tool, not an LMS course
module.

## Run it

No build step, no install. Either:

- **Open `index.html` directly** in a browser, or
- Serve the folder statically (recommended, avoids any browser file:// quirks):
  ```bash
  cd ccsp-prep-agent
  python3 -m http.server 8000
  # then open http://localhost:8000
  ```

All progress (flashcard spaced-repetition state, exam attempts, mistake
history) is stored in your browser's `localStorage` — nothing leaves your
machine, nothing is sent to any server.

## What's inside

| File | Purpose |
|---|---|
| `index.html` | App shell (sidebar nav + content area) |
| `styles.css` | Theming (light/dark aware), layout, components |
| `data.js` | The content bank — `window.CCSP_DATA.questions` / `.flashcards` / `.domains` |
| `app.js` | All logic: router, SRS engine, adaptive exam engine, dashboard analytics |
| `CONTENT_PROGRESS.md` | Content batch log and the plan to grow the bank toward full CAT scale |

## Features

- **Flashcards** — simplified SM-2 spaced repetition. Grade yourself Again /
  Hard / Good / Easy; due cards resurface automatically. Filterable by domain.
- **Practice exams** — sessions are built by `buildSession()` in `app.js`,
  which samples from the shared question bank using the *official CCSP
  domain weights* (D2 heaviest at 20%, D6 lightest at 13%, etc.) and a
  simplified difficulty-adaptive selector that nudges toward harder or
  easier items based on your running performance — mirroring the shape of a
  CAT exam (weighted content, adaptive difficulty, no backtracking, timed)
  without claiming to reproduce ISC2's proprietary IRT algorithm.
- **Dashboard** — accuracy by domain and subtopic, weakest/strongest areas,
  a score trend across your last exams, and a sprint-day counter.
- **Mistake review** — every missed question resurfaces with its full
  explanation, so review time targets exactly what you got wrong.

## Honest disclaimers (please read)

- **Scoring is an estimate, not an ISC2 score predictor.** The real CCSP CAT
  exam scores via item response theory against a proprietary, continuously
  calibrated item bank. This app reports a 200–1000 scaled estimate derived
  from your domain-weighted raw accuracy, with 700 shown as the pass line,
  purely as a directional practice signal.
- **The content bank is a growing seed**, not the full 3,000-question target
  discussed for this sprint. See `CONTENT_PROGRESS.md` for exactly how many
  questions/flashcards exist per domain today and the plan to keep expanding
  it. A "Full Practice Exam" today draws from whatever the bank currently
  supports (shown on the exam-setup screen) rather than a hardcoded 150.
- **All content is original**, written to match ISC2 CCSP exam style and the
  official CBK topic structure (cross-checked against the current, pre
  Aug-1-2026 outline) — it is not sourced from, and does not reproduce, any
  real exam item, braindump, or "exam dump."
- **Outline timing**: ISC2 refreshes the CCSP outline on **August 1, 2026**
  (adds AI/ML security content across all six domains). This build targets
  the current outline; see `CONTENT_PROGRESS.md` for how to extend it if
  your actual test date lands after the refresh.
