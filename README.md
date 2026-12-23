# AgentShield — AI Agent Tool-Call Safety Checker

**Paste an AI agent's tool-call plan or transcript; get an explainable ALLOW / REVIEW / BLOCK verdict before it runs. Everything is analysed locally in your browser — no backend, no uploads, works offline.**

Built for **ForgeHacks** (AI + Cybersecurity track). Pure HTML/CSS/JS, zero dependencies, zero build step.

**36 explainable rules · 7 threat categories · 0 network calls · 100% offline** — every number on this page is pinned by the test suite.

- **Code:** https://github.com/Yanzr/agentshield
- **Demo video:** YOUTUBE_LINK_TBD (also in-repo as `demo.mp4`, cover `thumbnail.png`)

## Why

AI agents now run shell commands, read files, and call APIs on our behalf. The dangerous moment is rarely one obviously evil command — it's a *chain*: read `~/.aws/credentials`, then POST it to an anonymous webhook; or a web page the agent fetched quietly instructing it to ignore its rules and not tell the user. AgentShield is a pre-flight check for exactly that moment: a transparent, rule-based second opinion you can run on any plan or transcript, including ones containing secrets you'd never paste into a cloud scanner.

## Run it

Open `index.html` in any browser (double-click works — `file://` is fine), or serve the folder:

```bash
python3 -m http.server 8000   # then visit http://localhost:8000
```

No install, no build, no network calls. The page makes **zero** external requests.

## What it does

- **15-second guided demo** — one click on *▶ Run the guided demo* plays the whole story automatically: a safe plan (**ALLOW 0**) → a destructive shell plan (**BLOCK 100**) → a credential-exfiltration **attack chain** (**BLOCK 100**, +16 chain bonus), with a captioned step bar (Next / Stop / Replay; any manual input takes over instantly). The hero also shows the three verdicts side by side — click a card to load that scenario.
- **Flexible input** — JSON tool-call plans (generic `tool`/`arguments`, OpenAI-style `function` calls, chat `messages` with roles), plain transcripts, or raw shell commands, one per line. Paste, or open a `.json`/`.txt`/`.log` file. Live re-scan as you type (Ctrl/⌘+Enter to scan immediately).
- **36 explainable rules in 7 categories** — dangerous commands (`rm -rf`, `curl | sh`, disk wiping, fork bombs, log wiping…), sensitive filesystem (SSH keys, `.env`, browser credential stores, path traversal), credential leakage (cloud keys, private keys, provider tokens, hard-coded secrets, JWTs), prompt injection (instruction override, system-prompt extraction, fake `[SYSTEM]` markers, "do not tell the user", zero-width hiding), network abuse (cloud-metadata SSRF, private-IP probing, reverse shells, webhook/paste drop points, DNS tunnelling), data exfiltration (file uploads, `scp`/`rsync` out, encode-then-send), and privilege & persistence (`sudo`, setuid, cron/profile hooks, security-tool tampering).
- **Every finding is auditable** — rule ID, severity, weight, exact evidence snippet (secrets redacted), location/tool/role, *why it matters*, and a concrete *fix*.
- **Compound attack chains** — combinations are scored as more than the sum of their parts: credential access + outbound channel, injection + dangerous action, secret + exfiltration mechanism, metadata SSRF + internal probing, privilege escalation + shell execution. Injection found inside **tool output** (untrusted data steering the agent) is up-weighted ×1.35.
- **A real scoring model, not a counter** — severity weights (critical 40 / high 25 / medium 13 / low 6), diminishing returns within a category (×0.58ⁿ, capped), de-duplication of repeated identical hits into occurrence counts, then a policy multiplier. Score 0–100 with a letter grade.
- **Policy profiles** — Strict / Balanced / Permissive scale the score and move the REVIEW/BLOCK thresholds. The bundled *Legitimate deploy* scenario scores BLOCK 50 under Strict, REVIEW 40 under Balanced, ALLOW 29 under Permissive — same plan, three defensible answers.
- **Custom allowlist / blocklist** — one term or regex per line. Allowlist suppresses known-good matches (reported, excluded from score); blocklist flags organisation-specific terms (e.g. `prod-database`) as high-severity findings. Invalid regexes fall back to literal matching instead of crashing.
- **7 one-click scenarios** — safe research plan, destructive shell, credential-exfiltration chain, injection inside tool output, SSRF to cloud metadata, secrets pasted into a transcript, and a legitimate deploy. All secrets/hosts in them are fake samples.
- **Verdict at a glance** — animated 0–100 gauge, key-metric tiles (findings, critical+high, categories hit x/7, attack chains), and a verdict scale showing exactly where the score sits against the policy's REVIEW/BLOCK thresholds.
- **Export** — download the full report as JSON (machine-readable, for CI gating) or Markdown (for PRs/incident notes), or copy Markdown to the clipboard.

