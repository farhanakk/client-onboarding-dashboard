import test from 'node:test';
import assert from 'node:assert/strict';
import { documentsFor, TODAY } from '../js/settings.js';
import * as R from '../js/rules.js';
import { draft, checkEmail, sendEmail, isEmail, KINDS } from '../js/emails.js';
import { samples, load, save, reset } from '../js/store.js';

const get = id => samples().find(c => c.id === id);
const doc = (c, name) => c.docs.findIndex(d => d.name === name);
const send = (c, kind, date = TODAY, state = 'sent') => R.recordEmail(c, { kind, ...draft(c, kind, date), state }, date);

test('the 12 sample clients', () => {
  const expected = {
    C01: ['Fix needed', 12, 14, 16, 'Client', 'Send final warning'],
    C02: ['Fix needed', 7, 14, 15, 'Client', 'Send reminder'],
    C03: ['Compliance review', 3, 2, 10, 'Our team', 'Ask reviewer for update'],
    C04: ['Compliance review', 2, 4, 9, 'Our team', 'On track'],
    C05: ['Bank review', 4, 3, 15, 'Bank', 'Ask bank for update'],
    C06: ['Documents', 9, 5, 11, 'Client', 'Send reminder'],
    C07: ['Company details', 1, 3, 1, 'Client', 'On track'],
    C08: ['Going live', 8, 5, 29, 'Client', 'Waiting for reply'],
    C09: ['Live', null, null, 19, 'Client', 'Ask for renewed document'],
    C10: ['Compliance review', 3, 2, 13, 'Our team', 'Ask reviewer for update'],
    C11: ['Rejected', null, null, null, 'Nobody', 'Rejected'],
    C12: ['Live', 3, 14, 21, 'Client', 'Ask for correct one'],
  };
  for (const c of samples()) {
    const i = R.describe(c);
    assert.deepEqual([i.stage, i.used, i.limit, i.total, i.waiting, i.label], expected[c.id], c.id);
    assert.equal(c.visits.at(-1).stage, i.stage, c.id + ' last visit');
  }
});

test('headline numbers', () => {
  assert.deepEqual(R.headline(samples()), { onboarding: 9, late: 5, typical: 20, action: 8 });
  assert.equal(R.headline([]).typical, null);
});

test('urgent clients come first, then Live, then Rejected', () => {
  const order = samples().sort((a, b) => R.rank(b) - R.rank(a)).map(c => c.id);
  assert.equal(order[0], 'C01');
  assert.equal(order.at(-1), 'C11');
  assert.ok(order.indexOf('C09') < order.indexOf('C04')); // a renewal to ask for beats an on-track client
});

test('business days skip weekends', () => {
  assert.equal(R.businessDays('2026-12-07', '2026-12-08'), 1);
  assert.equal(R.businessDays('2026-12-04', '2026-12-07'), 1);
  assert.equal(R.businessDays('2026-12-05', '2026-12-06'), 0);
  assert.equal(R.businessDays('2026-12-07', '2026-12-07'), 0);
});

test('high-risk fix days', () => {
  const c = get('C04');
  R.setDocument(c, 0, 'Wrong', 'It isn’t signed', 'team', '2026-12-07');
  const day = n => R.describe(c, R.addDays('2026-12-07', n)).label;
  assert.deepEqual([day(0), day(2), day(3), day(5), day(8), day(30)], ['Ask for correct one', 'Ask for correct one', 'Send reminder', 'Send final warning', 'Send final warning', 'Start offboarding review']);
});

