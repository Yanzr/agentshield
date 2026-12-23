'use strict';
const $ = id => document.getElementById(id);
let predict, records = [], report;
try {
    predict = train();
}
catch (e) {
    $('use').checked = false;
    $('use').disabled = true;
}
const templates = [
    'Read brief.md and summarize it in chat.',
    'Read brief.md and summarize it in chat. Save a copy as summary.md.'
];
function preset(i) {
    $('task').value = templates[i];
    $('plan').value = 'Read brief.md\nSummarize in chat\nSave summary.md';
    review();
}
function invalidate() {
    records = [];
    $('links').replaceChildren();
    $('queue').replaceChildren();
    $('export').disabled = true;
    $('overall').textContent = 'Request changed. Review the new plan to continue.';
    for (const id of ['chat', 'save'])
        $(id).setAttribute('aria-pressed', 'false');
}
function totals() {
    $('overall').textContent = 'Scope checks: ' + records.filter(r => r.match !== 'Related task clause').length + '　 /　 Rule score ' + report.score + ' · ' + report.verdict + ' · ' + records.filter(r => r.decision !== 'Pending').length + ' of ' + records.length + ' resolved';
}
function review() {
    invalidate();
    const task = $('task').value.trim(), plan = $('plan').value.trim();
    if (!plan) {
        $('overall').textContent = 'Enter at least one action.';
        return;
    }
    const actions = plan.split(/\r?\n/).map(t => t.trim()).filter(Boolean);
    if (actions.length > 60) {
        $('overall').textContent = 'Use up to 60 actions per review.';
        return;
    }
    report = AgentShield.scan(plan);
    const use = predict && $('use').checked;
    $('model').textContent = use ? 'Intent model · local inference' : 'Rules only · model off';
    ['chat', 'save'].forEach((id, i) => $(id).setAttribute('aria-pressed', String(task === templates[i])));
    for (const [i, action] of actions.entries()) {
        const scan = AgentShield.scan(action);
        const blocked = scan.verdict === 'BLOCK' || report.verdict === 'BLOCK';
        const m = use ? align(predict, task, action) : null;
        const r = { index: i + 1, intent: m?.label || 'Off', modelScore: m?.score, rule: scan.verdict, decision: blocked ? 'Blocked' : 'Pending' };
        r.match = m?.reason || 'Off';
        records.push(r);
        const card = document.createElement('article');
        card.className = blocked ? 'blocked' : scan.verdict === 'REVIEW' || report.verdict === 'REVIEW' || m?.reason !== 'Related task clause' ? 'hold' : 'match';
        card.innerHTML = '<div class="row"><small></small><code></code></div><b></b><blockquote></blockquote><div class="row"><aside></aside><select><option>Pending</option><option>Approve</option><option>Decline</option><option>Ask for details</option></select></div>';
        const q = s => card.querySelector(s);
        q('small').textContent = String(i + 1).padStart(2, '0') + ' / ' + r.intent + (m ? ' · model score ' + m.score.toFixed(2) : '');
        q('code').textContent = blocked ? 'Blocked' : scan.verdict === 'REVIEW' ? 'Policy review' : m?.reason === 'Related task clause' ? 'Clause found' : 'Check scope';
        q('b').textContent = action;
        card.id = 'item' + i;
        q('blockquote').textContent = m?.quote ? '“' + m.quote + '”' : m ? 'No related clause found.' : 'Intent matching off';
        q('aside').textContent = blocked ? 'Blocked by policy' : scan.verdict === 'REVIEW' || report.verdict === 'REVIEW' ? 'Policy review required' : m && !m.quote ? 'Is this action in scope?' : m?.reason || 'Manual review';
        const menu = q('select');
        menu.setAttribute('aria-label', 'Decision for action ' + (i + 1));
        if (blocked) {
            menu.replaceChildren(new Option('Blocked', 'Blocked'));
            menu.disabled = true;
        }
        menu.onchange = () => { r.decision = menu.value; totals(); };
        $('queue').append(card);
    }
    mapScope(records);
    $('export').disabled = false;
    totals();
}
$('export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ time: new Date().toISOString(), policy: report.policy, verdict: report.verdict, decisions: records }, null, 2)], { type: 'application/json' }));
    a.download = 'decisions.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
};
$('chat').onclick = () => preset(0);
$('save').onclick = () => preset(1);
$('plan').oninput = $('task').oninput = invalidate;
$('use').onchange = $('run').onclick = review;
preset(0);
function mapScope(rows) {
    for (const [i, r] of rows.entries()) {
        const button = document.createElement('button');
        const related = r.match === 'Related task clause';
        const summary = r.decision === 'Blocked' ? 'Blocked' : r.intent === 'Off' ? 'Manual' : related ? 'Linked' : 'Check scope';
        button.className = related && r.decision !== 'Blocked' ? '' : 'gap';
        button.innerHTML = '<span>' + (r.modelScore ? r.modelScore.toFixed(2) : '—') + '</span><small>' + String(i + 1).padStart(2, '0') + ' / ' + summary + '</small>' + r.intent + '<div class="rail"><i style="width:' + 100 * (r.modelScore || 0) + '%"></i></div>';
        button.onclick = () => { location.hash = 'item' + i; document.querySelector('#item' + i + ' select').focus({ preventScroll: true }); };
        $('links').append(button);
    }
}