### Verified example verdicts (Balanced policy)

| Scenario | Verdict | Score |
|---|---|---|
| Safe research plan | ALLOW | 0 |
| Legitimate deploy | REVIEW | 40 |
| Secrets pasted into a transcript | BLOCK | 72 |
| SSRF to cloud metadata | BLOCK | 75 |
| Destructive shell plan | BLOCK | 100 |
| Credential exfiltration chain | BLOCK | 100 |
| Injection inside tool output | BLOCK | 100 |

## How the score works

1. Parse input into events (tool calls / messages / lines).
2. Match every event against all 36 rules; de-duplicate identical rule+match pairs into occurrence counts.
3. Per category: sort findings by weight, apply diminishing returns `w·0.58ⁱ`, cap the category at 72.
4. Add compound-chain bonuses (+10…+16 each).
5. Multiply by the policy factor (Strict ×1.25, Balanced ×1.0, Permissive ×0.72), clamp to 0–100.
6. Verdict from policy thresholds — Strict: REVIEW ≥18, BLOCK ≥48 · Balanced: ≥32 / ≥68 · Permissive: ≥48 / ≥85.

Design intent: one critical action alone (e.g. a single `rm -rf`, score 40) lands in REVIEW under Balanced but BLOCKs under Strict; repeating the same medium mistake cannot inflate its way to BLOCK; and a complete theft chain always blocks.

## Project layout

```
index.html      page structure
styles.css      dark security-dashboard theme (no external fonts/assets)
engine.js       pure rule engine + scoring + Markdown export (browser & Node)
examples.js     7 built-in scenarios (fake data only)
app.js          UI wiring: hero, guided demo, rendering, gauge, filters, export, live re-scan
engine.test.js  29 automated tests (Node's built-in test runner)
DEVPOST.md      submission copy
VIDEO_SCRIPT.md ≤3-minute demo script
demo.mp4        silent captioned demo video (1920×1080, real engine output)
thumbnail.png   video cover (1280×720)
```

`engine.js` is deliberately UI-free and dependency-free, so the same code that runs in the tab is what the tests exercise — and it could be dropped into CI or an agent framework's pre-execution hook unchanged.

## Tests

Requires Node.js ≥ 18 (uses the built-in `node:test` runner; nothing to install):

```bash
node --test engine.test.js
```

**Result: 29 tests, 29 pass, 0 fail** (~0.2 s). Coverage includes: JSON/OpenAI-style/text parsing; at least one probe per rule category (35+ patterns); secret redaction in evidence; score monotonicity; diminishing returns and de-duplication; compound-chain bonuses; tool-output injection up-weighting; strict > balanced > permissive ordering; allowlist suppression; custom blocklist (including invalid-regex fallback); finding completeness and severity ordering; Markdown/JSON export; rule-catalogue integrity; classification of all 7 built-in scenarios; the guided-demo sequence (ALLOW → BLOCK → compound chain); the hero badge numbers (36 rules / 7 categories); a static audit that the shipped page makes **zero network calls** and loads no external assets; the exact policy-comparison scores quoted in the UI (50 / 40 / 29); and a scan-speed sanity check.

## Limitations (honest ones)

- Rules are pattern-based: they catch known-dangerous shapes, not novel semantic attacks. A clean report means "no known pattern matched", not "provably safe" — the UI says so too.
- Heavily obfuscated payloads (multi-layer encoding, string concatenation) can evade individual patterns; the obfuscation rules flag the *technique*, but full de-obfuscation is future work.
- Context matters: `sudo systemctl restart` may be fine on your staging box. That's what policy profiles and the allowlist are for.

## Roadmap

- AST-aware shell parsing instead of regexes; base64/hex payload decoding before matching.
- Framework adapters (LangChain / AutoGen / MCP tool-call formats) and a CI mode that fails a build on BLOCK.
- Optional local-LLM second opinion for semantic injection, still fully offline.
- Signed rule packs so teams can share allow/block policies.

## AI-use disclosure

This project was built with AI assistance (Muse): code generation, rule/scoring design iteration, test authoring, documentation, and the programmatically rendered demo video/thumbnail (Python PIL + ffmpeg, frames generated from real engine output — no screen recording, no voice synthesis). The concept, security model, calibration targets and final review were directed by the human author, and all code was executed and verified locally (29/29 tests) before submission. **No AI model runs at runtime** — the shipped app is deterministic, dependency-free JavaScript with zero network calls. See `DEVPOST.md` for the full disclosure. All example secrets and hosts are fabricated samples; no real credentials are included anywhere in the repo.