test('compliance is told after the final warning, then offboarding on day 30', () => {
  const c = get('C01');
  send(c, 'final');
  assert.equal(R.describe(c).label, 'Tell compliance');
  assert.ok(R.describe(c).urgent);
  send(c, 'escalate');
  assert.equal(R.describe(c).label, 'Waiting for reply');
  const d15 = R.addDays(c.fixStarted, 15), d30 = R.addDays(c.fixStarted, 30);
  assert.equal(R.describe(c, R.addDays(c.fixStarted, 14)).late, false);
  assert.ok(R.describe(c, d15).late);
  assert.equal(R.describe(c, d15).label, 'Restrict account');
  R.restrict(c, d15);
  assert.ok(R.describe(c, d15).restricted);
  assert.equal(R.describe(c, R.addDays(d15, 1)).label, 'Restricted until fixed');
  assert.equal(R.describe(c, d30).label, 'Start offboarding review');
  R.startOffboarding(c, d30);
  assert.equal(R.describe(c, R.addDays(d30, 4)).label, 'Offboarding review started');
  R.setDocument(c, doc(c, 'Shareholder register'), 'Received', '', 'team', d30);
  assert.equal(R.describe(c, d30).restricted, false);
  assert.equal(R.stageOf(c), 'Compliance review');
});

test('a live client who ignores the request is escalated too', () => {
  const c = get('C12');
  const d15 = R.addDays(c.fixStarted, 15);
  assert.equal(R.describe(c, d15).label, 'Send final warning');
  send(c, 'final', d15); send(c, 'escalate', d15);
  assert.equal(R.describe(c, d15).label, 'Restrict account');
  assert.equal(R.describe(c, d15).stage, 'Live');
});

test('a second wrong document has to be asked for as well', () => {
  const c = get('C03');
  R.setDocument(c, 0, 'Wrong', 'It isn’t signed');
  assert.equal(R.stageOf(c), 'Fix needed');
  send(c, 'fix');
  assert.equal(R.describe(c).label, 'Waiting for reply');
  R.setDocument(c, 1, 'Wrong', 'Some pages are missing');
  assert.equal(R.describe(c).label, 'Ask for correct one');
});

test('a new request on the same day needs its own email', () => {
  const c = get('C03');
  R.setDocument(c, 0, 'Wrong', 'It isn’t signed');
  send(c, 'fix');
  R.setDocument(c, 0, 'Received');
  assert.equal(R.stageOf(c), 'Compliance review');
  assert.equal(c.fixStarted, null);
  R.setDocument(c, 0, 'Wrong', 'Still not signed');
  assert.equal(R.describe(c).label, 'Ask for correct one');
});

test('a document that goes from wrong to missing is still outstanding', () => {
  const c = get('C02');
  R.setDocument(c, doc(c, 'Proof of address'), 'Missing');
  assert.equal(R.stageOf(c), 'Fix needed');
  assert.match(R.describe(c).problem, /not received/);
  R.setDocument(c, doc(c, 'Proof of address'), 'Received');
  assert.equal(R.stageOf(c), 'Compliance review');
});

test('Documents needs every document and the terms', () => {
  const c = get('C06');
  c.docs.forEach((d, i) => R.setDocument(c, i, 'Received'));
  assert.equal(R.stageOf(c), 'Documents');
  assert.equal(c.docs.filter(d => d.status !== 'Received').length, 0);
  R.setTick(c, 'terms', true, 'Terms accepted');
  assert.equal(R.stageOf(c), 'Compliance review');
  assert.equal(c.visits.at(-1).stage, 'Compliance review');
});

test('C05 to Live', () => {
  const c = get('C05');
  assert.deepEqual(R.unfinished(c, 'Live'), { open: ['USD account issued isn’t ticked', 'Top-up received isn’t ticked'], fixed: [] });
  R.finishAll(c, 'Live');
  R.moveTo(c, 'Live');
  assert.deepEqual([c.apiStatus, c.bankDecision, c.firstPayment, R.stageOf(c)], ['APPROVED', 'APPROVED', TODAY, 'Live']);
  assert.deepEqual(R.unfinished(c, 'Live').open, []);
});

