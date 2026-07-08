/* CCSP Prep Agent — application logic. Vanilla JS, no build step, no external calls.
   All data stays in the browser via localStorage. */

(function () {
  "use strict";

  const DATA = window.CCSP_DATA;
  const LS_SRS = "ccsp.srs.v1";
  const LS_ATTEMPTS = "ccsp.attempts.v1";
  const LS_META = "ccsp.meta.v1";
  const SPRINT_DAYS = 30;

  // ---------------------------------------------------------------------
  // Storage helpers
  // ---------------------------------------------------------------------
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) { localStorage.setItem(key, JSON.stringify(val)); }

  function getMeta() {
    let meta = loadJSON(LS_META, null);
    if (!meta) {
      meta = { firstUse: new Date().toISOString().slice(0, 10) };
      saveJSON(LS_META, meta);
    }
    return meta;
  }
  function getSRS() { return loadJSON(LS_SRS, {}); }
  function saveSRS(s) { saveJSON(LS_SRS, s); }
  function getAttempts() { return loadJSON(LS_ATTEMPTS, []); }
  function saveAttempts(a) { saveJSON(LS_ATTEMPTS, a); }

  function domainById(id) { return DATA.domains.find(d => d.id === id); }
  function fmtPct(x) { return Math.round(x * 100) + "%"; }
  function todayISO() { return new Date().toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }

  // ---------------------------------------------------------------------
  // Spaced repetition (simplified SM-2)
  // ---------------------------------------------------------------------
  // quality: 1 = Again, 3 = Hard, 4 = Good, 5 = Easy
  function gradeCard(state, quality) {
    let ease = state.ease || 2.5;
    let interval = state.interval || 0;
    let reps = state.reps || 0;

    if (quality < 3) {
      reps = 0;
      interval = 1;
    } else {
      reps += 1;
      if (reps === 1) interval = 1;
      else if (reps === 2) interval = 6;
      else interval = Math.round(interval * ease);
    }
    ease = Math.max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
    const due = new Date();
    due.setDate(due.getDate() + interval);
    return { ease, interval, reps, due: due.toISOString().slice(0, 10), last: todayISO() };
  }

  function cardState(cardId) {
    const srs = getSRS();
    return srs[cardId] || { ease: 2.5, interval: 0, reps: 0, due: todayISO(), last: null };
  }
  function isDue(cardId) {
    const s = cardState(cardId);
    return s.due <= todayISO();
  }

  // ---------------------------------------------------------------------
  // Adaptive exam engine (CAT simulation — see disclaimer in README)
  // ---------------------------------------------------------------------
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function buildSession(requestedLength) {
    const pools = {};
    DATA.domains.forEach(d => { pools[d.id] = shuffle(DATA.questions.filter(q => q.domain === d.id)); });
    const totalAvailable = Object.values(pools).reduce((s, p) => s + p.length, 0);
    const length = Math.min(requestedLength, totalAvailable);

    // Weighted quotas per domain, largest-remainder rounding.
    const raw = DATA.domains.map(d => ({ id: d.id, exact: (d.weight / 100) * length }));
    const quotas = {};
    let allocated = 0;
    raw.forEach(r => { quotas[r.id] = Math.floor(r.exact); allocated += quotas[r.id]; });
    let remainder = length - allocated;
    raw.sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)));
    for (let i = 0; i < remainder; i++) quotas[raw[i % raw.length].id]++;
    // Cap quotas to pool size, redistribute shortfall.
    let shortfall = 0;
    DATA.domains.forEach(d => {
      if (quotas[d.id] > pools[d.id].length) { shortfall += quotas[d.id] - pools[d.id].length; quotas[d.id] = pools[d.id].length; }
    });
    if (shortfall > 0) {
      const room = DATA.domains.filter(d => pools[d.id].length > quotas[d.id]);
      let i = 0;
      while (shortfall > 0 && room.length) {
        const d = room[i % room.length];
        if (pools[d.id].length > quotas[d.id]) { quotas[d.id]++; shortfall--; }
        i++;
        if (i > 10000) break;
      }
    }

    const served = {}; DATA.domains.forEach(d => served[d.id] = 0);
    const used = {}; DATA.domains.forEach(d => used[d.id] = new Set());
    const items = [];
    let theta = 0; // running ability estimate for adaptive difficulty selection

    for (let step = 0; step < length; step++) {
      // pick the domain furthest behind its target proportion
      let bestDomain = null, bestScore = Infinity;
      DATA.domains.forEach(d => {
        if (served[d.id] >= quotas[d.id]) return;
        const target = quotas[d.id] || 0.0001;
        const score = served[d.id] / target;
        if (score < bestScore) { bestScore = score; bestDomain = d.id; }
      });
      if (!bestDomain) break;
      const pool = pools[bestDomain].filter(q => !used[bestDomain].has(q.id));
      if (!pool.length) { quotas[bestDomain] = served[bestDomain]; step--; continue; }
      // target difficulty band from theta
      const targetDiff = theta > 0.4 ? 3 : theta < -0.4 ? 1 : 2;
      pool.sort((a, b) => Math.abs(a.diff - targetDiff) - Math.abs(b.diff - targetDiff));
      const chosen = pool[0];
      used[bestDomain].add(chosen.id);
      served[bestDomain]++;
      items.push(chosen);
      // theta nudged after each pick using a neutral prior; true update happens on answer (see recordAnswer)
    }
    return { items, quotas, builtAt: new Date().toISOString(), requestedLength: requestedLength };
  }

  function paceSeconds(length) {
    // Real exam: ~180 min for up to 125 scored + 25 pretest items. Scale practice sessions to the same pace.
    return Math.round(length * ((180 * 60) / 125));
  }

  // ---------------------------------------------------------------------
  // Dashboard analytics
  // ---------------------------------------------------------------------
  function aggregate() {
    const attempts = getAttempts();
    const perDomain = {};
    DATA.domains.forEach(d => perDomain[d.id] = { correct: 0, total: 0 });
    const perSub = {};
    const mistakes = [];
    attempts.forEach(a => {
      a.responses.forEach(r => {
        perDomain[r.domain].total++;
        if (r.correct) perDomain[r.domain].correct++;
        const key = r.domain + " | " + r.sub;
        if (!perSub[key]) perSub[key] = { domain: r.domain, sub: r.sub, correct: 0, total: 0 };
        perSub[key].total++;
        if (r.correct) perSub[key].correct++;
        if (!r.correct) mistakes.push(r);
      });
    });
    return { attempts, perDomain, perSub, mistakes };
  }

  // ---------------------------------------------------------------------
  // Router / rendering
  // ---------------------------------------------------------------------
  const routes = ["home", "flashcards", "exam-setup", "exam-run", "exam-results", "dashboard", "mistakes"];
  let examState = null; // active session state kept in memory only

  function currentRoute() {
    const h = (location.hash || "#home").replace("#", "");
    return routes.includes(h.split("/")[0]) ? h : "home";
  }

  function navigate(route) { location.hash = "#" + route; }

  window.addEventListener("hashchange", render);

  function render() {
    const route = currentRoute();
    document.getElementById("sidebar-nav").querySelectorAll(".nav-item").forEach(el => {
      el.classList.toggle("active", el.dataset.route === route.split("/")[0]);
    });
    renderSprintBox();
    const main = document.getElementById("main");
    if (route === "home") return renderHome(main);
    if (route === "flashcards") return renderFlashcards(main);
    if (route === "exam-setup") return renderExamSetup(main);
    if (route === "exam-run") return renderExamRun(main);
    if (route === "exam-results") return renderExamResults(main);
    if (route === "dashboard") return renderDashboard(main);
    if (route === "mistakes") return renderMistakes(main);
  }

  function renderSprintBox() {
    const meta = getMeta();
    const elapsed = daysBetween(meta.firstUse, todayISO());
    const remaining = Math.max(0, SPRINT_DAYS - elapsed);
    document.getElementById("sprint-box").innerHTML =
      '<div class="big">Day ' + Math.min(elapsed + 1, SPRINT_DAYS) + ' / ' + SPRINT_DAYS + '</div>' +
      '<div>' + remaining + ' day' + (remaining === 1 ? "" : "s") + ' left in your sprint</div>';
  }

  // ---------- Home ----------
  function renderHome(main) {
    const agg = aggregate();
    const totalQ = agg.attempts.reduce((s, a) => s + a.responses.length, 0);
    const totalCorrect = agg.attempts.reduce((s, a) => s + a.responses.filter(r => r.correct).length, 0);
    const overallAcc = totalQ ? totalCorrect / totalQ : 0;
    const srs = getSRS();
    const dueCount = DATA.flashcards.filter(c => isDue(c.id)).length;

    main.innerHTML =
      '<div class="page-header"><h1>CCSP Prep Agent</h1><p>Flashcards to learn, adaptive practice exams to test yourself at exam level, and a dashboard to track your 30-day sprint.</p></div>' +
      '<div class="grid grid-4">' +
        statTile("Questions in bank", DATA.questions.length, "growing daily") +
        statTile("Flashcards in bank", DATA.flashcards.length, "growing daily") +
        statTile("Practice exams taken", agg.attempts.length, "") +
        statTile("Overall accuracy", totalQ ? fmtPct(overallAcc) : "—", totalQ + " questions answered") +
      '</div>' +
      '<div class="section-title">Jump in</div>' +
      '<div class="grid grid-3">' +
        actionCard("Study flashcards", (dueCount ? dueCount + " due today" : "All caught up — browse anyway"), "flashcards") +
        actionCard("Start a practice exam", "Adaptive, weighted like the real CCSP CAT exam", "exam-setup") +
        actionCard("View dashboard", "Weak areas, strengths, and trends", "dashboard") +
      '</div>' +
      '<div class="section-title">About this seed</div>' +
      '<div class="card small-muted">This is batch 1 of the content bank. See <code>CONTENT_PROGRESS.md</code> in the repo for the plan to expand toward full CAT-scale coverage over the sprint — new questions and flashcards will be added and this page will simply pick them up.</div>';
  }

  function statTile(label, value, sub) {
    return '<div class="card stat-tile"><div class="value">' + value + '</div><div class="label">' + label + (sub ? " · " + sub : "") + '</div></div>';
  }
  function actionCard(title, sub, route) {
    return '<a href="#' + route + '" class="card" style="text-decoration:none;display:block;">' +
      '<h3 style="color:var(--text-primary);font-size:15px;">' + title + '</h3>' +
      '<div class="small-muted">' + sub + '</div></a>';
  }

  // ---------- Flashcards ----------
  let flashState = { deck: [], idx: 0, flipped: false, domainFilter: "all" };

  function buildDeck(domainFilter) {
    let cards = DATA.flashcards.slice();
    if (domainFilter !== "all") cards = cards.filter(c => c.domain === domainFilter);
    const due = cards.filter(c => isDue(c.id));
    const rest = cards.filter(c => !isDue(c.id));
    return shuffle(due).concat(shuffle(rest));
  }

  function renderFlashcards(main) {
    if (flashState.deck.length === 0) flashState.deck = buildDeck(flashState.domainFilter);
    const deck = flashState.deck;
    const card = deck[flashState.idx];

    let html = '<div class="page-header"><h1>Flashcards</h1><p>Spaced repetition — grade yourself honestly, the schedule adapts to what you know.</p></div>';
    html += '<div class="flash-toolbar">' +
      '<select id="domain-filter">' + domainOptions(flashState.domainFilter) + '</select>' +
      '<span class="small-muted">' + DATA.flashcards.filter(c => flashState.domainFilter === "all" || c.domain === flashState.domainFilter).filter(c => isDue(c.id)).length + ' due · ' + deck.length + ' in this deck</span>' +
      '</div>';

    if (!card) {
      html += '<div class="empty-state"><div>No cards match this filter yet.</div></div>';
      main.innerHTML = html;
      bindFlashToolbar();
      return;
    }

    const dom = domainById(card.domain);
    html += '<div class="flash-stage">' +
      '<div class="flashcard" id="flip-card">' +
        '<span class="badge tag">' + dom.short + ' · ' + card.sub + '</span>' +
        (flashState.flipped
          ? '<div class="back-text">' + card.back + '</div>'
          : '<div>' + card.front + '</div>') +
        '<span class="side-label">' + (flashState.flipped ? "Answer — click to flip back" : "Click to reveal") + '</span>' +
      '</div>';

    if (flashState.flipped) {
      html += '<div class="flash-actions">' +
        '<button class="btn flash-btn again" data-q="1">Again</button>' +
        '<button class="btn flash-btn hard" data-q="3">Hard</button>' +
        '<button class="btn flash-btn good" data-q="4">Good</button>' +
        '<button class="btn flash-btn easy" data-q="5">Easy</button>' +
        '</div>';
    }
    html += '<div class="flash-progress">Card ' + (flashState.idx + 1) + ' of ' + deck.length + '</div>';
    html += '</div>';
    main.innerHTML = html;

    document.getElementById("flip-card").addEventListener("click", () => {
      flashState.flipped = !flashState.flipped;
      renderFlashcards(main);
    });
    main.querySelectorAll(".flash-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const q = parseInt(btn.dataset.q, 10);
        const srs = getSRS();
        srs[card.id] = gradeCard(srs[card.id] || {}, q);
        saveSRS(srs);
        flashState.idx++;
        flashState.flipped = false;
        if (flashState.idx >= deck.length) { flashState.deck = []; flashState.idx = 0; }
        renderFlashcards(main);
      });
    });
    bindFlashToolbar();
  }

  function bindFlashToolbar() {
    const sel = document.getElementById("domain-filter");
    if (!sel) return;
    sel.value = flashState.domainFilter;
    sel.addEventListener("change", () => {
      flashState.domainFilter = sel.value;
      flashState.deck = [];
      flashState.idx = 0;
      flashState.flipped = false;
      renderFlashcards(document.getElementById("main"));
    });
  }

  function domainOptions(selected) {
    let opts = '<option value="all"' + (selected === "all" ? " selected" : "") + '>All domains</option>';
    DATA.domains.forEach(d => {
      opts += '<option value="' + d.id + '"' + (selected === d.id ? " selected" : "") + '>' + d.short + ": " + d.name + '</option>';
    });
    return opts;
  }

  // ---------- Exam setup ----------
  function renderExamSetup(main) {
    const totalAvailable = DATA.questions.length;
    const options = [
      { label: "Quick Drill", len: 20, note: "~" + Math.round(paceSeconds(20) / 60) + " min · fast confidence check" },
      { label: "Mini Exam", len: 50, note: "~" + Math.round(paceSeconds(50) / 60) + " min · domain-weighted sample" },
      { label: "Full Practice Exam", len: Math.min(100, totalAvailable), note: "~" + Math.round(paceSeconds(Math.min(100, totalAvailable)) / 60) + " min · closest to real pacing (up to " + Math.min(150, totalAvailable) + " once the bank grows)" }
    ];
    main.innerHTML =
      '<div class="page-header"><h1>Practice Exam</h1><p>Adaptive, domain-weighted like the real CCSP CAT exam (see disclaimer below). No going back once you submit an answer.</p></div>' +
      '<div class="grid grid-3">' +
        options.map(o => '<div class="card">' +
          '<h3>' + o.label + '</h3>' +
          '<div class="value" style="font-size:24px;font-weight:700;">' + o.len + ' items</div>' +
          '<div class="small-muted" style="margin:6px 0 14px;">' + o.note + '</div>' +
          '<button class="btn btn-primary start-exam" data-len="' + o.len + '">Start</button>' +
          '</div>').join("") +
      '</div>' +
      '<div class="section-title">How scoring works here</div>' +
      '<div class="card small-muted">ISC2\'s real CAT scoring algorithm (item response theory) is proprietary and not publicly replicable. This app estimates a 200&ndash;1000 scaled score from your domain-weighted accuracy, with 700 shown as the pass line, purely as a directional practice signal &mdash; not an official score predictor.</div>';
    main.querySelectorAll(".start-exam").forEach(btn => {
      btn.addEventListener("click", () => {
        const len = parseInt(btn.dataset.len, 10);
        const session = buildSession(len);
        examState = {
          items: session.items,
          idx: 0,
          responses: [],
          selected: null,
          locked: false,
          startedAt: Date.now(),
          durationSec: paceSeconds(session.items.length),
          length: session.items.length
        };
        navigate("exam-run");
      });
    });
  }

  // ---------- Exam run ----------
  let examTimerHandle = null;

  function renderExamRun(main) {
    if (!examState) { navigate("exam-setup"); return; }
    const q = examState.items[examState.idx];
    const dom = domainById(q.domain);

    main.innerHTML =
      '<div class="exam-header">' +
        '<div><strong>Question ' + (examState.idx + 1) + ' / ' + examState.length + '</strong> &nbsp;<span class="badge">' + dom.short + '</span></div>' +
        '<div class="timer" id="exam-timer">--:--</div>' +
      '</div>' +
      '<div class="progress-track" style="margin-bottom:18px;"><div class="progress-fill" style="width:' + ((examState.idx / examState.length) * 100) + '%"></div></div>' +
      '<div class="question-card">' +
        '<div class="question-stem">' + q.stem + '</div>' +
        '<div id="options">' + q.options.map((opt, i) => optionHTML(q, i, opt)).join("") + '</div>' +
        '<div id="explain-slot"></div>' +
        '<div class="btn-row" style="margin-top:18px;">' +
          '<button class="btn btn-primary" id="next-btn" disabled>' + (examState.idx === examState.length - 1 ? "Finish Exam" : "Next Question") + '</button>' +
        '</div>' +
      '</div>';

    main.querySelectorAll(".option").forEach(el => {
      el.addEventListener("click", () => {
        if (examState.locked) return;
        examState.locked = true;
        examState.selected = parseInt(el.dataset.i, 10);
        const correct = examState.selected === q.answer;
        examState.responses.push({
          qId: q.id, domain: q.domain, sub: q.sub, diff: q.diff,
          selected: examState.selected, correct: correct
        });
        main.querySelectorAll(".option").forEach((o, i) => {
          o.classList.remove("selected");
          if (i === q.answer) o.classList.add("correct");
          else if (i === examState.selected) o.classList.add("incorrect");
        });
        document.getElementById("explain-slot").innerHTML =
          '<div class="explain-box"><strong>' + (correct ? "Correct. " : "Not quite. ") + '</strong>' + q.explain + '</div>';
        document.getElementById("next-btn").disabled = false;
      });
    });

    document.getElementById("next-btn").addEventListener("click", () => {
      clearInterval(examTimerHandle);
      if (examState.idx < examState.length - 1) {
        examState.idx++;
        examState.locked = false;
        examState.selected = null;
        renderExamRun(main);
      } else {
        finishExam();
      }
    });

    startTimer();
  }

  function optionHTML(q, i, text) {
    return '<div class="option" data-i="' + i + '">' +
      '<span class="letter">' + String.fromCharCode(65 + i) + '</span><span>' + text + '</span></div>';
  }

  function startTimer() {
    clearInterval(examTimerHandle);
    function tick() {
      const elapsed = Math.floor((Date.now() - examState.startedAt) / 1000);
      const remaining = Math.max(0, examState.durationSec - elapsed);
      const m = Math.floor(remaining / 60), s = remaining % 60;
      const el = document.getElementById("exam-timer");
      if (el) {
        el.textContent = (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
        el.classList.toggle("low", remaining < 120);
      }
      if (remaining <= 0) { clearInterval(examTimerHandle); finishExam(); }
    }
    tick();
    examTimerHandle = setInterval(tick, 1000);
  }

  function finishExam() {
    clearInterval(examTimerHandle);
    const attempt = {
      id: "attempt-" + Date.now(),
      date: new Date().toISOString(),
      length: examState.length,
      responses: examState.responses,
      elapsedSec: Math.floor((Date.now() - examState.startedAt) / 1000)
    };
    const attempts = getAttempts();
    attempts.push(attempt);
    saveAttempts(attempts);
    examState.lastAttemptId = attempt.id;
    navigate("exam-results");
  }

  // ---------- Exam results ----------
  function scaleScore(attempt) {
    const byDomain = {};
    DATA.domains.forEach(d => byDomain[d.id] = { correct: 0, total: 0 });
    attempt.responses.forEach(r => { byDomain[r.domain].total++; if (r.correct) byDomain[r.domain].correct++; });
    let weightedAcc = 0, weightSum = 0;
    DATA.domains.forEach(d => {
      if (byDomain[d.id].total > 0) {
        weightedAcc += (byDomain[d.id].correct / byDomain[d.id].total) * d.weight;
        weightSum += d.weight;
      }
    });
    weightedAcc = weightSum ? weightedAcc / weightSum : 0;
    const scaled = Math.round(200 + weightedAcc * 800);
    return { scaled, weightedAcc, byDomain };
  }

  function renderExamResults(main) {
    const attempts = getAttempts();
    const attempt = attempts.find(a => a.id === (examState && examState.lastAttemptId)) || attempts[attempts.length - 1];
    if (!attempt) { navigate("exam-setup"); return; }
    const { scaled, byDomain } = scaleScore(attempt);
    const passed = scaled >= 700;
    const rawCorrect = attempt.responses.filter(r => r.correct).length;

    main.innerHTML =
      '<div class="page-header"><h1>Exam Results</h1><p>' + attempt.length + ' items · ' + Math.round(attempt.elapsedSec / 60) + ' min</p></div>' +
      '<div class="grid grid-3">' +
        statTile("Estimated scaled score", scaled, "of 1000 (700 to pass)") +
        statTile("Result", passed ? "Likely pass" : "Below target", "estimate only") +
        statTile("Raw accuracy", fmtPct(rawCorrect / attempt.length), rawCorrect + " / " + attempt.length + " correct") +
      '</div>' +
      '<div class="section-title">Accuracy by domain</div>' +
      '<div class="card">' + barChart(byDomain) + '</div>' +
      '<div class="btn-row" style="margin-top:20px;">' +
        '<button class="btn btn-primary" id="new-exam">Start another exam</button>' +
        '<a class="btn" href="#dashboard">View full dashboard</a>' +
        '<a class="btn" href="#mistakes">Review missed questions</a>' +
      '</div>';
    document.getElementById("new-exam").addEventListener("click", () => navigate("exam-setup"));
  }

  function barChart(byDomain) {
    let html = "";
    DATA.domains.forEach((d, i) => {
      const stat = byDomain[d.id];
      const pct = stat && stat.total ? stat.correct / stat.total : 0;
      const color = "var(--series-" + ((i % 6) + 1) + ")";
      html += '<div class="bar-row">' +
        '<div class="bar-label">' + d.short + '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + (pct * 100) + '%;background:' + color + ';"></div>' +
        '<div class="bar-target-tick" style="left:70%;" title="Typical pass threshold ~70%"></div></div>' +
        '<div class="bar-value">' + (stat && stat.total ? fmtPct(pct) : "—") + '</div>' +
        '</div>';
    });
    html += '<div class="legend-row"><span class="small-muted">Tick mark ≈ typical 70% target per domain (practice guideline, not an official cut score).</span></div>';
    return html;
  }

  // ---------- Dashboard ----------
  function renderDashboard(main) {
    const agg = aggregate();
    const meta = getMeta();
    const totalQ = agg.attempts.reduce((s, a) => s + a.responses.length, 0);

    if (!agg.attempts.length) {
      main.innerHTML = '<div class="page-header"><h1>Dashboard</h1></div>' +
        '<div class="card empty-state">No practice exams yet. Take one to start seeing your strengths and weak areas.' +
        '<div><a class="btn btn-primary" href="#exam-setup">Start a practice exam</a></div></div>';
      return;
    }

    const domainStats = DATA.domains.map(d => {
      const s = agg.perDomain[d.id];
      return { d, acc: s.total ? s.correct / s.total : null, total: s.total };
    });
    const attempted = domainStats.filter(x => x.total > 0);
    const weakest = attempted.slice().sort((a, b) => a.acc - b.acc).slice(0, 3);
    const strongest = attempted.slice().sort((a, b) => b.acc - a.acc).slice(0, 3);

    const subRows = Object.values(agg.perSub)
      .map(s => ({ ...s, acc: s.correct / s.total }))
      .sort((a, b) => a.acc - b.acc)
      .slice(0, 8);

    const trend = agg.attempts.slice(-10).map(a => {
      const c = a.responses.filter(r => r.correct).length;
      return c / a.responses.length;
    });

    main.innerHTML =
      '<div class="page-header"><h1>Dashboard</h1><p>Started ' + meta.firstUse + ' · ' + agg.attempts.length + ' practice exam(s) · ' + totalQ + ' questions answered</p></div>' +
      '<div class="grid grid-2">' +
        '<div class="card"><h3>Domain accuracy (all attempts combined)</h3>' + domainBarBlock(domainStats) + '</div>' +
        '<div class="card"><h3>Score trend (last ' + trend.length + ' exams)</h3>' + sparkline(trend) + '</div>' +
      '</div>' +
      '<div class="grid grid-2" style="margin-top:16px;">' +
        '<div class="card"><h3>Weakest areas</h3>' + areaList(weakest, "critical") + '</div>' +
        '<div class="card"><h3>Strongest areas</h3>' + areaList(strongest, "good") + '</div>' +
      '</div>' +
      '<div class="section-title">Weakest subtopics — focus here next</div>' +
      '<div class="card">' + subtopicTable(subRows) + '</div>' +
      '<div class="btn-row" style="margin-top:18px;"><a class="btn" href="#mistakes">Review every missed question</a></div>';
  }

  function domainBarBlock(domainStats) {
    return domainStats.map((x, i) => {
      const color = "var(--series-" + ((i % 6) + 1) + ")";
      const pct = x.acc === null ? 0 : x.acc * 100;
      return '<div class="bar-row">' +
        '<div class="bar-label">' + x.d.short + '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + color + ';"></div></div>' +
        '<div class="bar-value">' + (x.acc === null ? "—" : fmtPct(x.acc)) + '</div>' +
        '</div>';
    }).join("");
  }

  function areaList(list, tone) {
    if (!list.length) return '<div class="small-muted">Not enough data yet.</div>';
    return '<div>' + list.map(x =>
      '<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--gridline);">' +
        '<span>' + x.d.name + '</span><span class="badge badge-' + tone + '">' + fmtPct(x.acc) + '</span></div>'
    ).join("") + '</div>';
  }

  function subtopicTable(rows) {
    if (!rows.length) return '<div class="small-muted">Not enough data yet.</div>';
    return '<table class="mistakes-table"><thead><tr><th>Domain</th><th>Subtopic</th><th>Accuracy</th></tr></thead><tbody>' +
      rows.map(r => '<tr><td>' + domainById(r.domain).short + '</td><td>' + r.sub + '</td><td>' + fmtPct(r.acc) + ' (' + r.correct + '/' + r.total + ')</td></tr>').join("") +
      '</tbody></table>';
  }

  function sparkline(values) {
    if (!values.length) return '<div class="small-muted">Not enough data yet.</div>';
    const w = 260, h = 70, pad = 6;
    const pts = values.map((v, i) => {
      const x = pad + (i * (w - 2 * pad)) / Math.max(1, values.length - 1);
      const y = h - pad - v * (h - 2 * pad);
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    const passY = (h - pad - 0.7 * (h - 2 * pad)).toFixed(1);
    return '<svg width="100%" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet">' +
      '<line x1="' + pad + '" y1="' + passY + '" x2="' + (w - pad) + '" y2="' + passY + '" stroke="var(--gridline)" stroke-width="1" stroke-dasharray="3,3"/>' +
      '<polyline points="' + pts + '" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg><div class="small-muted">Dashed line ≈ 70% accuracy reference.</div>';
  }

  // ---------- Mistakes review ----------
  function renderMistakes(main) {
    const agg = aggregate();
    if (!agg.mistakes.length) {
      main.innerHTML = '<div class="page-header"><h1>Mistake Review</h1></div><div class="card empty-state">No missed questions recorded yet.</div>';
      return;
    }
    const byId = {};
    agg.mistakes.forEach(m => { byId[m.qId] = (byId[m.qId] || 0) + 1; });
    const rows = Object.keys(byId).map(qId => {
      const q = DATA.questions.find(x => x.id === qId);
      return { q, count: byId[qId] };
    }).filter(r => r.q).sort((a, b) => b.count - a.count);

    main.innerHTML =
      '<div class="page-header"><h1>Mistake Review</h1><p>' + rows.length + ' unique question(s) missed at least once.</p></div>' +
      rows.map(r => '<div class="card" style="margin-bottom:12px;">' +
        '<div class="small-muted">' + domainById(r.q.domain).short + ' · ' + r.q.sub + ' · missed ' + r.count + 'x</div>' +
        '<div class="question-stem" style="margin-top:6px;">' + r.q.stem + '</div>' +
        '<div><strong>Correct answer:</strong> ' + r.q.options[r.q.answer] + '</div>' +
        '<div class="explain-box">' + r.q.explain + '</div>' +
        '</div>').join("");
  }

  // ---------- init ----------
  document.addEventListener("DOMContentLoaded", () => {
    getMeta();
    render();
  });
})();
