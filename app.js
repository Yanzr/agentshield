/* AgentShield UI — wires engine.js to the page. No network calls anywhere. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { policy: 'balanced', report: null, filter: 'all' };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lines(id) {
    return $(id).value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  $('ruleCount').textContent = window.AgentShield.RULES.length + ' rules · 7 categories';

  // ── Examples ──────────────────────────────────────────────────────────────
  var exWrap = $('examples');
  window.AgentShieldExamples.forEach(function (ex) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'example'; b.dataset.id = ex.id;
    b.innerHTML = '<span class="tag tag-' + ex.tone + '">' +
      (ex.tone === 'safe' ? 'Safe' : ex.tone === 'warn' ? 'Review' : 'Danger') + '</span>' +
      '<strong>' + esc(ex.label) + '</strong><span>' + esc(ex.blurb) + '</span>';
    b.addEventListener('click', function () { stopDemo(); loadExample(ex); });
    exWrap.appendChild(b);
  });

  function loadExample(ex) {
    $('input').value = ex.input;
    exWrap.querySelectorAll('.example').forEach(function (el) {
      el.classList.toggle('active', el.dataset.id === ex.id);
    });
    scan();
  }

  // ── Policy picker ─────────────────────────────────────────────────────────
  var policyRow = $('policyRow');
  Object.keys(window.AgentShield.POLICIES).forEach(function (id) {
    var p = window.AgentShield.POLICIES[id];
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'policy' + (id === state.policy ? ' active' : '');
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', id === state.policy);
    b.innerHTML = '<strong>' + esc(p.label) + '</strong><small>block ≥ ' + p.blockAt + ' · review ≥ ' + p.reviewAt + '</small>';
    b.addEventListener('click', function () {
      state.policy = id;
      policyRow.querySelectorAll('.policy').forEach(function (el) {
        var on = el === b; el.classList.toggle('active', on); el.setAttribute('aria-checked', on);
      });
      $('policyDesc').textContent = p.description;
      if ($('input').value.trim()) scan();
    });
    policyRow.appendChild(b);
  });
  $('policyDesc').textContent = window.AgentShield.POLICIES[state.policy].description;

  // ── Scanning + rendering ──────────────────────────────────────────────────
  function updateStats() {
    var v = $('input').value;
    var ev = v.trim() ? window.AgentShield.parseInput(v).events.length : 0;
    $('inputStats').textContent = v.length + ' characters · ' + ev + ' event' + (ev === 1 ? '' : 's');
  }

  function scan() {
    var report = window.AgentShield.scan($('input').value, {
      policy: state.policy, allowlist: lines('allowlist'), blocklist: lines('blocklist')
    });
    state.report = report; state.filter = 'all';
    render(report); updateStats();
  }

  function render(r) {
    $('emptyState').hidden = true;
    $('results').hidden = false;
    ['exportJson', 'exportMd', 'copyMd'].forEach(function (id) { $(id).disabled = false; });

    // Gauge: circumference of r=58 ≈ 364.4
    var fill = $('gaugeFill');
    fill.style.strokeDashoffset = String(364.4 * (1 - r.score / 100));
    fill.style.stroke = r.verdict === 'BLOCK' ? 'var(--crit)' : r.verdict === 'REVIEW' ? 'var(--med)' : 'var(--ok)';
    $('scoreNum').textContent = r.score;

    var badge = $('verdictBadge');
    badge.textContent = r.verdict === 'ALLOW' ? '✓ ALLOW' : r.verdict === 'REVIEW' ? '⚠ REVIEW' : '⛔ BLOCK';
    badge.className = 'verdict-badge verdict-' + r.verdict.toLowerCase();
    $('summaryText').textContent = r.summary;
    $('sevCounts').innerHTML = ['critical', 'high', 'medium', 'low'].map(function (s) {
      return '<span class="sev sev-' + s + '">' + r.counts[s] + ' ' + s + '</span>';
    }).join('') + '<span class="sev sev-low">grade ' + r.grade + '</span>';
    $('thresholdNote').textContent = r.policyLabel + ' policy · review at ≥' + r.thresholds.reviewAt +
      ', block at ≥' + r.thresholds.blockAt + ' · ' + r.eventCount + ' event(s), ' + r.format + ' input' +
      (r.chainBonus ? ' · +' + r.chainBonus + ' compound-chain bonus' : '');

    // Animated score count-up (instant under reduced-motion)
    var scoreEl = $('scoreNum');
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scoreEl.textContent = r.score;
    } else {
      var from = parseInt(scoreEl.textContent, 10) || 0, t0 = null;
      (function tick(ts) {
        if (!t0) t0 = ts;
        var k = Math.min(1, (ts - t0) / 650);
        scoreEl.textContent = Math.round(from + (r.score - from) * (1 - Math.pow(1 - k, 3)));
        if (k < 1 && state.report === r) requestAnimationFrame(tick);
      })(performance.now());
    }

    // Key-metric tiles + verdict scale with policy thresholds
    var catsHit = Object.keys(r.categoryScores).length;
    $('metricTiles').innerHTML =
      '<div class="metric' + (r.findings.length ? ' hot' : ' good') + '"><strong>' + r.findings.length + '</strong><span>findings</span></div>' +
      '<div class="metric' + (r.counts.critical + r.counts.high ? ' hot' : ' good') + '"><strong>' + (r.counts.critical + r.counts.high) + '</strong><span>critical + high</span></div>' +
      '<div class="metric"><strong>' + catsHit + ' / 7</strong><span>categories hit</span></div>' +
      '<div class="metric' + (r.chains.length ? ' hot' : '') + '"><strong>' + r.chains.length + (r.chainBonus ? ' (+' + r.chainBonus + ')' : '') + '</strong><span>attack chains</span></div>';
    $('scaleFill').style.width = r.score + '%';
    $('scaleMarker').style.left = r.score + '%';
    $('scaleReviewTick').style.left = r.thresholds.reviewAt + '%';
    $('scaleBlockTick').style.left = r.thresholds.blockAt + '%';
    $('scaleReviewLabel').textContent = 'REVIEW \u2265 ' + r.thresholds.reviewAt;
    $('scaleBlockLabel').textContent = 'BLOCK \u2265 ' + r.thresholds.blockAt;

    $('chains').innerHTML = r.chains.map(function (c) {
      return '<div class="chain"><span class="bonus">+' + c.bonus + '</span>' +
        '<strong>⛓ Compound chain — ' + esc(c.title) + '</strong><p>' + esc(c.detail) + '</p></div>';
    }).join('');

    // Category filters
    var cats = ['all'].concat(Object.keys(r.categoryScores));
    $('filters').innerHTML = cats.map(function (c) {
      var label = c === 'all' ? 'All (' + r.findings.length + ')'
        : (window.AgentShield.CATEGORY_LABEL[c] || c) + ' (' +
          r.findings.filter(function (f) { return f.category === c; }).length + ')';
      return '<button type="button" class="filter' + (state.filter === c ? ' active' : '') +
        '" data-cat="' + esc(c) + '">' + esc(label) + '</button>';
    }).join('');
    $('filters').querySelectorAll('.filter').forEach(function (b) {
      b.addEventListener('click', function () { state.filter = b.dataset.cat; render(r); });
    });

    var shown = r.findings.filter(function (f) { return state.filter === 'all' || f.category === state.filter; });
    $('findings').innerHTML = shown.length ? shown.map(function (f, i) {
      return '<article class="finding sev-border-' + f.severity + '" style="animation-delay:' + (i * 40) + 'ms">' +
        '<div class="finding-top"><h4>' + esc(f.title) + '</h4>' +
        '<span class="sev sev-' + f.severity + '">' + f.severity.toUpperCase() + ' · +' + f.weight + '</span></div>' +
        '<div class="meta">' + esc(f.ruleId) + ' · ' + esc(f.categoryLabel) + ' · ' + esc(f.location) +
        (f.tool ? ' · tool <code>' + esc(f.tool) + '</code>' : '') +
        (f.role ? ' · role ' + esc(f.role) : '') +
        (f.occurrences > 1 ? ' · ×' + f.occurrences + ' occurrences' : '') + '</div>' +
        '<span class="evidence">' + esc(f.evidence) + '</span>' +
        '<p><b>Why it matters:</b> ' + esc(f.explanation) + '</p>' +
        f.notes.map(function (n) { return '<p><b>Note:</b> ' + esc(n) + '</p>'; }).join('') +
        '<p class="fix"><b>Fix:</b> ' + esc(f.remediation) + '</p></article>';
    }).join('')
      : '<div class="no-findings"><strong>✓ No findings' + (state.filter !== 'all' ? ' in this category' : '') +
        '.</strong><br>No known dangerous pattern matched under the ' + esc(r.policyLabel) +
        ' policy. That is evidence of absence for these rules — not a proof of safety. Keep least-privilege tooling and human approval for irreversible actions.</div>';

    var sn = $('suppressedNote');
    sn.hidden = !r.suppressedCount;
    sn.textContent = r.suppressedCount
      ? r.suppressedCount + ' finding(s) suppressed by your allowlist — they are excluded from the score.'
      : '';
  }

  // ── Export ────────────────────────────────────────────────────────────────
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  $('exportJson').addEventListener('click', function () {
    if (state.report) download('agentshield-report.json', JSON.stringify(state.report, null, 2), 'application/json');
  });
  $('exportMd').addEventListener('click', function () {
    if (state.report) download('agentshield-report.md', window.AgentShield.toMarkdown(state.report), 'text/markdown');
  });
  $('copyMd').addEventListener('click', function () {
    if (!state.report) return;
    var md = window.AgentShield.toMarkdown(state.report);
    if (navigator.clipboard) navigator.clipboard.writeText(md);
    this.textContent = 'Copied ✓';
    var btn = this; setTimeout(function () { btn.textContent = 'Copy report'; }, 1600);
  });

  // ── Input wiring ──────────────────────────────────────────────────────────
  $('scanBtn').addEventListener('click', function () { stopDemo(); scan(); });
  $('clearBtn').addEventListener('click', function () { stopDemo();
    $('input').value = ''; state.report = null;
    $('results').hidden = true; $('emptyState').hidden = false;
    ['exportJson', 'exportMd', 'copyMd'].forEach(function (id) { $(id).disabled = true; });
    exWrap.querySelectorAll('.example').forEach(function (el) { el.classList.remove('active'); });
    updateStats(); $('input').focus();
  });
  var debounce;
  ['input', 'allowlist', 'blocklist'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      if (id === 'input') stopDemo();
      updateStats();
      clearTimeout(debounce);
      debounce = setTimeout(function () { if ($('input').value.trim()) scan(); }, 450); // live re-scan
    });
  });
  $('fileInput').addEventListener('change', function () {
    var file = this.files[0]; if (!file) return;
    file.text().then(function (text) { $('input').value = text; scan(); });
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') scan();
  });
  // ── Guided demo: ALLOW -> BLOCK -> compound attack chain ─────────────────
  var demo = { timer: null, step: -1, playing: false };
  var DEMO_MS = 4600;
  function demoStep(i) {
    var steps = window.AgentShieldDemoSteps || [];
    if (i >= steps.length) { // finished: leave the BLOCK verdict on screen
      demo.playing = false; demo.step = steps.length;
      $('demoTitle').textContent = 'Demo complete \u2014 that is the whole loop.';
      $('demoCaption').textContent = 'Paste your own plan, switch Strict / Balanced / Permissive, or export the report. Nothing you scanned left this tab.';
      $('demoNext').textContent = '\u21ba Replay';
      return;
    }
    demo.step = i;
    var step = steps[i];
    var ex = window.AgentShieldExamples.filter(function (e) { return e.id === step.id; })[0];
    if (!ex) return;
    $('demoBar').hidden = false;
    $('demoTitle').textContent = step.title;
    $('demoCaption').textContent = step.caption;
    $('demoNext').textContent = i === steps.length - 1 ? 'Finish \u2192' : 'Next \u2192';
    $('demoProgress').querySelectorAll('i').forEach(function (el, j) {
      el.classList.toggle('on', j <= i);
    });
    loadExample(ex);
    if (window.innerWidth < 980) {
      document.querySelector('.results-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    clearTimeout(demo.timer);
    demo.timer = setTimeout(function () { if (demo.playing) demoStep(i + 1); }, DEMO_MS);
  }
  function startDemo() {
    demo.playing = true;
    $('demoBar').hidden = false;
    $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
    demoStep(0);
  }
  function stopDemo() {
    if (!demo.playing && demo.step < 0) return;
    demo.playing = false; demo.step = -1;
    clearTimeout(demo.timer);
    $('demoBar').hidden = true;
  }
  $('demoBtn').addEventListener('click', startDemo);
  $('demoStop').addEventListener('click', stopDemo);
  $('demoNext').addEventListener('click', function () {
    if (!demo.playing) { startDemo(); return; } // Replay after completion
    clearTimeout(demo.timer);
    demoStep(demo.step + 1);
  });
  $('heroOwnBtn').addEventListener('click', function () {
    stopDemo();
    $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('input').focus({ preventScroll: true });
  });
  document.querySelectorAll('.compare-card').forEach(function (card) {
    card.addEventListener('click', function () {
      stopDemo();
      var ex = window.AgentShieldExamples.filter(function (e) { return e.id === card.dataset.example; })[0];
      if (ex) { loadExample(ex); $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  });

  updateStats();
})();