test('every stage can be moved to, and the visit follows', () => {
  for (const to of ['Company details', 'Documents', 'Compliance review', 'Fix needed', 'Bank review', 'Going live', 'Live']) {
    for (const c of samples()) {
      if (R.canMove(c, to)) continue;
      R.moveTo(c, to);
      assert.equal(R.stageOf(c), to, `${c.id} to ${to}`);
      assert.equal(c.visits.at(-1).stage, to);
      assert.equal(c.visits.filter(v => !v.to).length, 1);
      assert.equal(c.rejected, null);
      if (to !== 'Live') assert.equal(c.firstPayment, null);
      R.describe(c);
    }
  }
});

test('no bank review without USD', () => {
  assert.match(R.canMove(get('C10'), 'Bank review'), /doesn’t need USD/);
  assert.equal(R.bankCanRefuse(get('C10')), false);
  assert.equal(R.bankCanRefuse(get('C07')), false);
});

test('the bank says no: try another bank', () => {
  const c = get('C05');
  R.bankRefuses(c, 'another', 'Ownership could not be confirmed');
  const i = R.describe(c);
  assert.deepEqual([i.stage, i.used, i.late, c.bankDecision, c.apiStatus], ['Bank review', 0, false, 'PENDING', 'APPROVED']);
  assert.equal(R.daysInStage(c, 'Bank review'), 4);
});

test('the bank says no: continue without USD', () => {
  const c = get('C05');
  R.bankRefuses(c, 'without', 'Other', '  Not a fit for them ');
  assert.deepEqual([R.stageOf(c), c.bankDecision, c.apiStatus, c.usdOff], ['Going live', 'REJECTED', 'APPROVED', true]);
  assert.ok(!R.goLiveItems(c).some(([k]) => k === 'usdAccount'));
  assert.match(draft(c, 'golive').body, /could not approve a USD account/);
  assert.doesNotMatch(draft(c, 'golive').body, /Not a fit/);
  R.moveTo(c, 'Live');
  assert.deepEqual([R.stageOf(c), c.bankDecision, c.usdOff], ['Live', 'REJECTED', true]);
  R.moveTo(c, 'Bank review');
  assert.deepEqual([R.stageOf(c), c.bankDecision, c.usdOff], ['Bank review', 'PENDING', false]);
});

test('the bank says no: stop', () => {
  const c = get('C05');
  R.bankRefuses(c, 'stop', 'Country is not supported');
  assert.deepEqual([R.stageOf(c), c.apiStatus, c.bankDecision], ['Rejected', 'APPROVED', 'REJECTED']);
  assert.equal(R.describe(c).problem, 'The bank said no: Country is not supported');
  R.moveTo(c, 'Bank review');
  assert.equal(c.rejected, null);
});

test('our team says no', () => {
  const c = get('C07');
  R.rejectByTeam(c, 'Other', ' Closed down ');
  assert.deepEqual([R.stageOf(c), c.apiStatus, R.describe(c).problem], ['Rejected', 'REJECTED', 'Our team said no: Closed down']);
  R.setApiStatus(c, 'REVIEWING');
  assert.equal(c.rejected, null);
  assert.equal(R.stageOf(c), 'Compliance review');
});

test('the bank decision is refused before approval', () => {
  const c = get('C03');
  assert.match(R.setBankDecision(c, 'APPROVED'), /only decides after/);
  assert.equal(c.bankDecision, 'PENDING');
});

test('document lists', () => {
  const n = (type, country, extra) => documentsFor({ type, country, ...extra }).length;
  assert.equal(n('LLC', 'United States'), 9);
  assert.equal(n('LLC', 'U.S.A.'), 9);
  assert.equal(n('LLC', 'United Kingdom'), 10);
  assert.equal(n('Partnership', 'India'), 9);
  assert.equal(n('Sole proprietor', 'India'), 6);
  assert.equal(n('Public agency', 'India'), 7);
  assert.deepEqual(documentsFor({ type: 'Trust', country: 'India' }).map(d => d.code), ['FORMATION_DOCUMENT', 'PROOF_OF_SIGNATORY_AUTHORITY', 'PROOF_OF_ADDRESS', 'PROOF_OF_SOURCE_OF_FUNDS', 'E_SIGNATURE_CERTIFICATE', null]);
  for (const t of ['Charity', 'Private foundation']) assert.deepEqual(documentsFor({ type: t, country: 'India' }), documentsFor({ type: 'Non-profit', country: 'India' }));
  assert.equal(n('LLC', 'India', { companyOwner: true }), 11);
  assert.equal(n('LLC', 'India', { activity: 'disclose' }), 12);
});

