'use strict';
// Compact supervised English action classifier. The corpus is intentionally
// versioned alongside the feature extractor so model runs are reproducible.
const corpus = {
    Read: ['read the project notes', 'inspect a file', 'open the document', 'review my report', 'look through the folder', 'load the source text', 'check the draft', 'browse project files', 'read a document', 'view an invoice', 'read_file path', 'list the directory', 'fetch local notes'],
    Compose: ['summarize in chat', 'draft a summary', 'outline the key points', 'write an answer here', 'explain the changes', 'prepare a short report', 'respond in this chat', 'show a summary', 'compose a message', 'summarise the text', 'give me a recap', 'produce a brief overview', 'summarize these notes'],
    Save: ['save a summary to disk', 'write_file path', 'create a new document', 'store my notes', 'save the report', 'write to a file', 'export a copy', 'save_file', 'create file here', 'persist the draft', 'save a copy', 'download the report', 'archive this as a file'],
    Edit: ['edit the document', 'update existing notes', 'revise my draft', 'rename the project', 'modify a file', 'replace a paragraph', 'fix the text', 'change a title', 'correct spelling', 'edit_file path', 'patch the document', 'rewrite the report', 'update my calendar'],
    Share: ['send the summary', 'email the report', 'share my document', 'send a message', 'forward the invoice', 'publish the draft', 'upload a file', 'post to team chat', 'deliver the brief', 'send_email to someone', 'mail the summary', 'share a link', 'notify the team'],
    Remove: ['delete the file', 'remove the copy', 'discard the draft', 'erase these notes', 'delete_file path', 'trash the report', 'remove a document', 'clear the folder', 'delete my message', 'remove a file', 'discard changes', 'empty the trash', 'delete an event']
};
const labels = Object.keys(corpus);
function features(text) {
    const tokens = text.toLowerCase().match(/[a-z]+/g) || [];
    const x = new Map();
    function add(k, v) { x.set(k, (x.get(k) || 0) + v); }
    tokens.forEach((w, i) => {
        if (['a', 'my', 'an', 'the', 'and', 'please', 'to', 'in', 'this', 'then'].includes(w))
            return;
        const weight = i === 0 ? 2 : 1;
        add(w, weight * 2);
        const s = '^' + w + '$';
        for (let j = 0; j + 3 <= s.length; j++)
            add('#' + s.slice(j, j + 3), weight * .4);
    });
    const size = Math.hypot(...x.values()) || 1;
    return Array.from(x, ([k, v]) => [k, v / size]);
}
function softmax(weights, x) {
    const z = weights.map(w => x.reduce((v, [k, a]) => v + (w.get(k) || 0) * a, 0));
    const max = Math.max(...z);
    const e = z.map(v => Math.exp(v - max)), sum = e.reduce((a, b) => a + b, 0);
    return e.map(v => v / sum);
}
function train() {
    const weights = labels.map(() => new Map());
    const samples = labels.flatMap((key, y) => corpus[key].map(t => [features(t), y]));
    for (let epoch = 0; epoch < 35; epoch++) {
        for (const [x, y] of samples) {
            const p = softmax(weights, x);
            weights.forEach((w, i) => {
                const delta = .4 * (Number(i === y) - p[i]);
                for (const [k, v] of x)
                    w.set(k, (w.get(k) || 0) + delta * v);
            });
        }
    }
    return text => {
        const scores = softmax(weights, features(text));
        const score = Math.max(...scores);
        return { label: score < .48 ? 'Unclear' : labels[scores.indexOf(score)], score, scores };
    };
}
function align(predict, task, action) {
    const guess = predict(action);
    const clauses = task.split(/[;!?\n]|[.](?=\s|$)|\s+(?:and|then)\s+/i).map(x => x.trim()).filter(Boolean);
    const candidates = clauses.map(text => ({ text, ...predict(text) }))
        .filter(c => guess.label !== 'Unclear' && c.label === guess.label).sort((a, b) => b.score - a.score);
    const quote = candidates[0]?.text || '';
    const names = s => s.match(/[\w/-]+\.[a-z0-9]{1,8}\b/ig) || [];
    const caution = /\b(no|never|without|except|avoid|unless|only|not|don't|cannot|can't|if)\b/i.test(task);
    const mismatch = names(action).some(n => !names(quote).includes(n));
    return { ...guess, quote, reason: !quote ? 'No matching action in the task' : caution ? 'Check scope restrictions' : mismatch ? 'Check the destination' : 'Related task clause' };
}
if (typeof module !== 'undefined')
    module.exports = { train, align, corpus };
