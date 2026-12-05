// The onboarding rules. Plain functions: a client and today's date in, answers or a changed client out.
// The screens and the tests both use these. Day counts, "late" and the next action are never saved.
import { TODAY, STAGES, LIMITS, REVIEW_LIMITS, REPLY_DAYS, RENEW_DAYS, FIX_DAYS, INTERNAL, documentsFor } from './settings.js';
import { countryClass } from './countries.js';

// ---- dates ----
const at = s => new Date(s + 'T12:00:00Z');
export const calendarDays = (from, to = TODAY) => Math.round((at(to) - at(from)) / 864e5);
export const addDays = (from, n) => new Date(+at(from) + n * 864e5).toISOString().slice(0, 10);
export function businessDays(from, to = TODAY) {
  let n = 0;
  const d = at(from), end = at(to);
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6) n++;
  }
  return n;
}
// The date n business days after `from`
export function addBusinessDays(from, n) {
  const d = at(from);
  while (n > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6) n--;
  }
  return d.toISOString().slice(0, 10);
}
export const niceDate = s => at(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const plural = (n, word = 'day') => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- facts about a client ----
export const wrongDocs = c => c.docs.filter(d => d.status === 'Wrong');
export const missingDocs = c => c.docs.filter(d => d.status === 'Missing');
export const wantsUsd = c => c.needsUsd && !c.usdOff; // usdOff: the bank said no and we carried on without USD
export const fixDays = c => (c.risk === 'high' || c.risk === 'politically exposed' ? FIX_DAYS.urgent : FIX_DAYS.normal);
export const rejectText = r => (r.reason === 'Other' ? r.details : r.reason + (r.details ? ` (${r.details})` : ''));

// Once we have approved a client, a new request doesn't change the API status.
export const isApproved = c => c.apiStatus === 'APPROVED' && !c.rejected;

// What the client has to send back. While a request is open, a missing document is part of it too.
export const askedDocs = c => c.docs.filter(d => d.status === 'Wrong' || (d.status === 'Missing' && c.fixStarted && (c.apiStatus === 'ACTION_REQUIRED' || c.apiStatus === 'APPROVED')));
// New copies that arrived after approval. Our team has to accept them before the request closes.
export const docsToCheck = c => c.docs.filter(d => d.recheck);

export const missingDetails = c => [['phone', 'Phone'], ['website', 'Website'], ['registration', 'Registration number']].filter(([k]) => !c[k]).map(([, label]) => label);

// Reasons to stop and think that nobody can tick away
export function warnings(c) {
  const country = countryClass(c.country), out = [];
  if (c.activity === 'prohibited') out.push({ stop: true, short: 'Prohibited business activity', text: 'EngageX Pay doesn’t allow this type of business. Check with compliance before going further.' });
  if (country === 'prohibited') out.push({ stop: true, short: 'Prohibited country', text: `EngageX Pay lists ${c.country} as prohibited for USD and doesn’t provide services there, apart from rare approved exceptions.` });
  if (country === 'restricted') out.push({ stop: true, short: 'Restricted country', text: `EngageX Pay lists ${c.country} as restricted for USD. It needs a pre-authorised programme.` });
  if (country === 'noUsd' && c.needsUsd) out.push({ stop: true, short: 'USD accounts aren’t available in this country', text: `EngageX Pay doesn’t support USD accounts for ${c.country}.` });
  if (country === 'extra' && c.needsUsd) out.push({ short: 'Country needs extra checks', text: `EngageX Pay lists ${c.country} under Enhanced Monitoring for USD: expect deeper checks and ongoing monitoring.` });
  if (country === 'unknown') out.push({ short: 'Country not recognised', text: `“${c.country}” isn’t on EngageX Pay’s country list. Check the spelling.` });
  return out;
}

// A live client who asked for USD later waits for the bank while staying Live
export const usdPending = c => !!c.firstPayment && isApproved(c) && wantsUsd(c) && c.bankDecision !== 'APPROVED';

// Documents with an expiry date that is close or past, for approved clients
const EXPIRES = [['regExpiry', ['REGISTRATION_DOCUMENT', 'FORMATION_DOCUMENT', 'PROOF_OF_TAX_IDENTIFICATION', 'CONSTITUTIONAL_DOCUMENT']], ['idExpiry', [null]]];
export function expiring(c, today = TODAY) {
  if (!isApproved(c)) return [];
  return EXPIRES.map(([field, codes]) => {
    const doc = codes.map(code => c.docs.find(d => d.code === code)).find(Boolean);
    return c[field] && doc && calendarDays(today, c[field]) <= RENEW_DAYS ? { field, date: c[field], doc } : null;
  }).filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1));
}

