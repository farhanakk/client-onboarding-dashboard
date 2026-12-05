// The screens. All decisions come from rules.js; this file only draws them and passes clicks on.
import { TODAY, SEND_URL, STAGES, ALL_STAGES, API_STATUSES, LIMITS, REVIEW_LIMITS, TYPES, ACTIVITIES, ACTIVITY_HELP, WRONG_REASONS, REJECT_REASONS, INTERNAL } from './settings.js';
import { COUNTRIES, COVERAGE_DATE } from './countries.js';
import * as R from './rules.js';
import { KINDS, draft, recipientLabel, defaultKind, checkEmail, isEmail, sendEmail } from './emails.js';
import { load, save, reset, onOtherTab } from './store.js';

const $ = s => document.querySelector(s);
const h = v => String(v ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
const options = (list, chosen, label = x => x) => list.map(x => `<option value="${h(x)}" ${x === chosen ? 'selected' : ''}>${h(label(x))}</option>`).join('');
const sentence = s => (/[.!?]$/.test(s) ? s : s + '.');

let clients = load();
let current = null;    // id of the open client
let pendingDoc = null; // document waiting for "What is wrong with it?"
let undo = null;
const view = { q: '', stage: '', waiting: '', owner: '', only: false, mode: 'list', focus: '' }; // focus: '' | 'open' | 'late'
const find = id => clients.find(c => c.id === id);
const copy = x => JSON.parse(JSON.stringify(x));

// Keyboard users get focus moved for them; mouse users don't
let usingKeys = false;
addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === ' ') usingKeys = true; }, true);
addEventListener('pointerdown', () => { usingKeys = false; }, true);

// Every change goes through here: bump the version, save, redraw
function change(c, fn) {
  undo = null;
  $('#toast [data-undo]')?.remove(); // an old Undo offer no longer applies
  const out = fn();
  c.version++;
  save(clients);
  draw();
  return out;
}

// ---- list and board ----
const apiText = c => (R.stageOf(c) === 'Company details' ? 'Not created yet' : c.apiStatus);
const avatar = name => `<span class="av" title="Owner: ${h(name)}">${h(name.split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase())}</span>`;
const tone = i => (i.stage === 'Rejected' ? 'Rejected' : i.waiting === 'Nobody' ? 'Live' : i.waiting.split(' ')[0]);
// "Due today", "Due 9 Dec"; nothing once a client is Live or Rejected
const dueText = i => (!i.due ? '' : i.due === TODAY ? 'Due today' : `Next step ${R.niceDate(i.due)}`);
const lastText = i => (i.last ? `${R.niceDate(i.last.date)} · ${i.last.text}` : '');
const actionButton = (c, i, main = false) => i.action
  ? `<button class="btn ${i.urgent ? 'urgent' : main ? 'go' : 'do'}" data-act="${i.action.kind}" data-id="${h(c.id)}">${i.label}</button>`
  : `<span class="soft">${i.label}</span>`;
const timeUsed = i => i.limit === null ? '' : `<span class="${i.late ? 'hot' : ''}">${i.used} of ${R.plural(i.limit)}</span><span class="used"><i style="width:${Math.min(100, i.used / i.limit * 100)}%"></i></span>`;
const bankText = c => !c.needsUsd || c.apiStatus !== 'APPROVED' ? '' : c.usdOff ? 'Going on without USD' : 'Bank: ' + c.bankDecision.toLowerCase();
const flags = i => [i.restricted ? 'Account restricted' : '', i.request?.byBank ? (i.stage === 'Live' ? 'The bank asked. Payments through that bank are paused' : 'The bank asked') : ''].filter(Boolean);
const flagHtml = i => flags(i).map(f => `<span class="flag">${f}</span>`).join('');

function visible() {
  const q = view.q.trim().toLowerCase();
  return clients.map(c => [c, R.describe(c)])
    .filter(([c, i]) => (!view.only || i.action) && (view.focus !== 'open' || !i.done) && (view.focus !== 'late' || (i.late && !i.done)) && (!view.stage || i.stage === view.stage) && (!view.waiting || i.waiting === view.waiting) && (!view.owner || c.owner === view.owner) && [c.name, c.country, c.email].some(x => x.toLowerCase().includes(q)))
    .sort(([a], [b]) => R.rank(b) - R.rank(a));
}

