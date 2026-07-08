#!/usr/bin/env bash
# Bundles index.html's pieces (styles.css + data.js + app.js) into a single
# self-contained dist/artifact.html — used for hosting this app as a
# zero-setup shareable page (e.g. via Claude Artifacts), which requires one
# inline file with no external script/link references.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist
{
  echo '<title>CCSP Prep Agent</title>'
  echo '<meta name="viewport" content="width=device-width, initial-scale=1" />'
  echo '<style>'
  cat styles.css
  echo '</style>'
  echo '<div class="app-shell">'
  echo '  <nav class="sidebar">'
  echo '    <div class="brand">CCSP Prep Agent<small>30-day sprint companion</small></div>'
  echo '    <div class="nav-group" id="sidebar-nav">'
  echo '      <a class="nav-item" data-route="home" href="#home">🏠&nbsp; Home</a>'
  echo '      <a class="nav-item" data-route="flashcards" href="#flashcards">🗂️&nbsp; Flashcards</a>'
  echo '      <a class="nav-item" data-route="exam-setup" href="#exam-setup">📝&nbsp; Practice Exam</a>'
  echo '      <a class="nav-item" data-route="dashboard" href="#dashboard">📊&nbsp; Dashboard</a>'
  echo '      <a class="nav-item" data-route="mistakes" href="#mistakes">🔁&nbsp; Mistake Review</a>'
  echo '    </div>'
  echo '    <div class="sprint-box" id="sprint-box"></div>'
  echo '  </nav>'
  echo '  <main class="main" id="main"></main>'
  echo '</div>'
  echo '<script>'
  cat data.js
  echo '</script>'
  echo '<script>'
  cat app.js
  echo '</script>'
} > dist/artifact.html
echo "Built dist/artifact.html"