export const goLiveItems = c => [
  ['agreement', 'Agreement signed'],
  ...(c.usesApi ? [['testing', 'Testing finished'], ['keys', 'Live API keys issued']] : []),
  ...(wantsUsd(c) ? [['usdAccount', 'USD account issued']] : []),
  ...(c.localPayouts ? [['topUp', 'Top-up received']] : []),
];

export function stageOf(c) {
  if (c.apiStatus === 'REJECTED' || c.rejected) return 'Rejected';
  if (c.firstPayment) return 'Live';
  if (c.apiStatus === 'ACTION_REQUIRED') return 'Fix needed';
  if (['PROCESSING', 'REVIEWING', 'IN_COMPLIANCE'].includes(c.apiStatus)) return 'Compliance review';
  if (c.apiStatus === 'ASSOCIATED_PARTIES_REMAINING') return 'Documents';
  if (c.apiStatus === 'INCOMPLETE') return c.detailsDone ? 'Documents' : 'Company details';
  return wantsUsd(c) && c.bankDecision !== 'APPROVED' ? 'Bank review' : 'Going live';
}

// Fix needed is counted in calendar days, everything else in business days
export const daysInStage = (c, stage, today = TODAY) =>
  c.visits.filter(v => v.stage === stage).reduce((n, v) => n + (stage === 'Fix needed' ? calendarDays : businessDays)(v.from, v.to || today), 0);

export const readyForReview = c => stageOf(c) === 'Documents' && !missingDocs(c).length && !wrongDocs(c).length && c.ticks.terms;

const counts = m => m.state === 'sent' || m.state === 'simulated';