function listHtml(rows) {
  return `<div class="card"><table class="list"><thead><tr><th>Client</th><th>Stage</th><th>API status</th><th>Time</th><th>Total</th><th>Waiting on</th><th>Problem</th><th>Last action</th><th>Next action</th></tr></thead><tbody>${rows.map(([c, i]) => `<tr class="${i.late ? 'late' : ''}">
    <td><div class="who">${avatar(c.owner)}<div><button class="link" data-open="${h(c.id)}">${h(c.name)}</button><small>${h(c.country)}</small></div></div></td>
    <td data-l="Stage">${i.stage}</td><td data-l="API status"><code>${h(apiText(c))}</code></td><td data-l="Time">${timeUsed(i)}</td><td data-l="Total">${i.total === null ? '' : R.plural(i.total)}</td>
    <td data-l="Waiting on"><span class="who-on ${tone(i)}">${i.waiting}</span></td><td class="wide">${h(i.problem)}${flagHtml(i)}</td><td data-l="Last action" class="small">${h(lastText(i))}</td><td class="wide">${actionButton(c, i)}${i.due && !i.action ? `<small class="due">${dueText(i)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

const laneNote = s => s === 'Compliance review' ? '1 to 5 days, by risk' : s === 'Fix needed' ? 'Client replies in 7 or 14 days' : s === 'Bank review' ? 'Usually 2 to 3 days' : LIMITS[s] ? `Limit ${LIMITS[s]} days` : 'Finished';
function boardHtml(rows) {
  return `<p class="soft" style="margin-bottom:12px">Drag a client to its stage. The API status and bank decision update to match. On a phone, use the menu on each card.</p><div class="board">${ALL_STAGES.map(s => {
    const here = rows.filter(([, i]) => i.stage === s);
    return `<section class="lane" data-lane="${s}" aria-label="${s}"><header><div class="row"><h3>${s}</h3><span class="soft small">${here.length}</span></div><span class="soft small">${laneNote(s)}</span></header>${here.map(([c, i]) => `<article class="tile ${i.late ? 'late' : ''}" draggable="true" data-tile="${h(c.id)}">
      <div class="row"><button class="link" data-open="${h(c.id)}">${h(c.name)}</button>${avatar(c.owner)}</div>
      <div class="row small"><code>${h(apiText(c))}</code><span class="soft">${bankText(c)}</span></div>
      ${i.limit === null ? (i.total === null ? '' : `<span class="small soft">Live in ${R.plural(i.total)}</span>`) : `<div class="small">${timeUsed(i)}</div>`}
      ${i.problem ? `<p class="small">${h(i.problem)}</p>` : ''}${flagHtml(i)}${i.action ? actionButton(c, i) : i.done ? '' : `<span class="small soft">${i.label}${i.due ? ` · ${dueText(i)}` : ''}</span>`}
      ${i.last ? `<span class="small soft">Last: ${h(lastText(i))}</span>` : ''}
      <select data-move="${h(c.id)}" aria-label="Move ${h(c.name)} to"><option value="">Move to…</option>${ALL_STAGES.filter(x => x !== s && !R.canMove(c, x)).map(x => `<option>${x}</option>`).join('')}</select></article>`).join('')}</section>`;
  }).join('')}</div>`;
}

function drawRows() {
  const rows = visible();
  $('#count').innerHTML = `Showing ${rows.length} of ${clients.length}${view.focus ? ` · ${view.focus === 'late' ? 'past their limit' : 'onboarding now'} <button class="text" data-clearfocus="1">Show all</button>` : ''}`;
  const empty = view.only && !clients.some(c => R.describe(c).action) ? 'Nothing to follow up today.' : 'No clients match. Clear the search or filters.';
  $('#body').innerHTML = view.mode === 'board' && rows.length ? boardHtml(rows) : rows.length ? listHtml(rows) : `<p class="card sec">${empty}</p>`;
}

function drawHome() {
  const n = R.headline(clients);
  const seg = (key, value, label) => `<button data-seg="${key}" data-v="${value}" aria-pressed="${String(view[key]) === value}">${label}</button>`;
  const filter = (key, label, list) => `<select data-filter="${key}" aria-label="${label}"><option value="">${label}</option>${options(list, view[key])}</select>`;
  const owners = [...new Set(clients.map(c => c.owner))].sort();
  if (view.owner && !owners.includes(view.owner)) view.owner = '';
  document.title = 'Client onboarding demo';
  $('#app').innerHTML = `<div class="row"><h1 tabindex="-1">Client onboarding</h1><button class="btn go" data-new="1">Add client</button></div>
    <div class="nums"><button class="num" data-focus="open" aria-pressed="${view.focus === 'open'}" title="Show only clients still onboarding"><b class="big">${n.onboarding}</b><span class="soft">onboarding now</span></button><button class="num" data-focus="late" aria-pressed="${view.focus === 'late'}" title="Show only clients past their limit"><b class="big ${n.late ? 'hot' : ''}">${n.late}</b><span class="soft">past their limit</span></button><div><b class="big">${n.typical === null ? 'None yet' : R.plural(n.typical)}</b><span class="soft">typical time to first payment</span></div></div>
    <div class="row"><div class="row left"><div class="seg" role="group" aria-label="View">${seg('mode', 'list', 'List')}${seg('mode', 'board', 'Board')}</div><div class="seg" role="group" aria-label="Which clients">${seg('only', 'false', `All (${clients.length})`)}${seg('only', 'true', `Needs action (${n.action})`)}</div></div><span class="soft" id="count" role="status"></span></div>
    <div><div class="tools"><input id="q" type="search" placeholder="Search name, country or email" aria-label="Search clients" value="${h(view.q)}">${filter('stage', 'All stages', ALL_STAGES)}${filter('waiting', 'Waiting on anyone', ['Client', 'Our team', 'Bank', 'Nobody'])}${filter('owner', 'All owners', owners)}</div><div id="body"></div></div>`;
  drawRows();
}

// ---- one client ----
function stepsHtml(c, i) {
  const path = STAGES.filter(s => s !== 'Bank review' || c.needsUsd);
  const reached = path.indexOf(i.stage === 'Rejected' ? c.visits.at(-2)?.stage : i.stage);
  return `<ul class="steps">${path.map((s, n) => {
    const now = s === i.stage, was = !now && c.visits.some(v => v.stage === s) && (n <= reached || s === 'Fix needed');
    const note = s === 'Live' ? (c.firstPayment ? R.niceDate(c.firstPayment) : '&nbsp;') : now && i.limit !== null ? `${i.used} of ${R.plural(i.limit)}` : was ? R.plural(R.daysInStage(c, s)) : '&nbsp;';
    return `<li class="${now ? 'now' + (i.late ? ' late' : '') : was ? 'was' : ''}"><button data-step="${s}" ${now ? 'aria-current="step"' : ''}><span class="dot" ${now ? `draggable="true" data-tile="${h(c.id)}"` : ''}>${was ? '✓' : n + 1}</span><b>${s}</b><span class="small ${now && i.late ? 'hot' : 'soft'}">${note}</span></button></li>`;
  }).join('')}</ul>`;
}

function docHtml(c, d, n) {
  const status = pendingDoc === n ? 'Wrong' : d.status;
  const who = R.isApproved(c) ? `<select id="whoAsked" aria-label="Who asked for it?"><option value="team">Our team asked</option><option value="bank" ${d.askedBy === 'bank' ? 'selected' : ''}>The bank asked</option></select>` : '';
  const below = pendingDoc === n
    ? `<div class="why"><input id="why" list="reasons" placeholder="What is wrong with it?" aria-label="What is wrong with it?" maxlength="200">${who}<button class="btn go" data-wrong="${n}">Save and write email</button><button class="btn" data-cancel="${n}">Cancel</button></div>`
    : d.status === 'Wrong' ? `<p class="why small hot">${h(d.reason)}${d.askedBy === 'bank' ? ' (the bank asked)' : ''}</p>`
    : d.recheck ? '<p class="why small Our">New copy received. Choose Accepted or Wrong.</p>' : '';
  return `<div class="doc"><span>${h(d.name)}</span><select id="d${n}" class="${status}" data-doc="${n}" aria-label="${h(d.name)}">${options(['Missing', 'Received', 'Accepted', 'Wrong'], status)}</select>${below}</div>`;
}

function historyHtml(c) {
  const line = e => e.body
    ? `<details><summary>${h(e.text)}</summary><p class="small">To: ${h(e.to)}${e.state === 'simulated' ? ' (simulated, not sent)' : ''}\nSubject: ${h(e.subject)}\n\n${h(e.body)}</p></details>`
    : h(e.text);
  return [...c.history].reverse().map(e => `<li><span class="soft">${R.niceDate(e.date)}</span><div>${line(e)}<span class="soft small">${h(e.by)}</span></div></li>`).join('');
}

function headline(c, i) {
  if (i.restricted) return 'Account restricted until the document is fixed';
  if (i.action?.kind === 'open' && i.label === 'Choose wrong document') return 'Choose which document is wrong';
  if (i.action?.kind === 'open') return 'A new copy is waiting for our check';
  if (i.request && i.limit !== null) return `Waiting for a correct document: ${i.request.day ? `day ${i.request.day}` : 'asked today'}, reply by ${R.niceDate(R.addDays(c.fixStarted, i.request.reply))}`;
  if (!i.action) return i.label;
  return i.limit !== null ? `${i.stage}: day ${i.used}, limit is ${i.limit}` : i.label;
}
function explain(i) {
  if (i.action?.kind === 'open' && i.label === 'Choose wrong document') return 'Set the document to Wrong in the list below and say what is wrong with it.';
  if (i.action?.kind === 'open') return 'Check the new copy in the list below and mark it Accepted or Wrong.';
  if (i.problem) return sentence(i.problem);
  return i.label === 'Waiting for reply' ? 'We have asked the client.' : 'Nothing needs your attention.';
}

function drawClient() {
  const c = find(current), i = R.describe(c);
  const ready = c.docs.filter(d => d.status === 'Received' || d.status === 'Accepted').length;
  const emailKind = defaultKind(c), showEmail = i.stage !== 'Rejected' && !(i.action && KINDS[i.action.kind] && !INTERNAL[i.action.kind]);
  const bankOptions = c.usdOff ? ['REJECTED', 'PENDING', 'APPROVED'] : ['PENDING', 'APPROVED', 'REJECTED'];
  const notes = R.warnings(c).map(w => `<div class="${w.stop ? 'warnbox' : 'infobox'}"><b>${h(w.short)}.</b> ${h(w.text)}</div>`).join('');
  const info = [['Owner', c.owner], ['Contact', c.contact], ['Email', c.email], ['Phone', c.phone], ['Website', c.website], ['Registration no.', c.registration], ['Monthly volume', c.volume], ['Currencies', c.currencies], ['Activity', ACTIVITIES[c.activity]], ['Owned by a company', c.companyOwner ? 'Yes' : 'No'], ['Registration expires', c.regExpiry ? R.niceDate(c.regExpiry) : ''], ['Owner ID expires', c.idExpiry ? R.niceDate(c.idExpiry) : ''], ['Needs USD', c.needsUsd ? 'Yes' : 'No'], ['Local payouts', c.localPayouts ? 'Yes' : 'No'], ['Uses the API', c.usesApi ? 'Yes' : 'No']];
  document.title = `${c.name} | Client onboarding demo`;
  $('#app').innerHTML = `<button class="text" data-home="1" style="justify-self:start">All clients</button>
    <div class="row"><div><h1 tabindex="-1">${h(c.name)}</h1><p class="soft" style="margin-top:6px">${h(c.type)} in ${h(c.country)}, ${h(c.risk)} risk. ${i.total === null ? 'Onboarding stopped.' : i.stage === 'Live' ? `First payment ${R.plural(i.total)} after we started.` : `${R.plural(i.total)} so far.`}</p></div><span class="who-on ${tone(i)}">${i.stage === 'Rejected' ? 'Rejected' : i.waiting === 'Nobody' ? 'Live' : 'Waiting on ' + i.waiting.toLowerCase()}</span></div>
    ${i.stage === 'Rejected' ? '' : notes}${c.reassess && i.stage !== 'Rejected' ? `<div class="infobox row"><span><b>Business activity changed.</b> EngageX Pay asks clients to tell them when their activity changes, so compliance reassesses the account.</span><button class="btn" data-reassessed="1">Reassessment done</button></div>` : ''}
    <div class="card next ${i.urgent || i.restricted ? 'urgent-box' : i.action ? 'act' : ''}"><div><h2>${h(headline(c, i))}</h2><p class="soft" style="margin-top:3px">${h(explain(i))}</p><p class="small soft" style="margin-top:8px">${i.last ? `Last action: ${h(lastText(i))}` : ''}${i.last && i.due ? ' · ' : ''}${i.due ? (i.action ? 'Next step: due today' : dueText(i)) : ''}</p>${flags(i).filter(f => f !== 'Account restricted').map(f => `<p class="small Bank" style="margin-top:6px">${f}.</p>`).join('')}</div><div class="end">${i.action && i.action.kind !== 'open' ? actionButton(c, i, true) : ''}${showEmail ? `<button class="btn" data-act="${emailKind}" data-id="${h(c.id)}">Email the client</button>` : ''}</div></div>
    <section class="card sec"><div class="row"><h2>Progress</h2><span class="soft small">Click a stage, or drag the current one, to move this client</span></div>${stepsHtml(c, i)}
      <div class="row" style="margin:18px 0 0;align-items:end"><div class="stat"><label class="f">API status<select id="api">${options(API_STATUSES, c.apiStatus, x => (x === 'INCOMPLETE' && !c.detailsDone ? 'Not created yet' : x))}</select></label>${c.needsUsd ? `<label class="f">Bank decision${c.usdOff ? ' (going on without USD)' : c.apiStatus === 'APPROVED' ? '' : ' (after our approval)'}<select id="bank" ${c.apiStatus === 'APPROVED' ? '' : 'disabled'}>${options(bankOptions, c.bankDecision)}</select></label>` : '<p class="soft" style="align-self:end;padding-bottom:9px">No USD needed, so the client doesn’t wait for a bank review</p>'}</div>${i.stage === 'Rejected' ? '' : '<button class="btn" data-step="Rejected">Reject client</button>'}</div></section>
    <div class="two"><div class="col">
      <section class="card sec"><div class="row"><h2>Documents</h2><span class="soft">${ready} of ${c.docs.length} ready</span></div>${c.docs.map((d, n) => docHtml(c, d, n)).join('')}<label class="check"><input type="checkbox" id="t-terms" data-tick="terms" data-label="Terms accepted" ${c.ticks.terms ? 'checked' : ''}>Terms accepted</label><p class="small soft" style="margin-top:8px">Files aren’t stored here, only whether each one is right.</p></section>
      <section class="card sec"><div class="row"><h2>Setup checklist</h2></div>${R.goLiveItems(c).map(([k, label]) => `<label class="check"><input type="checkbox" id="t-${k}" data-tick="${k}" data-label="${label}" ${c.ticks[k] ? 'checked' : ''}>${label}</label>`).join('')}<label class="check"><input type="checkbox" id="t-first" data-first="1" ${c.firstPayment ? 'checked' : ''}><span>First payment made <span class="soft">(moves the client to Live)</span></span></label></section>
    </div><div class="col">
      <section class="card sec"><div class="row"><h2>Client information</h2><button class="btn" data-edit="1">Edit</button></div><dl>${info.map(([a, b]) => `<dt>${a}</dt><dd>${h(b || 'Not added')}</dd>`).join('')}</dl></section>
      <section class="card sec"><div class="row"><h2>History</h2></div><div class="add"><input id="note" placeholder="Add a note" aria-label="Add a note" maxlength="500"><button class="btn" data-note="1">Add</button></div><ul class="log">${historyHtml(c)}</ul></section>
    </div></div>`;
}

// Which control has focus, as a selector that still works after the page is redrawn
function focusKey(el) {
  if (!el || el === document.body || !$('#app').contains(el)) return '';
  if (el.id) return '#' + el.id;
  const attr = ['data-seg', 'data-act', 'data-open', 'data-move', 'data-step', 'data-filter'].find(a => el.hasAttribute(a));
  return attr ? `[${attr}="${CSS.escape(el.getAttribute(attr))}"]${el.dataset.v ? `[data-v="${el.dataset.v}"]` : ''}` : '';
}

function draw() {
  if (current && !find(current)) current = null;
  const key = focusKey(document.activeElement), typed = ['#note', '#why', '#q'].map(s => [s, $(s)?.value]);
  current ? drawClient() : drawHome();
  typed.forEach(([s, v]) => { if (v && $(s) && !$(s).value) $(s).value = v; });
  const now = $('.steps .now');
  if (now) now.parentNode.scrollLeft = now.offsetLeft - now.parentNode.offsetLeft - (now.parentNode.clientWidth - now.clientWidth) / 2;
  if (key && $(key)) $(key).focus({ preventScroll: true });
}
const focus = sel => $(sel)?.focus();

// ---- moving between screens ----
function openClient(id) {
  const hash = id ? '#client-' + id : view.mode === 'board' ? '#board' : '#clients';
  if (location.hash === hash) route(); else location.hash = hash;
}
function route() {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  const id = location.hash.replace('#client-', '');
  if (location.hash === '#board') view.mode = 'board';
  if (location.hash === '#clients' || !location.hash) view.mode = 'list';
  const before = current;
  current = find(id) ? id : null;
  pendingDoc = null;
  draw();
  if (before !== current) {
    scrollTo(0, 0);
    $('h1')?.focus({ preventScroll: true });
  }
}

let toastTimer;
function toast(text, withUndo) {
  $('#toast').innerHTML = `<span>${h(text)}</span>${withUndo ? '<button data-undo="1">Undo</button>' : ''}`;
  clearTimeout(toastTimer);
  const hide = () => {
    if ($('#toast').contains(document.activeElement)) { toastTimer = setTimeout(hide, 3000); return; } // don't vanish under the keyboard
    $('#toast').innerHTML = '';
    if (withUndo) undo = null;
  };
  toastTimer = setTimeout(hide, withUndo ? 9000 : 5000);
  if (withUndo && usingKeys) focus('[data-undo]');
}

// ---- moves, with the questions some of them need ----
let onAnswer = null;
function ask(html, fn) {
  onAnswer = fn;
  $('#askForm').innerHTML = html;
  $('#ask').showModal();
}
const cancelButton = id => `<button class="btn" type="button" data-close="${id}">Cancel</button>`;

// Run a change that can be undone. With `later`, the Undo offer waits until the email box closes.
let undoAfterMail = '';
function movable(c, fn, message, later = false) {
  const before = copy(c);
  const changes = change(c, () => fn() || []) || [];
  undo = { id: c.id, before, version: c.version };
  const text = [message(), ...(Array.isArray(changes) ? changes : [])].join('. ') + '.';
  if (later) undoAfterMail = text; else toast(text, true);
}

function undoMove() {
  const c = undo && find(undo.id);
  if (!c || c.version !== undo.version) { toast('This client has changed since, so it can’t be undone.'); return; }
  const { before } = undo, { history, emails } = c;
  change(c, () => {
    Object.assign(c, before, { history, emails, version: c.version });
    R.say(c, 'Move undone');
  });
  toast('Undone');
}

// A request after approval doesn't change the stage or the API status
function askAfterApproval(c) {
  const open = R.askedDocs(c).length || R.docsToCheck(c).length;
  if (open) return toast(`${c.name} already has an open request. Mark another document Wrong in the list if needed.`);
  ask(`<h2 id="at">Which document is needed?</h2><p class="soft">${h(c.name)} stays in ${R.stageOf(c)}. A request after approval doesn’t change the API status.</p>
    <label class="f">Document<select name="doc">${c.docs.map((d, i) => `<option value="${i}">${h(d.name)}</option>`).join('')}</select></label>
    <label class="f">What is wrong with it?<input name="why" list="reasons" required maxlength="200"></label>
    <label class="f">Who asked?<select name="who"><option value="team">Our team</option><option value="bank">The bank</option></select></label>
    <div class="end">${cancelButton('ask')}<button class="btn go" value="ok">Save and write email</button></div>`, (v, f) => {
    movable(c, () => R.setDocument(c, +f.get('doc'), 'Wrong', String(f.get('why')).trim(), f.get('who')), () => `Request added to ${c.name}`, true);
    openMail(c, 'fix');
  });
}

function startMove(id, to) {
  const c = find(id), from = R.stageOf(c);
  if (from === to) return;
  const no = R.canMove(c, to);
  if (no) return toast(no);
  if (to === 'Rejected') return askReject(c, from === 'Bank review' ? 'bank' : 'team');
  if (to === 'Fix needed' && R.isApproved(c)) return askAfterApproval(c);
  const go = (first = () => {}, later = false) => movable(c, () => { first(); return R.moveTo(c, to); }, () => `${c.name} moved to ${to}`, later);

  if (to === 'Fix needed' && !R.wrongDocs(c).length) {
    return ask(`<h2 id="at">Which document is wrong?</h2><label class="f">Document<select name="doc">${c.docs.map((d, i) => `<option value="${i}">${h(d.name)}</option>`).join('')}</select></label><label class="f">What is wrong with it?<input name="why" list="reasons" required maxlength="200"></label><div class="end">${cancelButton('ask')}<button class="btn go" value="ok">Move and write email</button></div>`, (v, f) => {
      const d = c.docs[+f.get('doc')], reason = String(f.get('why')).trim();
      go(() => { Object.assign(d, { status: 'Wrong', reason, askedBy: 'team' }); R.say(c, `${d.name} marked wrong: ${reason}`); }, true);
      openMail(c, 'fix');
    });
  }
  const { open, fixed } = R.unfinished(c, to);
  if (!open.length && !fixed.length) return go();
  ask(`<h2 id="at">Move ${h(c.name)} to ${to}?</h2><p>These aren’t finished yet:</p><ul class="warn">${[...fixed, ...open].map(x => `<li>${h(x)}</li>`).join('')}</ul>${fixed.length ? '<p class="soft small">Some of these need fixing in the client’s details first.</p>' : ''}<div class="end">${cancelButton('ask')}<button class="btn" value="any">Move anyway</button>${fixed.length ? '' : '<button class="btn go" value="done">They are done now, move</button>'}</div>`,
    v => go(() => (v === 'done' ? R.finishAll(c, to) : R.say(c, 'Moved with open items: ' + [...fixed, ...open].join(', ')))));
}

// One box for every way to say no
function askReject(c, by) {
  const bankToo = R.bankCanRefuse(c);
  if (!bankToo) by = 'team';
  const live = !!c.firstPayment, inBank = R.stageOf(c) === 'Bank review', pick = c.localPayouts ? 'without' : live ? 'stop' : 'another';
  const outcome = (value, title, text) => `<label><input type="radio" name="outcome" value="${value}" ${value === pick ? 'checked' : ''}><b>${title}</b><span class="soft small">${text}</span></label>`;
  ask(`<h2 id="at">Who said no to ${h(c.name)}?</h2>
    <label class="f">Who said no?<select name="by"><option value="team">Our team</option>${bankToo ? `<option value="bank" ${by === 'bank' ? 'selected' : ''}>The bank</option>` : ''}</select></label>
    <label class="f">Reason<select name="reason" required><option value="">Choose a reason</option>${options(REJECT_REASONS)}</select></label>
    <label class="f"><span id="moreLabel">Details (optional)</span><textarea name="more" style="min-height:84px" maxlength="500"></textarea></label>
    ${bankToo ? `<fieldset class="choice" id="outcomes" ${by === 'bank' ? '' : 'hidden'}><legend>What happens next? Our team’s approval still stands, and a bank refusal usually ends USD for this client.</legend>${outcome('without', 'Continue without USD', c.localPayouts ? 'They can still use payouts that don’t need USD.' : 'Check first: this client didn’t ask for local payouts.')}${live ? '' : outcome('another', 'Try another bank', inBank ? 'Stays in Bank review with a new time limit.' : 'Goes back to Bank review with a new time limit.')}${outcome('stop', 'Stop onboarding', 'Moves the client to Rejected.')}</fieldset>` : ''}
    <p class="soft small">This note stays in this dashboard. It is never put in an email.</p>
    <div class="end">${cancelButton('ask')}<button class="btn urgent" value="ok" id="rejectGo">${by === 'bank' ? 'Save the bank’s decision' : 'Reject client'}</button></div>`, (v, f) => {
    const who = f.get('by'), reason = f.get('reason'), more = String(f.get('more'));
    if (who === 'team') {
      movable(c, () => R.rejectByTeam(c, reason, more), () => `${c.name} moved to Rejected`, true);
      return openMail(c, reason === 'Client withdrew' ? 'withdrawn' : 'stopped'); // tell the client, without the reason
    }
    const next = f.get('outcome');
    movable(c, () => R.bankRefuses(c, next, reason, more), () => ({ another: `${c.name} is now with another bank`, without: `${c.name} continues without USD`, stop: `${c.name} moved to Rejected` })[next], true);
    openMail(c, { another: 'bankAnother', without: 'bankUsdOff', stop: 'stopped' }[next]); // tell the client, without the reason
  });
}

$('#askForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = new FormData(e.target), fn = onAnswer;
  if (!fn) return;
  const blank = name => f.has(name) && !String(f.get(name)).trim();
  if (blank('why')) { e.target.why.value = ''; e.target.reportValidity(); return; }
  if (f.get('reason') === 'Other' && blank('more')) { e.target.more.value = ''; e.target.reportValidity(); return; }
  onAnswer = null;
  $('#ask').close();
  fn(e.submitter?.value || 'ok', f);
});

// ---- email ----
let passcode = '';   // kept only while this page is open
let sendTo = '';
let mail = null;
function openMail(c, kind) {
  const m = draft(c, kind);
  mail = { id: c.id, kind, key: crypto.randomUUID(), sent: null, busy: false, start: m.subject + m.body };
  $('#mailForm').innerHTML = `<h2 id="mt">Review and send</h2>
    <label class="f">Email type<select id="mailKind">${Object.entries(KINDS).map(([k, label]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <div class="to"><span><span class="soft">${recipientLabel(kind)} (made up):</span> ${h(m.intendedTo)}</span>${SEND_URL ? `<div class="grid"><label class="f">Send the demo copy to<input id="mailTo" type="email" autocomplete="email" placeholder="Your own email" value="${h(sendTo)}"></label><label class="f">Passcode<input id="mailPass" type="password" autocomplete="off" value="${h(passcode)}"></label></div>` : ''}<span class="small soft" id="mailNote"></span></div>
    <label class="f">Subject<input id="mailSubject" value="${h(m.subject)}"></label><label class="f">Message<textarea id="mailBody">${h(m.body)}</textarea></label>
    <p class="hot" id="mailError" role="alert"></p>
    <div class="end"><button class="btn" type="button" data-mailcancel="1">Cancel</button><button class="btn go" id="mailGo">Send</button></div>`;
  mailNote();
  if (!$('#mail').open) $('#mail').showModal();
}
function mailNote() {
  const real = SEND_URL && $('#mailPass')?.value.trim();
  $('#mailNote').textContent = real ? 'A real email will go to the address above.' : SEND_URL ? 'Without the passcode, sending is simulated and no email goes out.' : 'Sending is simulated. No email goes out.';
  $('#mailGo').textContent = real ? 'Send' : 'Send (simulated)';
}
const mailEdited = () => mail && $('#mailSubject') && $('#mailSubject').value + $('#mailBody').value !== mail.start;
function closeMail() {
  if (mailEdited() && !confirm('Discard the changes to this email?')) return false;
  $('#mail').close();
  return true;
}
$('#mail').addEventListener('cancel', e => { e.preventDefault(); closeMail(); });
$('#mailForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!mail || mail.busy) return;
  const box = mail, c = find(box.id), subject = $('#mailSubject').value.trim(), body = $('#mailBody').value.trim();
  const to = $('#mailTo')?.value.trim() || '', pass = $('#mailPass')?.value.trim() || '';
  const error = checkEmail({ subject, body }) || (pass && !isEmail(to) ? 'Type the email address that should get the demo copy.' : '');
  $('#mailError').textContent = error;
  if (error) return;
  sendTo = to;
  passcode = pass;
  // A changed email is a new email, even if the last attempt's answer was lost
  const content = [to, subject, body].join('\n');
  if (box.sent !== null && box.sent !== content) box.key = crypto.randomUUID();
  box.sent = content;
  box.busy = true;
  $('#mailGo').disabled = true;
  $('#mailGo').textContent = 'Sending…';
  const m = draft(c, box.kind);
  const result = await sendEmail({ url: SEND_URL, passcode: pass, to, subject, body, intendedTo: m.intendedTo, sendKey: box.key });
  box.busy = false;
  const now = find(box.id); // the list may have been reloaded while we waited
  if (now && result.state !== 'failed') {
    undo = null;
    undoAfterMail = '';
    change(now, () => R.recordEmail(now, { kind: box.kind, subject, body, intendedTo: m.intendedTo, label: m.label, state: result.state }));
  }
  if (mail !== box) return toast(result.message);
  if (result.state === 'failed') {
    $('#mailGo').disabled = false;
    mailNote();
    $('#mailError').textContent = result.message;
    return;
  }
  mail = null;
  $('#mail').close();
  toast(result.message);
});
$('#mail').addEventListener('close', () => {
  mail = null;
  if (undoAfterMail && undo) toast(undoAfterMail, true);
  undoAfterMail = '';
});

// ---- add and edit ----
let editingId = null;
function openEdit(c) {
  editingId = c?.id || null;
  const v = c || { type: 'LLC', risk: 'standard', owner: 'Farhan', needsUsd: true, localPayouts: false, activity: 'none' };
  const field = (k, label, required, type = 'text', extra = '') => `<label class="f">${label}${required ? '' : type === 'date' ? ' (optional)' : ' (optional for now)'}<input name="${k}" type="${type}" value="${h(v[k])}" maxlength="120" ${required ? 'required' : ''} ${extra}></label>`;
  const pick = (k, label, pairs) => `<label class="f">${label}<select name="${k}">${pairs.map(([value, text]) => `<option value="${value}" ${v[k] === value ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  const tick = (k, label) => `<label class="tick"><input type="checkbox" name="${k}" ${v[k] ? 'checked' : ''}>${label}</label>`;
  const same = list => list.map(x => [x, x[0].toUpperCase() + x.slice(1)]);
  $('#editForm').innerHTML = `<h2 id="et">${c ? 'Edit client' : 'Add client'}</h2>
    <p class="soft">Use made-up details only.</p>
    <div class="grid">${field('name', 'Legal name', 1)}${field('country', 'Country of registration', 1, 'text', 'list="countries" autocomplete="off"')}${c ? '' : pick('type', 'Business type', TYPES.map(x => [x, x]))}${pick('risk', 'Risk level', same(Object.keys(REVIEW_LIMITS)))}${field('contact', 'Contact name', 1)}${field('email', 'Contact email', 1, 'email')}${field('owner', 'Owner on our team', 1)}${field('phone', 'Phone')}${field('website', 'Website')}${field('registration', 'Registration number')}${field('volume', 'Expected monthly volume')}${field('currencies', 'Currencies')}${c ? field('regExpiry', 'Registration document expires', 0, 'date') + field('idExpiry', 'An owner’s ID expires', 0, 'date') : ''}</div>
    <p class="small soft" style="margin-top:-6px">Phone, website and registration number are needed before the client can leave Company details.</p>
    ${pick('activity', 'Business activity', Object.entries(ACTIVITIES))}<p class="small soft" id="activityHelp" style="margin-top:-8px">${ACTIVITY_HELP[v.activity]}</p>
    <div class="grid">${c?.needsUsd ? '' : tick('needsUsd', c ? 'Add USD (the bank reviews it after our approval)' : 'Needs USD (adds a bank review)')}${tick('localPayouts', 'Needs local payouts')}${tick('usesApi', 'Uses the API')}${tick('companyOwner', 'Another company owns part of it')}</div>
    <p class="soft small">The document list follows the business type, country, ownership and activity. Country checks use EngageX Pay’s coverage page from ${COVERAGE_DATE}.</p>
    <div class="end">${cancelButton('edit')}<button class="btn go">${c ? 'Save' : 'Add client'}</button></div>`;
  $('#edit').showModal();
}
$('#editForm').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target, data = new FormData(form), fields = {};
  for (const el of form.elements) if (el.name) fields[el.name] = el.type === 'checkbox' ? data.has(el.name) : String(data.get(el.name)).trim();
  const gap = ['name', 'country', 'contact', 'email', 'owner'].find(k => !fields[k]);
  if (gap) { form.elements[gap].value = ''; form.reportValidity(); return; }
  const c = editingId && find(editingId);
  if (editingId && !c) { $('#edit').close(); return toast('This client no longer exists.'); }
  $('#edit').close();
  if (c) {
    change(c, () => R.editClient(c, fields));
    focus('[data-edit]');
  } else {
    const next = Math.max(0, ...clients.map(x => +x.id.slice(1) || 0)) + 1;
    const n = R.newClient({ id: 'C' + String(next).padStart(2, '0'), ...fields });
    clients.push(n);
    undo = null;
    save(clients);
    openClient(n.id);
  }
  toast('Saved');
});

// ---- clicks, menus, keys ----
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset, c = find(d.id || current);
  if (d.undo) undoMove();
  else if (d.reset) ask(`<h2 id="at">Reset the demo?</h2><p>This brings back the 12 sample clients and clears your changes in this browser.</p><div class="end">${cancelButton('ask')}<button class="btn go" value="ok">Reset</button></div>`, () => { clients = reset(); undo = null; Object.assign(view, { q: '', stage: '', waiting: '', owner: '', only: false, focus: '' }); openClient(null); toast('Sample clients are back'); });
  else if (d.focus) { view.focus = view.focus === d.focus ? '' : d.focus; drawHome(); focus(`[data-focus=${d.focus}]`); }
  else if (d.clearfocus) { view.focus = ''; drawHome(); focus('[data-focus=open]'); }
  else if (d.seg) {
    if (d.seg === 'mode') { view.mode = d.v; openClient(null); } else { view.only = d.v === 'true'; drawHome(); }
    focus(`[data-seg=${d.seg}][data-v=${d.v}]`);
  }
  else if (d.open) openClient(d.open);
  else if (d.home) openClient(null);
  else if (d.new) openEdit(null);
  else if (d.edit) openEdit(c);
  else if (d.mailcancel) closeMail();
  else if (d.close) $('#' + d.close).close();
  else if (d.step) startMove(current, d.step);
  else if (d.act === 'open') { if (current !== c.id) openClient(c.id); else focus('.doc .Wrong, .doc select'); }
  else if (d.act === 'review') startMove(c.id, 'Compliance review');
  else if (d.act === 'restrict') movable(c, () => R.restrict(c), () => `${c.name} is restricted`);
  else if (d.act === 'expired') { movable(c, () => R.requestExpired(c), () => 'The expired document is now a request', true); openMail(c, 'fix'); }
  else if (d.reassessed) { change(c, () => R.reassessed(c)); toast('Reassessment recorded'); }
  else if (d.act === 'offboard') { change(c, () => R.startOffboarding(c)); toast('Added to history'); }
  else if (d.act) openMail(c, d.act);
  else if (d.cancel) { pendingDoc = null; draw(); focus('#d' + d.cancel); }
  else if (d.wrong) {
    const why = $('#why').value.trim(), who = $('#whoAsked')?.value || 'team', n = +d.wrong;
    if (!why) { focus('#why'); toast('Say what is wrong, so the client knows what to fix'); return; }
    pendingDoc = null;
    change(c, () => R.setDocument(c, n, 'Wrong', why, who));
    if (R.stageOf(c) !== 'Rejected') openMail(c, 'fix');
  }
  else if (d.note) {
    const text = $('#note').value.trim();
    if (text) { $('#note').value = ''; change(c, () => R.say(c, text)); focus('#note'); }
  }
});

document.addEventListener('change', e => {
  const t = e.target, d = t.dataset, c = find(current);
  if (d.filter) { view[d.filter] = t.value; drawRows(); }
  else if (d.move) { const to = t.value; t.value = ''; if (to) startMove(d.move, to); }
  else if (t.id === 'mailKind') {
    const kind = t.value, box = mail;
    if (mailEdited() && !confirm('Changing the type replaces your edits. Continue?')) { t.value = box.kind; return; }
    openMail(find(box.id), kind);
    focus('#mailKind');
  }
  else if (t.name === 'activity') $('#activityHelp').textContent = ACTIVITY_HELP[t.value];
  else if (t.name === 'reason') {
    const other = t.value === 'Other';
    t.form.more.required = other;
    $('#moreLabel').textContent = other ? 'Details' : 'Details (optional)';
  }
  else if (t.name === 'by') {
    const bank = t.value === 'bank';
    if ($('#outcomes')) $('#outcomes').hidden = !bank;
    $('#rejectGo').textContent = bank ? 'Save the bank’s decision' : 'Reject client';
  }
  else if (t.id === 'api') {
    const to = t.value;
    if (to === 'REJECTED') { draw(); focus('#api'); askReject(c, 'team'); return; }
    if (to === 'ACTION_REQUIRED' && R.isApproved(c)) { draw(); focus('#api'); askAfterApproval(c); return; }
    movable(c, () => { R.setApiStatus(c, to); }, () => `API status is now ${to}`);
    focus('#api');
  }
  else if (t.id === 'bank') {
    const to = t.value;
    if (to === 'REJECTED' && R.bankCanRefuse(c)) { draw(); focus('#bank'); askReject(c, 'bank'); return; }
    movable(c, () => { R.setBankDecision(c, to); }, () => `Bank decision is now ${to}`);
    focus('#bank');
  }
  else if (d.doc) {
    const n = +d.doc;
    if (t.value === 'Wrong') { pendingDoc = n; draw(); focus('#why'); return; }
    pendingDoc = null;
    change(c, () => R.setDocument(c, n, t.value));
    focus('#d' + n);
  }
  else if (d.tick) {
    const error = change(c, () => R.setTick(c, d.tick, t.checked, d.label));
    if (error) toast(error);
    focus('#t-' + d.tick);
  }
  else if (d.first) { const on = t.checked; t.checked = !on; startMove(c.id, on ? 'Live' : 'Going live'); }
});

document.addEventListener('input', e => {
  if (e.target.id === 'q') { view.q = e.target.value; drawRows(); }
  if (e.target.id === 'mailPass') mailNote();
});
document.addEventListener('keydown', e => {
  const t = e.target;
  // Arrow keys on a closed menu would choose at once; open the list instead
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && t.matches?.('[data-move], [data-doc], #api, #bank')) {
    let open = false;
    try { open = t.matches(':open'); } catch { /* older browser */ }
    if (!open) {
      e.preventDefault();
      try { t.showPicker(); } catch { /* not allowed here; the menu still works with Enter or Space */ }
    }
    return;
  }
  if (e.key !== 'Enter' || e.isComposing) return;
  if (t.id === 'note') $('[data-note]').click();
  if (t.id === 'why') $('[data-wrong]').click();
});
$('#ask').addEventListener('close', () => { onAnswer = null; });

// ---- dragging ----
let dragging = null;
const dropSpot = e => e.target.closest?.('[data-lane], .steps li');
const unmark = () => document.querySelectorAll('.over, .no, .drag').forEach(x => x.classList.remove('over', 'no', 'drag'));
document.addEventListener('dragstart', e => {
  const t = e.target.closest?.('[data-tile]');
  if (!t) return;
  dragging = t.dataset.tile;
  e.dataTransfer.setData('text/plain', dragging);
  e.dataTransfer.effectAllowed = 'move';
  t.classList.add('drag');
  if (R.canMove(find(dragging), 'Bank review')) $('[data-lane="Bank review"]')?.classList.add('no');
});
document.addEventListener('dragover', e => {
  const s = dropSpot(e);
  if (!dragging || !s) return;
  e.preventDefault();
  if (!s.classList.contains('over')) {
    document.querySelectorAll('.over').forEach(x => x.classList.remove('over'));
    s.classList.add('over');
  }
});
document.addEventListener('drop', e => {
  const s = dropSpot(e);
  if (!dragging || !s) return;
  e.preventDefault();
  const id = dragging, to = s.dataset.lane || s.querySelector('[data-step]').dataset.step;
  dragging = null;
  unmark();
  startMove(id, to);
});
document.addEventListener('dragend', () => { dragging = null; unmark(); });

// ---- start ----
$('#reasons').innerHTML = WRONG_REASONS.map(x => `<option value="${h(x)}">`).join('');
document.body.insertAdjacentHTML('beforeend', `<datalist id="countries">${COUNTRIES.map(x => `<option value="${h(x)}">`).join('')}</datalist>`);
addEventListener('hashchange', route);
// Another tab changed the list: reload it, but leave a half-written email or edit open
onOtherTab(() => {
  clients = load();
  undo = null;
  if ($('#ask').open) $('#ask').close();
  draw();
});
route();