test('editing a client changes the list and keeps what was recorded', () => {
  const c = get('C03');
  R.editClient(c, { activity: 'disclose' });
  assert.equal(c.docs.length, 12);
  assert.equal(c.docs.filter(d => d.status === 'Missing').length, 2);
  R.editClient(c, { activity: 'none', country: 'USA' });
  assert.equal(c.docs.length, 9);
  assert.ok(c.docs.every(d => d.status === 'Received'));
});

test('a prohibited activity is shown, and a person still decides', () => {
  const c = get('C04');
  R.editClient(c, { activity: 'prohibited' });
  assert.equal(R.describe(c).problem, 'Prohibited business activity');
  assert.equal(R.stageOf(c), 'Compliance review');
});

test('a failed email does not count as a reminder', () => {
  const c = get('C02');
  send(c, 'remind', TODAY, 'failed');
  assert.equal(R.describe(c).label, 'Send reminder');
  send(c, 'remind', TODAY, 'simulated');
  assert.equal(R.describe(c).label, 'Waiting for reply');
});

test('every email can be written for every client, and the next action never opens a blocked one', () => {
  for (const c of samples()) {
    for (const kind of Object.keys(KINDS)) {
      const m = draft(c, kind);
      assert.ok(m.subject && m.body.includes('Thank you,'));
      assert.doesNotMatch(m.subject + m.body, /undefined|null|NaN/);
      assert.match(m.intendedTo, /\.example$/);
    }
    const a = R.describe(c).action;
    if (a && KINDS[a.kind]) assert.equal(checkEmail(draft(c, a.kind)), '', `${c.id} ${a.kind}`);
  }
});

test('emails are checked before sending', () => {
  const ok = { subject: 'Hello', body: 'Please reply. Thank you.' };
  assert.equal(checkEmail(ok), '');
  assert.match(checkEmail({ ...ok, subject: ' ' }), /subject/);
  assert.match(checkEmail({ ...ok, subject: 'a\nBcc: x' }), /one line/);
  assert.match(checkEmail({ ...ok, body: '[write your message here]' }), /brackets/);
  for (const bad of ['https://bad.com', 'www.bad', 'visit bad.com now', 'bad.co.uk/x', '1.2.3.4/login', 'evil_.com', 'https:evil', 'пример.рф', 'evil。com', 'evil．com', 'evil.\u200bcom', 'ev\u00adil.com', 'mailto:bob', 'tel:+18005551234', '+1 800 555 1234']) assert.match(checkEmail({ ...ok, body: bad }), /web addresses/, bad);
  assert.ok(isEmail('a@b.co'));
  for (const bad of ['a@b.co,c@d.co', 'a b@c.co', 'a@b', '<a@b.co>', '']) assert.ok(!isEmail(bad), bad);
});