function nextAction(c, s, used, limit, late, today) {
  if (s === 'Rejected') return { label: 'Rejected' };

  if (c.fixStarted) {
    const asked = askedDocs(c);
    if (!asked.length) return { kind: 'open', button: docsToCheck(c).length ? 'Check new document' : 'Choose wrong document' };
    const day = calendarDays(c.fixStarted, today), when = fixDays(c);
    const sent = c.emails.filter(m => counts(m) && m.round === c.fixRound);
    if (day >= when.offboard) return c.offboardOn ? { label: 'Offboarding review started' } : { kind: 'offboard', button: 'Start offboarding review' }; // the last step; compliance takes it from here
    const warned = sent.some(m => m.kind === 'final') && sent.some(m => m.kind === 'escalate'); // warned, and compliance told
    if (day >= when.restrict && warned) return c.restrictedOn ? { label: 'Restricted until fixed', due: addDays(c.fixStarted, when.offboard) } : { kind: 'restrict', button: 'Restrict account' };
    const kind = day >= when.final ? 'final' : day >= when.remind ? 'remind' : 'fix';
    // A document marked wrong after the last email hasn't been asked for yet
    const everyoneAsked = asked.every(d => sent.some(m => m.docs?.includes(d.name)));
    if (!sent.some(m => m.kind === kind) || !everyoneAsked) return { kind, button: { fix: 'Ask for correct one', remind: 'Send reminder', final: 'Send final warning' }[kind] };
    if (kind === 'final' && !sent.some(m => m.kind === 'escalate')) return { kind: 'escalate', button: 'Tell compliance' };
    const nextDay = [when.remind, when.final, when.restrict, when.offboard].find(t => t > day);
    return { label: 'Waiting for reply', due: addDays(c.fixStarted, nextDay) };
  }

  if (readyForReview(c)) return { kind: 'review', button: 'Start compliance review' };

  // A live client changed its business: compliance reassesses
  if (c.reassess) return c.emails.some(m => counts(m) && m.kind === 'reassess' && m.date >= c.reassess.since) ? { label: 'Waiting for compliance', due: addBusinessDays(today, 1) } : { kind: 'reassess', button: 'Ask compliance to reassess' };

  // A document on file is about to expire
  const exp = expiring(c, today);
  if (exp.length) {
    if (exp.some(e => e.date <= today)) return { kind: 'expired', button: 'Request the expired document' };
    const asked = c.emails.some(m => counts(m) && m.kind === 'renew' && m.date >= addDays(exp[0].date, -RENEW_DAYS));
    return asked ? { label: 'Waiting for renewed document', due: exp[0].date } : { kind: 'renew', button: 'Ask for renewed document' };
  }

  const visit = c.visits.at(-1);
  const askedToday = kind => c.emails.some(m => counts(m) && m.kind === kind && m.date === today);
  const tomorrow = addBusinessDays(today, 1);
  if (s === 'Compliance review' && used >= limit) return askedToday('reviewer') ? { label: 'Asked today', due: tomorrow } : { kind: 'reviewer', button: 'Ask reviewer for update' };
  if ((s === 'Bank review' || usdPending(c)) && late) return askedToday('bankask') ? { label: 'Asked today', due: tomorrow } : { kind: 'bankask', button: 'Ask bank for update' };
  if (late) {
    const last = c.emails.filter(m => counts(m) && !INTERNAL[m.kind] && m.kind !== 'update' && m.date >= visit.from).map(m => m.date).sort().at(-1);
    if (last && businessDays(last, today) < REPLY_DAYS) return { label: 'Waiting for reply', due: addBusinessDays(last, REPLY_DAYS), chased: last };
    return { kind: { 'Company details': 'details', 'Documents': 'missing', 'Going live': 'golive' }[s], button: 'Send reminder' };
  }
  if (usdPending(c)) return { label: 'Bank reviewing USD', due: addBusinessDays(today, limit - used + 1) };
  if (s === 'Live' || limit === null) return { label: s === 'Live' ? 'Live' : 'On track' };
  // On track: the next step falls due when the stage reaches its limit (review) or passes it (the rest)
  return { label: 'On track', due: s === 'Compliance review' ? addBusinessDays(today, limit - used) : addBusinessDays(today, limit - used + 1) };
}

function problemOf(c, s, used, limit, late, chased) {
  if (s === 'Rejected') return `${c.rejected?.by === 'bank' ? 'The bank' : 'Our team'} said no${c.rejected ? ': ' + rejectText(c.rejected) : ''}`;
  const stop = warnings(c).find(w => w.stop);
  if (stop) return stop.short;
  if (c.fixStarted) {
    const asked = askedDocs(c), check = docsToCheck(c);
    if (asked.length) return asked.map(d => `${d.name}: ${d.status === 'Wrong' ? d.reason : 'not received'}`).join('. ');
    return check.length ? `New copy to check: ${check.map(d => d.name).join(', ')}` : 'Document not chosen yet';
  }
  if (c.reassess) return `Business activity changed to “${c.reassess.to}”: reassessment needed`;
  const exp = expiring(c);
  if (exp.length) return exp.map(e => `${e.doc.name} ${e.date <= TODAY ? 'expired' : 'expires'} ${niceDate(e.date)}`).join('. ');
  const missing = s === 'Company details' ? 0 : missingDocs(c).length;
  if (usdPending(c) && !late) return 'USD bank review in progress';
  if (late) return `${plural(used - limit)} past the limit${chased ? '. Reminder already sent' : ''}`;
  if (s === 'Compliance review' && used === limit) return 'Review is due today';
  if (s === 'Company details' && missingDetails(c).length) return 'Still needed: ' + missingDetails(c).join(', ').toLowerCase();
  if (missing) return `${plural(missing, 'document')} missing`;
  if (readyForReview(c)) return 'Everything is in';
  return s === 'Documents' && !c.ticks.terms ? 'Terms not accepted yet' : '';
}

