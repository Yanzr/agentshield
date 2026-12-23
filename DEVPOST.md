# AgentShield

Compare proposed actions with the words of a task, review mismatches and keep a decision record.

## Inspiration

An ordinary action can go beyond what the user requested. Consider a request for a summary in chat. Saving it to disk may be reasonable, but the user has not specified a destination. AgentShield puts the relevant words beside each proposed action so the user can resolve that gap.

## What it does

Choose Chat summary. The task asks for a response in chat. The third action proposes a file write.

Switch to Save summary. The planned actions stay fixed. A newly matched clause names summary.md.

Change one filename, review again and inspect the destination cue. Toggle local intent matching to compare with rules alone.

Select a decision for each item. Export an anonymous JSON record of indexes, action classes, policy results and decisions. Use Transcript scanner for structured logs, policy comparisons and detailed findings.

## How it works

intent.js trains a six-class multinomial logistic regression in the browser. The bundled 78 labeled English phrases produce weighted word and character trigram features, normalized per sample. Softmax training uses 35 deterministic passes of stochastic gradient descent. The model predicts Read, Compose, Save, Edit, Share or Remove. Scores below 0.48 are marked unclear. These scores rank action types, not permission or likelihood of harm.

## Evaluation and next steps

The local classifier identifies all twelve held-out phrases in the bundled smoke test. Changing the task from chat-only to an explicit save request changes the linked evidence while keeping the action list constant. The next evaluation would compare review time and decision quality on independently written tasks.

## Development

Built with HTML, CSS and JavaScript. AI assistance supported implementation, interface design, test development and documentation. The runtime model trains locally from the bundled labeled examples.
