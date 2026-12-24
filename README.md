<div align="center">

# 🛡️ AgentShield

### Compare proposed actions with the words of a task, review mismatches, and keep a decision record.

[![Demo video](https://img.shields.io/badge/▶_Demo_video-YouTube-red?style=for-the-badge&logo=youtube)](https://youtu.be/PkUOAC7wOuM)
[![Devpost](https://img.shields.io/badge/Devpost-ForgeHacks_·_AI_%2B_Cybersecurity-003E54?style=for-the-badge&logo=devpost)](https://devpost.com/software/agentshield-9np3lh)

[![Tests](https://img.shields.io/badge/tests-31%2F31_passing-brightgreen?style=flat-square)](#verification)
[![Zero dependencies](https://img.shields.io/badge/dependencies-zero-blue?style=flat-square)](#quick-start)
[![Zero network](https://img.shields.io/badge/network-zero_requests-orange?style=flat-square)](#how-it-works)
[![Version](https://img.shields.io/badge/version-2.0.0-purple?style=flat-square)](#roadmap)
[![Stack](https://img.shields.io/badge/stack-HTML_·_CSS_·_JavaScript-informational?style=flat-square)](#project-structure)

<img src="thumbnail.png" alt="AgentShield application view" width="820">

</div>

---

## ✨ Highlights

| Feature | What it does |
|---|---|
| 🧩 **Scope matching** | Splits the task into clauses and quotes the exact words that authorize — or fail to authorize — each proposed action |
| 🤖 **In-browser ML** | Six-class multinomial logistic regression (Read / Compose / Save / Edit / Share / Remove) trained locally from 78 labeled phrases |
| 📏 **Deterministic rules** | 36-rule / 7-category engine returns ALLOW / REVIEW / BLOCK; ML can never relax a rule verdict |
| 🔀 **Task A/B contrast** | Same action list, different task wording — watch the evidence change when "chat only" becomes "save summary.md" |
| ✅ **Per-item decisions** | Approve or reject each action and export an anonymous JSON decision record |
| 🔎 **Transcript scanner** | Structured-log scanning with policy comparisons and detailed findings |

## 🖼️ Gallery

<div align="center">
<img src="screenshot-review.png" alt="Scope review view" width="49%">
<img src="screenshot-scanner.png" alt="Transcript scanner view" width="49%">
<br>
<sub><b>Left:</b> clause-by-clause scope review &nbsp;·&nbsp; <b>Right:</b> transcript scanner with policy findings</sub>
</div>

## 🔄 How it works

```mermaid
flowchart LR
    A["📝 Task wording"] --> B["🧩 Clause split"]
    C["🤖 Agent action plan"] --> D["🏷️ Action classification"]
    B --> E["🤖 Intent model<br/>logistic regression, in-browser"]
    D --> E
    E --> F["🔗 Scope matching<br/>quoted evidence per action"]
    C --> G["📏 Rule engine<br/>36 rules · 7 categories"]
    F --> H["✅ Review queue<br/>approve / reject"]
    G --> H
    H --> I["📤 Decision record<br/>anonymous JSON"]
```

`intent.js` trains a six-class multinomial logistic regression **in the browser**. The bundled 78 labeled English phrases produce weighted word and character-trigram features, normalized per sample; softmax training uses 35 deterministic passes of stochastic gradient descent. Scores below 0.48 are marked *unclear*. These scores rank action types — not permission or likelihood of harm. No external model, token or API is required, and the app makes **zero network requests**.

### Scope matching

The page splits the task into clauses, classifies each clause and action, and quotes the highest-scoring same-class clause. Separate checks highlight restriction words and destination differences. The local rule engine evaluates the plan and individual rows independently; a blocked plan keeps all rows blocked. Edits clear prior decisions. Approval records user intent in this interface and does not invoke tools. Full transcripts belong in the scanner; for the scope view, use one short English action per line.

## 🚀 Quick start

No installation, no build step, no network:

1. Extract the folder and open **`index.html`** in a modern browser. The top navigation opens `workspace.html` for the full toolset.
2. Choose **Chat summary** — the task asks for a response in chat, yet the third action proposes a file write.
3. Switch to **Save summary** — the planned actions stay fixed, and a newly matched clause names `summary.md`.
4. Change one filename, review again and inspect the destination cue. Toggle local intent matching to compare with rules alone.
5. Select a decision for each item and export an anonymous JSON record of indexes, action classes, policy results and decisions. Use **Transcript scanner** for structured logs, policy comparisons and detailed findings.

## 📊 Model evaluation

`intent.test.js` includes twelve fixed English smoke-test phrases outside the training list (two per class), plus scope changes, an unknown string and destination changes — the classifier identifies all twelve. The twelve phrases share vocabulary with training examples; a broader evaluation would use independently authored requests and human annotations for clause alignment, and compare review time and decision quality on independently written tasks.

## 🗂️ Project structure

```text
├── index.html / workspace.html   # entry pages
├── intent.js                     # labeled corpus, logistic-regression trainer, scope matcher
├── review.js                     # decision queue UI
├── engine.js                     # 36-rule / 7-category policy engine
├── examples.js                   # bundled scanner examples
├── app.js                        # transcript scanner interface
└── *.test.js                     # Node test suite (31 tests, incl. zero-network audit)
```

## ✅ Verification

```bash
node --test   # Node.js 22 or newer — 31/31 passing
```

## ⚠️ Honest limits

- The intent model is **small by design**: 78 labeled English phrases, English only, shared vocabulary with the smoke test. It ranks action types, not permission or harm.
- Approval here records intent in the interface only — it does not invoke or block real tools.
- Rule coverage is finite (36 rules); novel attack phrasings can pass the scanner.

## 🗺️ Roadmap

- [ ] Independently authored evaluation set with human clause-alignment annotations
- [ ] Multilingual intent corpus
- [ ] Review-time / decision-quality user study
- [ ] Exportable policy packs for common agent frameworks

## 🤖 AI disclosure

Built with HTML, CSS and JavaScript. AI assistance supported implementation, interface design, test development and documentation. The runtime model trains locally from the bundled labeled examples.

<div align="center">
<sub>AgentShield · ForgeHacks — AI + Cybersecurity · <a href="https://youtu.be/PkUOAC7wOuM">Demo video</a> · <a href="https://devpost.com/software/agentshield-9np3lh">Devpost</a></sub>
</div>