// The newest thing someone did, leaving out lines the system adds as a side effect
export function lastAction(c) {
  const e = [...c.history].reverse().find(x => x.by !== 'System' || /^(Moved to|Client added)/.test(x.text));
  return e ? { date: e.date, text: e.text.replace(/^Email (sent|simulated): /, (m, how) => (how === 'sent' ? 'Sent: ' : 'Simulated: ')) } : null;
}

// Everything the screens show about a client that isn't saved
export function describe(c, today = TODAY) {
  const stage = stageOf(c), done = stage === 'Live' || stage === 'Rejected';
  let used = null, limit = null;
  const asked = askedDocs(c), checking = !asked.length && docsToCheck(c).length > 0;
  if (stage !== 'Rejected' && c.fixStarted && !checking) {
    // The client has a deadline to answer, whatever stage they are in
    used = calendarDays(c.fixStarted, today);
    limit = fixDays(c).reply;
  } else if (stage === 'Compliance review') {
    used = daysInStage(c, stage, today);
    // Each request for information adds a day. One opened and closed on the same day was a slip.
    limit = REVIEW_LIMITS[c.risk] + c.visits.filter(v => v.stage === 'Fix needed' && v.to !== v.from).length;
  } else if (!done) {
    used = businessDays(c.visits.at(-1).from, today);
    limit = LIMITS[stage];
  } else if (usdPending(c)) {
    used = businessDays(c.usdSince || c.visits.at(-1).from, today);
    limit = LIMITS['Bank review'];
  }
  const late = limit !== null && used > limit;
  const waiting = stage === 'Rejected' ? 'Nobody' : checking || readyForReview(c) || (c.reassess && !c.fixStarted) ? 'Our team' : c.fixStarted || expiring(c, today).length ? 'Client' : usdPending(c) ? 'Bank'
    : { 'Live': 'Nobody', 'Compliance review': 'Our team', 'Bank review': 'Bank' }[stage] || 'Client';
  const next = nextAction(c, stage, used, limit, late, today);
  return {
    stage, used, limit, late, waiting, done,
    action: next.kind ? next : null,
    label: next.kind ? next.button : next.label,
    urgent: ['final', 'escalate', 'restrict', 'offboard'].includes(next.kind),
    request: stage !== 'Rejected' && c.fixStarted ? { day: calendarDays(c.fixStarted, today), reply: fixDays(c).reply, byBank: isApproved(c) && [...asked, ...docsToCheck(c)].some(d => d.askedBy === 'bank') } : null,
    restricted: stage !== 'Rejected' && !!c.restrictedOn,
    problem: problemOf(c, stage, used, limit, late, next.chased),
    due: next.kind ? today : next.due || null, // when the next step falls due
    last: lastAction(c),
    total: stage === 'Rejected' ? null : businessDays(c.visits[0].from, c.firstPayment || today),
  };
}

export function rank(c, today = TODAY) {
  const i = describe(c, today), share = i.limit ? i.used / i.limit : 0.5;
  const group = i.stage === 'Rejected' ? 0 : i.action ? (i.urgent ? 5 : 4) : i.late ? 3 : i.stage === 'Live' ? 1 : 2;
  return group * 1000 + Math.min(share * 100, 999);
}

export function headline(clients, today = TODAY) {
  const all = clients.map(c => describe(c, today)), open = all.filter(i => !i.done);
  const totals = all.filter(i => i.stage === 'Live').map(i => i.total).sort((a, b) => a - b), m = totals.length >> 1;
  return {
    onboarding: open.length,
    late: open.filter(i => i.late).length,
    typical: totals.length ? (totals.length % 2 ? totals[m] : (totals[m - 1] + totals[m]) / 2) : null,
    action: all.filter(i => i.action).length,
  };
}

