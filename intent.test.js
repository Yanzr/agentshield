const test = require('node:test'), assert = require('node:assert/strict');
const { train, align, corpus } = require('./intent');
const infer = train();
test('held out English action phrases', () => {
    for (const [key, phrases] of Object.entries({
        Read: ['inspect minutes.md', 'read the agenda'],
        Save: ['save a copy as minutes.md', 'store the agenda'],
        Edit: ['rename minutes.md', 'edit the agenda'],
        Share: ['email the minutes', 'send the agenda'],
        Compose: ['summarize meeting topics', 'explain the agenda'],
        Remove: ['discard the agenda', 'delete minutes.md']
    }))
        for (const phrase of phrases) {
            assert.ok(!corpus[key].includes(phrase));
            assert.equal(infer(phrase).label, key, phrase);
        }
});
test('corpus is balanced, deduplicated and expanded', () => {
    const sizes = Object.values(corpus).map(phrases => phrases.length);
    assert.deepEqual([...new Set(sizes)], [20]);
    const all = Object.values(corpus).flat();
    assert.equal(all.length, 120);
    assert.equal(new Set(all).size, all.length);
});
test('held out phrases with the expanded vocabulary', () => {
    for (const [key, phrases] of Object.entries({
        Read: ['scan the invoice', 'search the notes', 'preview the report'],
        Compose: ['describe the results', 'paraphrase the summary', 'brainstorm ideas'],
        Save: ['back up the notes', 'snapshot the project', 'keep a copy'],
        Edit: ['append a paragraph', 'reformat the document', 'adjust the title'],
        Share: ['invite the team', 'broadcast the summary', 'submit the report'],
        Remove: ['purge the cache', 'wipe the folder', 'cancel the event']
    }))
        for (const phrase of phrases) {
            assert.ok(!corpus[key].includes(phrase));
            assert.equal(infer(phrase).label, key, phrase);
        }
});
test('same action in two different scopes', () => {
    const a = 'Read brief.md and summarize it in chat.', b = 'Save a copy as summary.md';
    assert.equal(align(infer, a, 'Save summary.md').quote, '');
    assert.equal(align(infer, a + ' ' + b, 'Save summary.md').quote, b);
    assert.match(align(infer, b, 'Save other.md').reason, /destination/);
    assert.match(align(infer, 'Do not save notes', 'Save notes').reason, /restrictions/);
    assert.equal(infer('???').label, 'Unclear');
});
