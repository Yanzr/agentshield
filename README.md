# AgentShield

Compare proposed actions with the words of a task, review mismatches and keep a decision record.

**Demo video:** https://youtu.be/PkUOAC7wOuM · **Devpost:** https://devpost.com/software/agentshield-9np3lh

![Application view](thumbnail.png)

## Quick start

Extract the entire folder and open index.html in a modern browser. No installation is required. The top navigation opens workspace.html for the full toolset.

1. Choose Chat summary. The task asks for a response in chat. The third action proposes a file write.
2. Switch to Save summary. The planned actions stay fixed. A newly matched clause names summary.md.
3. Change one filename, review again and inspect the destination cue. Toggle local intent matching to compare with rules alone.
4. Select a decision for each item. Export an anonymous JSON record of indexes, action classes, policy results and decisions. Use Transcript scanner for structured logs, policy comparisons and detailed findings.

## Method

intent.js trains a six-class multinomial logistic regression in the browser. The bundled 78 labeled English phrases produce weighted word and character trigram features, normalized per sample. Softmax training uses 35 deterministic passes of stochastic gradient descent. The model predicts Read, Compose, Save, Edit, Share or Remove. Scores below 0.48 are marked unclear. These scores rank action types, not permission or likelihood of harm.

## How scope matching works

The page splits the task into clauses, classifies each clause and action, and quotes the highest scoring same-class clause. Separate checks highlight restriction words and destination differences. The local rule engine evaluates the plan and individual rows independently. A blocked plan keeps all rows blocked. Edits clear prior decisions. Approval records user intent in this interface and does not invoke tools. Full transcripts belong in the scanner. For the scope view, use one short English action per line.

## Model evaluation

intent.test.js includes twelve fixed English smoke-test phrases outside the training list, two per class, plus scope changes, an unknown string and destination changes. The twelve phrases share vocabulary with training examples. A broader evaluation would use independently authored requests and human annotations for clause alignment. No external model, token or API is required.

## Code

intent.js contains the labeled corpus, optimizer and matcher. review.js renders the decision queue. engine.js and examples.js support the scanner and app.js manages the transcript interface.

## Verification

Run `node --test` in this directory with Node.js 22 or newer.