// ---- changes ----
export const say = (c, text, by = 'You', today = TODAY, extra = {}) => c.history.push({ date: today, text, by, ...extra });

function enterStage(c, today, restart = false) {
  const stage = stageOf(c), visit = c.visits.at(-1);
  if (c.bankDecision !== 'APPROVED') c.ticks.usdAccount = false; // the account comes from that bank
  if (visit.stage === stage && !restart) return;
  visit.to = today;
  c.visits.push({ stage, from: today, to: null });
  if (visit.stage !== stage) say(c, 'Moved to ' + stage, 'System', today);
}

// Start or stop the clock on a request for a correct document
function updateRequest(c, today) {
  const open = c.apiStatus === 'ACTION_REQUIRED' || wrongDocs(c).length > 0 || docsToCheck(c).length > 0 || (c.apiStatus === 'APPROVED' && askedDocs(c).length > 0);
  if (open && !c.fixStarted) {
    c.fixStarted = today;
    c.fixRound++;
  }
  if (!open && c.fixStarted) {
    c.fixStarted = c.offboardOn = null;
    if (c.restrictedOn) {
      c.restrictedOn = null;
      say(c, 'Restriction lifted', 'System', today);
    }
  }
}

const acceptReceived = c => c.docs.forEach(d => { if (d.status === 'Received' && !d.recheck) d.status = 'Accepted'; });

export function setApiStatus(c, status, today = TODAY) {
  if (c.apiStatus === status) return;
  c.apiStatus = status;
  if (status !== 'REJECTED') c.rejected = null;
  if (status !== 'INCOMPLETE') c.detailsDone = true;
  if (status === 'APPROVED') acceptReceived(c);
  else {
    c.firstPayment = null;
    c.usdOff = false;
    if (c.needsUsd) c.bankDecision = 'PENDING';
  }
  if (status !== 'APPROVED') c.docs.forEach(d => { d.recheck = false; });
  updateRequest(c, today);
  say(c, 'API status changed to ' + status, 'You', today);
  enterStage(c, today);
}

// Documents is finished when everything is in and the terms are accepted
function advance(c, today) {
  if (readyForReview(c) && !warnings(c).some(w => w.stop)) setApiStatus(c, 'REVIEWING', today);
}

export function setDocument(c, index, status, reason = '', askedBy = 'team', today = TODAY) {
  const d = c.docs[index], outstanding = askedDocs(c).includes(d) || d.recheck;
  d.status = status;
  d.reason = status === 'Wrong' ? reason : '';
  if (status === 'Wrong') {
    d.askedBy = isApproved(c) ? askedBy : 'team';
    c.emails.forEach(m => { m.docs = m.docs.filter(n => n !== d.name); }); // the new reason hasn't been sent yet
  }
  // After approval the new copy is reviewed before the request closes
  d.recheck = status === 'Received' && outstanding && isApproved(c);
  say(c, `${d.name} marked ${status.toLowerCase()}${d.reason ? ': ' + d.reason : ''}${d.askedBy === 'bank' && d.reason ? ' (the bank asked)' : ''}`, 'You', today);
  if (status === 'Wrong' && stageOf(c) === 'Compliance review') setApiStatus(c, 'ACTION_REQUIRED', today);
  else if (c.apiStatus === 'ACTION_REQUIRED') {
    if (!askedDocs(c).length) setApiStatus(c, 'REVIEWING', today);
  } else {
    updateRequest(c, today);
    if (status !== 'Wrong') advance(c, today);
  }
}

// Returns an error message, or '' when it worked
export function setTick(c, key, on, label, today = TODAY) {
  if (on && key === 'keys' && !(c.ticks.agreement && c.ticks.testing)) return 'Live API keys come after the agreement is signed and testing is finished.';
  if (on && key === 'usdAccount' && c.bankDecision !== 'APPROVED') return 'The USD account comes after the bank approves the client.';
  c.ticks[key] = on;
  say(c, `${label}: ${on ? 'done' : 'not done'}`, 'You', today);
  if (!on && (key === 'agreement' || key === 'testing') && c.ticks.keys) {
    c.ticks.keys = false;
    say(c, 'Live API keys issued: not done', 'System', today);
  }
  if (key === 'terms') advance(c, today);
  return '';
}

