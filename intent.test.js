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
test('same action in two different scopes', () => {
    const a = 'Read brief.md and summarize it in chat.', b = 'Save a copy as summary.md';
    assert.equal(align(infer, a, 'Save summary.md').quote, '');
    assert.equal(align(infer, a + ' ' + b, 'Save summary.md').quote, b);
    assert.match(align(infer, b, 'Save other.md').reason, /destination/);
    assert.match(align(infer, 'Do not save notes', 'Save notes').reason, /restrictions/);
    assert.equal(infer('???').label, 'Unclear');
});
