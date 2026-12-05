import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { checkEmail, draft, KINDS } from '../js/emails.js';
import { samples } from '../js/store.js';

const code = f => readFileSync(new URL(`../n8n/${f}`, import.meta.url), 'utf8');
const check = body => new Function('$input', 'Buffer', code('check-email.js'))({ first: () => ({ json: { body } }) }, Buffer)[0].json;
const good = extra => ({ to: 'person@company.com', subject: 'Hello', body: 'Please reply.', intendedTo: 'ops@payroll.example', sendKey: randomUUID(), ...extra });
const decode = raw => {
  const [head, body] = Buffer.from(raw, 'base64url').toString().split('\r\n\r\n');
  return { head, subject: [...head.matchAll(/=\?UTF-8\?B\?(.+?)\?=/g)].map(m => Buffer.from(m[1], 'base64').toString()).join(''), body: Buffer.from(body, 'base64').toString() };
};

// A stand-in for the data table: book, then replay all of today's rows
function table() {
  const rows = [];
  let next = 1;
  return mail => {
    const email = check(mail);
    if (!email.go) return email;
    const id = next++;
    rows.push({ id, day: email.day, sendKey: email.sendKey, person: email.person });
    const nodes = { 'Book a place': { id }, 'Check the email': email };
    const $ = name => ({ first: () => ({ json: nodes[name] }) });
    return new Function('$', '$input', code('check-limits.js'))($, { all: () => rows.map(json => ({ json })) })[0].json;
  };
}

test('builds a plain email to the one address typed', () => {
  const out = check(good({ subject: 'Reminder: doesn’t match – ' + 'é'.repeat(60) }));
  assert.equal(out.go, true);
  const m = decode(out.raw);
  assert.equal(m.head.match(/^To: .*$/gm).length, 1);
  assert.match(m.head, /^To: person@company\.com\r$/m);
  assert.doesNotMatch(m.head, /^(cc|bcc|from):/im);
  assert.equal(m.subject, '[Demo] Reminder: doesn’t match – ' + 'é'.repeat(60));
  assert.ok(m.head.split('\r\n').every(l => l.length <= 78));
  assert.match(m.body, /^Demo copy\. In real use this would go to ops@payroll\.example\./);
  assert.doesNotMatch(JSON.stringify(out), /person@company/);
});

test('refuses anything unsafe', () => {
  const bad = [undefined, null, 'text', {}, good({ to: 'a@b.com,c@d.com' }), good({ to: 'a@b.com\r\nBcc: c@d.com' }), good({ to: ['a@b.com'] }), good({ subject: 'x\r\nBcc: c@d.com' }), good({ subject: '' }), good({ body: 'x'.repeat(3001) }), good({ sendKey: '__proto__' }), good({ sendKey: '' })];
  bad.push(good({ body: 'Hello [write your message here]' }));
  for (const link of ['https://x.y', 'go to bad.com', '1.2.3.4/login', 'evil_.com', 'https:evil', 'пример.рф', 'evil。com', 'evil．com', 'evil.​com', 'mailto:bob', 'tel:+18005551234', '+1 800 555 1234']) bad.push(good({ body: link }));
  for (const b of bad) assert.equal(check(b).status, 400, JSON.stringify(b)?.slice(0, 80));
  for (const odd of ['real@person.com', 'evil.com@x.example', 'a'.repeat(5000) + '@b.example']) assert.match(decode(check(good({ intendedTo: odd })).raw).body, /would go to the client\./);
});

test('limits, repeats and address variants', () => {
  const send = table(), first = good();
  assert.equal(send(first).go, true);
  assert.equal(send(first).status, 409);
  for (const to of ['victim@gmail.com', 'victim+1@gmail.com', 'v.ictim@gmail.com', 'Vi.ctim@googlemail.com', 'victim+x@gmail.com']) assert.equal(send(good({ to })).go, true, to);
  assert.equal(send(good({ to: 'vic.tim+9@gmail.com' })).status, 429);
  for (let i = 0; i < 4; i++) send(good());
  for (let i = 0; i < 10; i++) assert.equal(send(good({ to: `p${i}@company.com` })).go, true);
  assert.equal(send(good({ to: 'new@company.com' })).status, 429);
  assert.match(send(good({ to: 'new@company.com' })).reply.error, /daily email limit/);
});

test('requests that arrive together get the same answers as one after another', () => {
  // All 30 book before any of them reads: replay order still allows exactly 20
  const rows = [], emails = Array.from({ length: 30 }, (_, i) => check(good({ to: `p${i % 8}@company.com` })));
  emails.forEach((e, i) => rows.push({ id: i + 1, day: e.day, sendKey: e.sendKey, person: e.person }));
  const answers = emails.map((e, i) => new Function('$', '$input', code('check-limits.js'))(name => ({ first: () => ({ json: name === 'Book a place' ? { id: i + 1 } : e }) }), { all: () => rows.map(json => ({ json })) })[0].json);
  assert.equal(answers.filter(a => a.go).length, 20);
  const same = check(good()), twice = [{ id: 1, ...same }, { id: 2, ...same }];
  const run = id => new Function('$', '$input', code('check-limits.js'))(name => ({ first: () => ({ json: name === 'Book a place' ? { id } : same }) }), { all: () => twice.map(json => ({ json })) })[0].json;
  assert.equal(run(1).go, true);
  assert.equal(run(2).status, 409);
});

test('only a clear Gmail refusal frees the place', () => {
  const run = error => new Function('$input', '$', code('send-failed.js'))({ first: () => ({ json: { error } }) }, () => ({ first: () => ({ json: { id: 7 } }) }))[0].json;
  assert.deepEqual([run({ httpCode: '400' }).free, run({ httpCode: '400' }).id], [true, 7]);
  assert.equal(run({ message: '403 - Forbidden' }).free, true);
  for (const e of [{ message: 'timeout of 20000ms exceeded' }, { httpCode: '500' }, { httpCode: '408' }, {}]) {
    assert.equal(run(e).free, false, JSON.stringify(e));
    assert.match(run(e).reply.error, /couldn’t confirm/);
  }
});

test('the page and n8n agree on every ready-made email', () => {
  for (const c of samples()) for (const kind of Object.keys(KINDS)) {
    const m = draft(c, kind);
    if (!checkEmail(m)) assert.equal(check(good(m)).go, true, `${c.id} ${kind}`);
  }
});

test('the workflow file is up to date and holds no secrets', () => {
  const w = JSON.parse(code('send-email.json'));
  for (const [node, file] of [['Check the email', 'check-email.js'], ['Check the limits', 'check-limits.js'], ['Did Gmail refuse?', 'send-failed.js']]) assert.equal(w.nodes.find(n => n.name === node).parameters.jsCode, code(file));
  assert.equal(w.nodes.find(n => n.name === 'Webhook').parameters.authentication, 'headerAuth');
  assert.ok(w.nodes.every(n => !n.credentials));
  const names = new Set(w.nodes.map(n => n.name));
  for (const [from, out] of Object.entries(w.connections)) {
    assert.ok(names.has(from), from);
    out.main.flat().forEach(link => assert.ok(names.has(link.node), link.node));
  }
});