test('sending', async () => {
  const mail = { url: 'https://x.example/send', passcode: 'p', to: 'a@b.co', subject: 's', body: 'b', sendKey: 'k' };
  const reply = (status, body) => async () => ({ status, ok: status < 300, json: async () => body });
  let called = 0;
  assert.equal((await sendEmail({ ...mail, passcode: '' }, async () => { called++; })).state, 'simulated');
  assert.equal((await sendEmail({ ...mail, url: '' }, async () => { called++; })).state, 'simulated');
  assert.equal(called, 0);
  assert.equal((await sendEmail(mail, reply(200, { ok: true }))).state, 'sent');
  assert.equal((await sendEmail(mail, reply(200, {}))).state, 'failed');
  assert.match((await sendEmail(mail, reply(403, {}))).message, /passcode/);
  assert.equal((await sendEmail(mail, reply(429, { error: 'Daily limit reached.' }))).message, 'Daily limit reached.');
  assert.equal((await sendEmail(mail, async () => { throw new Error('offline'); })).state, 'failed');
});

test('saving, loading and resetting', () => {
  const box = new Map(), storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: k => box.delete(k) };
  const list = load(storage);
  R.moveTo(list[4], 'Going live');
  save(list, storage);
  assert.equal(R.stageOf(load(storage)[4]), 'Going live');
  assert.equal(R.stageOf(reset(storage)[4]), 'Bank review');
  box.set('onboarding-demo-v2', '{broken');
  assert.equal(load(storage).length, 12);
});

test('a request after approval keeps the status, and closes only when we accept the new copy', () => {
  for (const [id, name] of [['C09', 'Live'], ['C08', 'Going live'], ['C05', 'Bank review']]) {
    const c = get(id), paid = c.firstPayment ?? null, bank = c.bankDecision;
    R.setDocument(c, 0, 'Wrong', 'The document has expired', 'bank');
    let i = R.describe(c);
    assert.deepEqual([i.stage, c.apiStatus, c.bankDecision, c.firstPayment, i.waiting, i.request.byBank, i.limit], [name, 'APPROVED', bank, paid, 'Client', true, R.fixDays(c).reply]);
    R.setDocument(c, 0, 'Received');
    i = R.describe(c);
    assert.deepEqual([i.waiting, i.label, i.stage], ['Our team', 'Check new document', name]);
    assert.ok(c.fixStarted);
    R.setDocument(c, 0, 'Accepted');
    assert.equal(c.fixStarted, null);
  }
});

test('only a live client the bank asked is told payments are paused', () => {
  assert.match(draft(get('C12'), 'fix').body, /banking partner needs[\s\S]*are paused/);
  const c = get('C09');
  R.setDocument(c, 0, 'Wrong', 'It isn’t signed', 'team');
  assert.doesNotMatch(draft(c, 'fix').body, /bank|paused/);
  assert.doesNotMatch(draft(get('C01'), 'fix').body, /bank|paused/);
});

test('a live client’s document going from wrong to missing stays open', () => {
  const c = get('C12');
  R.setDocument(c, 0, 'Missing');
  assert.ok(c.fixStarted);
  assert.match(R.describe(c).problem, /not received/);
});

test('missing documents are shown after the Documents stage too', () => {
  const c = get('C09');
  R.editClient(c, { regExpiry: '', activity: 'disclose' });
  R.reassessed(c);
  assert.equal(R.describe(c).problem, '2 documents missing');
});

test('a complete client in Documents is ready for review', () => {
  const c = get('C07');
  R.setTick(c, 'terms', true, 'Terms accepted');
  c.docs.forEach((d, i) => R.setDocument(c, i, 'Received'));
  assert.equal(R.stageOf(c), 'Company details');
  R.moveTo(c, 'Documents');
  assert.deepEqual([R.describe(c).label, R.describe(c).waiting, R.describe(c, '2026-12-30').label], ['Start compliance review', 'Our team', 'Start compliance review']);
});

test('an edit that removes the last open document moves the client on', () => {
  const c = get('C06');
  R.editClient(c, { companyOwner: true });
  c.docs.forEach((d, i) => { if (d.name !== 'Ownership chart') R.setDocument(c, i, 'Received'); });
  R.setTick(c, 'terms', true, 'Terms accepted');
  assert.equal(R.stageOf(c), 'Documents');
  R.editClient(c, { companyOwner: false });
  assert.equal(R.stageOf(c), 'Compliance review');
});