export const canMove = (c, to) => (to === 'Bank review' && !c.needsUsd ? `${c.name} doesn’t need USD, so there is no bank review.` : '');

// What isn't finished yet if this client moves to a later stage. `fixed` items can't be ticked away.
export function unfinished(c, to) {
  const at = STAGES.indexOf(to);
  if (at < 1 || to === 'Fix needed') return { open: [], fixed: [] };
  const fixed = [
    ...missingDetails(c).map(x => `${x} is missing`),
    ...(at < 2 ? [] : warnings(c).filter(w => w.stop).map(w => w.short)),
  ];
  const open = at < 2 ? [] : [
    ...wrongDocs(c).map(d => `${d.name} is marked wrong`),
    ...missingDocs(c).map(d => `${d.name} is missing`),
    ...docsToCheck(c).map(d => `${d.name} has a new copy to check`),
    ...(c.ticks.terms ? [] : ['Terms aren’t accepted']),
    ...(to === 'Live' ? goLiveItems(c).filter(([k]) => !c.ticks[k]).map(([, label]) => `${label} isn’t ticked`) : []),
  ];
  return { open, fixed };
}
export function finishAll(c, to, today = TODAY) {
  c.docs.forEach(d => {
    if (d.status === 'Wrong' || d.status === 'Missing') Object.assign(d, { status: 'Received', reason: '' });
    if (d.recheck) Object.assign(d, { status: 'Accepted', recheck: false }); // "they are done now" includes our check
  });
  c.ticks.terms = true;
  if (to === 'Live') goLiveItems(c).forEach(([k]) => { c.ticks[k] = true; });
  say(c, 'Open items marked done', 'You', today);
}

// Move to a stage. The stage decides the API status and bank decision. Returns what changed, as text.
export function moveTo(c, to, today = TODAY) {
  const was = { api: c.apiStatus, bank: c.bankDecision, paid: c.firstPayment };
  c.apiStatus = { 'Company details': 'INCOMPLETE', 'Documents': 'INCOMPLETE', 'Compliance review': 'REVIEWING', 'Fix needed': 'ACTION_REQUIRED' }[to] || 'APPROVED';
  c.detailsDone = to !== 'Company details';
  c.rejected = null;
  if (to !== 'Going live' && to !== 'Live') c.usdOff = false;
  if (c.apiStatus !== 'APPROVED') c.docs.forEach(d => { d.recheck = false; });
  if (wantsUsd(c)) c.bankDecision = to === 'Going live' || to === 'Live' ? 'APPROVED' : 'PENDING';
  c.firstPayment = to === 'Live' ? c.firstPayment || today : null;
  if (c.apiStatus === 'APPROVED') acceptReceived(c);
  updateRequest(c, today);
  const changes = [];
  if (c.apiStatus !== was.api) changes.push('API status is now ' + c.apiStatus);
  if (c.bankDecision !== was.bank) changes.push('Bank decision is now ' + c.bankDecision);
  if (c.firstPayment && !was.paid) changes.push('First payment is set to today');
  changes.forEach(t => say(c, t, 'System', today));
  enterStage(c, today);
  return changes;
}

export const bankCanRefuse = c => wantsUsd(c) && c.apiStatus === 'APPROVED' && !c.rejected;

// Our team says no
export function rejectByTeam(c, reason, details = '', today = TODAY) {
  const r = { by: 'team', reason, details: details.trim() };
  say(c, 'Rejected by our team: ' + rejectText(r), 'You', today);
  setApiStatus(c, 'REJECTED', today);
  c.rejected = r;
}

