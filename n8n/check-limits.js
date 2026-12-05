// Code node "Check the limits". Every request books a row first, then reads all of today's rows.
// Replaying them in booking order gives every request the same answer, even when several arrive at once.
const MAX_PER_DAY = 20, MAX_PER_PERSON = 5;
const mine = $('Book a place').first().json.id;
const rows = $input.all().map(i => i.json).sort((a, b) => a.id - b.id);
const sent = new Map(), perPerson = {};
let answer = 'full';
for (const row of rows) {
  if (sent.has(row.sendKey)) { if (row.id === mine) answer = 'repeat'; continue; }
  const ok = sent.size < MAX_PER_DAY && (perPerson[row.person] || 0) < MAX_PER_PERSON;
  if (ok) { sent.set(row.sendKey, row.id); perPerson[row.person] = (perPerson[row.person] || 0) + 1; }
  if (row.id === mine) answer = ok ? 'send' : sent.size >= MAX_PER_DAY ? 'full' : 'person';
}
const email = $('Check the email').first().json;
if (answer === 'send') return [{ json: { go: true, raw: email.raw, id: mine } }];
// The first copy may still be sending, or may yet fail, so don't promise it was sent
if (answer === 'repeat') return [{ json: { go: false, status: 409, reply: { ok: false, error: 'This email is already being sent. Check the inbox before trying again.' } } }];
return [{ json: { go: false, status: 429, reply: { ok: false, error: answer === 'full' ? 'The demo has reached its daily email limit. Try again tomorrow.' : 'This address has had 5 demo emails today. Try again tomorrow.' } } }];