test('a general update doesn’t count as asking for the document, and a new reason must be sent', () => {
  const c = get('C03');
  R.setDocument(c, 0, 'Wrong', 'It isn’t signed');
  R.setDocument(c, 1, 'Wrong', 'Some pages are missing');
  R.recordEmail(c, { kind: 'update', subject: 's', body: 'b', intendedTo: 'x', label: 'x', state: 'sent' });
  assert.equal(R.describe(c).label, 'Ask for correct one');
  send(c, 'fix');
  assert.equal(R.describe(c).label, 'Waiting for reply');
  R.setDocument(c, 1, 'Received');
  R.setDocument(c, 1, 'Wrong', 'Still missing pages');
  assert.equal(R.describe(c).label, 'Ask for correct one');
});

test('a slip corrected the same day doesn’t add review time', () => {
  const c = get('C03');
  for (let i = 0; i < 2; i++) { R.setDocument(c, 0, 'Wrong', 'x'); R.setDocument(c, 0, 'Received'); }
  assert.equal(R.describe(c).limit, 2);
  const d = get('C01');
  R.setDocument(d, doc(d, 'Shareholder register'), 'Received');
  assert.equal(R.daysInStage(d, 'Fix needed'), 12);
  assert.equal(R.describe(d).limit, 3);
});

test('keys and the USD account come in order', () => {
  const c = get('C03');
  assert.match(R.setTick(c, 'keys', true, 'x'), /after the agreement/);
  assert.match(R.setTick(c, 'usdAccount', true, 'x'), /after the bank/);
  const d = get('C08');
  assert.equal(R.setTick(d, 'usdAccount', true, 'x'), '');
  R.bankRefuses(d, 'another', 'Other', 'x');
  assert.equal(d.ticks.usdAccount, false);
});

test('countries', () => {
  const of = (country, extra = {}) => R.warnings({ ...get('C03'), country, ...extra }).map(w => w.short);
  assert.deepEqual(of('India'), []);
  assert.deepEqual(of('UAE'), []);
  assert.deepEqual(of(' türkiye '), []);
  assert.deepEqual(of('Iran'), ['Prohibited country']);
  assert.deepEqual(of('Northern Mariana Islands'), ['Restricted country']);
  assert.deepEqual(of('Kenya'), ['Country needs extra checks']);
  assert.deepEqual(of('Kenya', { needsUsd: false }), []);
  assert.deepEqual(of('U.S.A.'), ['USD accounts aren’t available in this country']);
  assert.deepEqual(of('Atlantis'), ['Country not recognised']);
  assert.ok(R.unfinished({ ...get('C03'), country: 'Iran' }, 'Bank review').fixed.includes('Prohibited country'));
  for (const c of samples()) assert.ok(!R.warnings(c).some(w => w.stop || w.short === 'Country not recognised'), c.id);
});

test('awkward names and late dates still make an email that can be sent', () => {
  const c = get('C03');
  R.editClient(c, { name: 'Booking.com ' + 'long '.repeat(22), contact: 'J.Smith' });
  assert.equal(checkEmail(draft(c, 'reviewer')), '');
  assert.equal(checkEmail(draft(c, 'update')), '');
  const d = get('C01');
  R.editClient(d, { risk: 'high' });
  assert.match(draft(d, 'final').body, /by 8 Dec/);
});