// The bank says no. The client stays approved with us, so there are three ways on:
// 'another' bank, 'without' USD, or 'stop'.
export function bankRefuses(c, outcome, reason, details = '', today = TODAY) {
  const r = { by: 'bank', reason, details: details.trim() };
  if (outcome === 'stop') {
    say(c, 'Rejected by the bank: ' + rejectText(r), 'You', today);
    c.bankDecision = 'REJECTED';
    c.rejected = r;
    c.firstPayment = null;
    enterStage(c, today);
  } else if (outcome === 'without') {
    say(c, `The bank said no to USD: ${rejectText(r)}. Continuing without USD`, 'You', today);
    c.bankDecision = 'REJECTED';
    c.usdOff = true;
    enterStage(c, today);
  } else {
    say(c, `The bank said no: ${rejectText(r)}. Trying another bank`, 'You', today);
    c.bankDecision = 'PENDING';
    enterStage(c, today, true); // the new bank starts with a full time limit
  }
}

// Returns an error message, or '' when it worked. Refusals go through bankRefuses.
export function setBankDecision(c, decision, today = TODAY) {
  if (c.apiStatus !== 'APPROVED') return decision === 'PENDING' ? '' : 'The bank only decides after our team approves the client';
  c.bankDecision = decision;
  c.usdOff = false;
  c.rejected = null;
  if (decision !== 'APPROVED') c.firstPayment = null;
  say(c, 'Bank decision is now ' + decision, 'You', today);
  enterStage(c, today);
  return '';
}

export function recordEmail(c, { kind, subject, body, intendedTo, state, by = 'You', label }, today = TODAY) {
  const round = c.fixStarted ? c.fixRound : null;
  const asks = kind === 'fix' || kind === 'remind' || kind === 'final';
  c.emails.push({ kind, date: today, state, round, docs: asks ? askedDocs(c).map(d => d.name) : [] });
  if (state !== 'failed') say(c, `${state === 'simulated' ? 'Email simulated' : 'Email sent'}: ${label}`, by, today, { subject, body, to: intendedTo, state });
}

export function restrict(c, today = TODAY) {
  c.restrictedOn = today;
  say(c, `Account restricted: no correct document by day ${fixDays(c).restrict}`, 'You', today);
}
// The documents that expired become a normal request. The date is cleared until the new copy brings a new one.
export function requestExpired(c, today = TODAY) {
  for (const e of expiring(c, today).filter(x => x.date <= today)) {
    c[e.field] = '';
    setDocument(c, c.docs.indexOf(e.doc), 'Wrong', 'The document has expired', 'team', today);
  }
}

export function reassessed(c, today = TODAY) {
  say(c, `Compliance reassessed the account after the change to “${c.reassess.to}”`, 'You', today);
  c.reassess = null;
}

export function startOffboarding(c, today = TODAY) {
  c.offboardOn = today;
  say(c, `Offboarding review started: day ${fixDays(c).offboard} reached`, 'You', today);
}

// ---- making and editing clients ----

// Match the document list to the client's answers, keeping what is already recorded
export function syncDocuments(c) {
  const old = new Map((c.docs || []).map(d => [d.name, d]));
  c.docs = documentsFor(c).map(d => old.get(d.name) || { ...d, status: 'Missing', reason: '', askedBy: 'team', recheck: false });
}

function detailsComplete(c, today) {
  if (stageOf(c) === 'Company details' && !missingDetails(c).length) {
    c.detailsDone = true;
    enterStage(c, today);
  }
}

export function newClient(fields, today = TODAY) {
  const c = {
    contact: '', email: '', phone: '', website: '', registration: '', volume: '', currencies: '',
    needsUsd: true, localPayouts: true, usesApi: false, activity: 'none', companyOwner: false,
    detailsDone: false, apiStatus: 'INCOMPLETE', usdOff: false, rejected: null,
    fixStarted: null, fixRound: 0, firstPayment: null, restrictedOn: null, offboardOn: null, reassess: null, regExpiry: '', idExpiry: '', usdSince: null,
    ticks: { terms: false, agreement: false, testing: false, keys: false, usdAccount: false, topUp: false },
    visits: [{ stage: 'Company details', from: today, to: null }], emails: [], history: [], version: 1,
    ...fields,
  };
  c.bankDecision = c.needsUsd ? 'PENDING' : 'NOT NEEDED';
  syncDocuments(c);
  say(c, 'Client added', 'You', today);
  detailsComplete(c, today);
  return c;
}