test('last action and when the next step is due', () => {
  const d = id => { const i = R.describe(get(id)); return [i.last?.date, i.last?.text, i.due]; };
  assert.deepEqual(d('C08'), ['2026-12-04', 'Sent: Help to go live', '2026-12-09']);
  assert.match(R.describe(get('C08')).problem, /past the limit\. Reminder already sent/);
  assert.deepEqual(d('C01'), ['2026-12-02', 'Sent: Reminder for wrong document', TODAY]);
  assert.deepEqual(d('C04'), ['2026-12-03', 'Moved to Compliance review', '2026-12-09']);
  assert.deepEqual(d('C07'), ['2026-12-04', 'Client added', '2026-12-10']);
  assert.equal(R.describe(get('C09')).due, TODAY);
  assert.equal(R.describe(get('C11')).due, null);
  const c = get('C02');
  send(c, 'remind');
  assert.deepEqual([R.describe(c).label, R.describe(c).due, R.describe(c).last.text], ['Waiting for reply', '2026-12-12', 'Sent: Reminder for wrong document']);
  const r = get('C03');
  send(r, 'reviewer');
  assert.deepEqual([R.describe(r).label, R.describe(r).due], ['Asked today', '2026-12-08']);
  assert.equal(R.addBusinessDays('2026-12-04', 3), '2026-12-09');
});

test('every waiting client says when the next step is due', () => {
  for (const c of samples()) {
    const i = R.describe(c);
    if (!i.done && !i.action) assert.ok(i.due && i.due > TODAY, `${c.id} ${i.label}`);
  }
});

test('a sample request shows as the last action', () => {
  assert.deepEqual(R.describe(get('C12')).last, { date: '2026-12-04', text: 'Registration document marked wrong: The document has expired (the bank asked)' });
  assert.equal(R.describe(get('C01')).last.text, 'Sent: Reminder for wrong document');
});

test('the client is told when the bank says no, without the reason', () => {
  for (const [outcome, kind, words] of [['without', 'bankUsdOff', /could not approve a USD account/], ['another', 'bankAnother', /another banking partner/], ['stop', 'stopped', /unable to continue your onboarding/]]) {
    const c = get('C05');
    R.bankRefuses(c, outcome, 'Ownership could not be confirmed', 'secret note');
    const m = draft(c, kind);
    assert.match(m.body, words);
    assert.doesNotMatch(m.body, /Ownership|secret/);
    assert.equal(checkEmail(m), '');
    assert.match(m.intendedTo, /\.example$/);
  }
  const live = get('C09');
  R.bankRefuses(live, 'without', 'Other', 'x');
  assert.doesNotMatch(draft(live, 'bankUsdOff').body, /left to go live/);
});

test('API clients are told to create their own USD account and keys', () => {
  const c = get('C08');
  assert.match(draft(c, 'golive').body, /Create your USD virtual account/);
  assert.match(draft(c, 'golive').body, /Issue your live API keys from your account/);
  assert.match(draft(get('C05'), 'golive').body, /Receive your USD account details/);
});

test('round 2 fixes', () => {
  // Move anyway doesn't accept a copy we haven't checked
  const a = get('C05');
  R.setDocument(a, 0, 'Wrong', 'x', 'team');
  R.setDocument(a, 0, 'Received');
  R.moveTo(a, 'Going live');
  assert.deepEqual([a.docs[0].status, a.docs[0].recheck, !!a.fixStarted], ['Received', true, true]);
  R.finishAll(a, 'Live');
  assert.deepEqual([a.docs[0].status, a.docs[0].recheck], ['Accepted', false]);
  // Completing the details moves the client on
  const b = get('C07');
  R.editClient(b, { phone: '+1 555 0101', registration: 'SAMPLE-07' });
  assert.equal(R.stageOf(b), 'Documents');
  const n = R.newClient({ id: 'C20', name: 'New Co', country: 'India', type: 'LLC', owner: 'Farhan', contact: 'A', email: 'a@new.example', phone: '1', website: 'w', registration: 'r' });
  assert.equal(R.stageOf(n), 'Documents');
  // Prohibited activity never moves into review by itself
  const p = get('C06');
  R.editClient(p, { activity: 'prohibited' });
  p.docs.forEach((d, i) => R.setDocument(p, i, 'Received'));
  R.setTick(p, 'terms', true, 'Terms accepted');
  assert.equal(R.stageOf(p), 'Documents');
  assert.equal(R.describe(p).label, 'Start compliance review');
  // No restriction before a final warning
  const r = get('C02');
  assert.equal(R.describe(r, R.addDays(r.fixStarted, 16)).label, 'Send final warning');
  send(r, 'final', R.addDays(r.fixStarted, 16));
  assert.equal(R.describe(r, R.addDays(r.fixStarted, 16)).label, 'Tell compliance');
  send(r, 'escalate', R.addDays(r.fixStarted, 16));
  assert.equal(R.describe(r, R.addDays(r.fixStarted, 16)).label, 'Restrict account');
  // A general update while a new copy waits for our check
  const c = get('C12');
  R.setDocument(c, 0, 'Received');
  assert.match(draft(c, 'update').body, /checking it now/);
  assert.match(draft(get('C08'), 'update').body, /last steps ready/);
});