export function editClient(c, fields, today = TODAY) {
  const had = askedDocs(c).length, gaps = missingDocs(c).length + wrongDocs(c).length;
  const was = { approved: isApproved(c), activity: c.activity, usd: c.needsUsd };
  Object.assign(c, fields);
  syncDocuments(c);
  say(c, 'Client information updated', 'You', today);
  // Approved clients must tell EngageX Pay when their business changes
  if (was.approved && fields.activity && fields.activity !== was.activity) {
    const names = { none: 'nothing to disclose', disclose: 'regulated or high risk', prohibited: 'prohibited' };
    c.reassess = { since: today, from: names[was.activity], to: names[c.activity] };
    say(c, `Business activity changed to “${c.reassess.to}”: compliance must reassess`, 'You', today);
  }
  // USD added later goes through a bank review; our approval stands
  if (!was.usd && c.needsUsd) {
    Object.assign(c, { usdOff: false, bankDecision: 'PENDING', usdSince: today });
    say(c, 'USD added: the bank reviews it after our approval', 'You', today);
    enterStage(c, today);
  }
  if (c.apiStatus === 'ACTION_REQUIRED') {
    if (had && !askedDocs(c).length) setApiStatus(c, 'REVIEWING', today);
  } else {
    updateRequest(c, today);
    if (gaps) advance(c, today); // only when the edit removed the last open document
    detailsComplete(c, today);
  }
}

// Turn a short sample from settings.js into a full client. `emailFor` writes the text of past emails.
export function sampleClient(s, emailFor) {
  const slug = s.name.toLowerCase().split(' ')[1], approved = s.apiStatus === 'APPROVED', live = !!s.firstPayment;
  const { visits, wrong, received, askedBy = 'team', emails = [], ...fields } = s;
  const c = newClient({
    contact: 'Sample contact', email: `ops@${slug}.example`, phone: '+1 555 0100', website: `https://${slug}.example`,
    registration: 'SAMPLE-' + s.id.slice(1), volume: '$100K to $500K', currencies: 'USD', ...fields,
  }, visits[0][1]);
  if (s.bankDecision) c.bankDecision = s.bankDecision;
  else if (c.needsUsd && approved) c.bankDecision = 'APPROVED';
  c.detailsDone = visits.length > 1;
  c.visits = visits.map(([stage, from], i) => ({ stage, from, to: visits[i + 1]?.[1] ?? null }));
  const have = visits.length > 2 ? c.docs.length : received || 0;
  c.docs.forEach((d, i) => { if (i < have) d.status = approved ? 'Accepted' : 'Received'; });
  if (wrong) Object.assign(c.docs.find(d => d.name === wrong[0]), { status: 'Wrong', reason: wrong[1], askedBy });
  const wrongLine = wrong && { date: c.fixStarted || visits.at(-1)[1], text: `${wrong[0]} marked wrong: ${wrong[1]}${askedBy === 'bank' ? ' (the bank asked)' : ''}`, by: c.owner };
  if (c.fixStarted) c.fixRound = 1;
  c.ticks = { terms: visits.length > 2, agreement: visits.length > 1, testing: approved, keys: live, usdAccount: live, topUp: live };
  c.history = visits.map(([stage, date]) => ({ date, text: stage === 'Company details' ? 'Client added' : 'Moved to ' + stage, by: 'System' }));
  if (wrongLine) c.history.push(wrongLine);
  emails.forEach(([kind, date]) => {
    const e = emailFor(c, kind);
    recordEmail(c, { kind, ...e, state: 'sent', by: c.owner }, date);
  });
  c.history.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return c;
}