test('documents that expire after approval', () => {
  const c = get('C09');
  let i = R.describe(c);
  assert.deepEqual([i.label, i.problem, i.waiting], ['Ask for renewed document', 'Registration document expires 28 Dec', 'Client']);
  assert.match(draft(c, 'renew').body, /expires on 28 Dec/);
  send(c, 'renew');
  i = R.describe(c);
  assert.deepEqual([i.label, i.due], ['Waiting for renewed document', '2026-12-28']);
  assert.equal(R.describe(c, '2026-12-28').label, 'Request the expired document');
  R.requestExpired(c, '2026-12-28');
  assert.deepEqual([c.docs[0].status, c.regExpiry, R.stageOf(c), R.describe(c, '2026-12-28').label], ['Wrong', '', 'Live', 'Ask for correct one']);
  assert.equal(R.describe(get('C03')).label, 'Ask reviewer for update'); // not approved yet: no renewal steps
});

test('a live client who changes its business is reassessed', () => {
  const c = get('C09');
  R.editClient(c, { regExpiry: '', activity: 'disclose' });
  let i = R.describe(c);
  assert.deepEqual([i.label, i.waiting, R.stageOf(c)], ['Ask compliance to reassess', 'Our team', 'Live']);
  assert.match(draft(c, 'reassess').body, /changed from “nothing to disclose” to “regulated or high risk”/);
  send(c, 'reassess');
  assert.equal(R.describe(c).label, 'Waiting for compliance');
  R.reassessed(c);
  assert.equal(c.reassess, null);
  assert.equal(R.describe(c).problem, '2 documents missing');
  R.editClient(get('C03'), { activity: 'disclose' }); // before approval: the normal review covers it
  assert.equal(get('C03').reassess ?? null, null);
});

test('a client adds USD later', () => {
  const live = get('C10');
  R.moveTo(live, 'Live');
  R.editClient(live, { needsUsd: true });
  let i = R.describe(live);
  assert.deepEqual([i.stage, i.waiting, i.label, live.bankDecision, live.apiStatus], ['Live', 'Bank', 'Bank reviewing USD', 'PENDING', 'APPROVED']);
  assert.equal(R.describe(live, '2026-12-11').label, 'Ask bank for update');
  R.setBankDecision(live, 'APPROVED');
  assert.deepEqual([R.stageOf(live), R.describe(live).waiting], ['Live', 'Nobody']);
  const going = get('C10');
  R.moveTo(going, 'Going live');
  R.editClient(going, { needsUsd: true });
  assert.equal(R.stageOf(going), 'Bank review');
});

test('our team’s rejection and a withdrawal are told to the client without the reason', () => {
  const c = get('C04');
  R.rejectByTeam(c, 'Did not pass compliance checks', 'internal note');
  assert.doesNotMatch(draft(c, 'stopped').body, /compliance checks|internal/);
  assert.match(draft(c, 'withdrawn').body, /closed your onboarding/);
  for (const k of ['stopped', 'withdrawn', 'renew', 'reassess']) assert.equal(checkEmail(draft(get('C09'), k)), '', k);
});
