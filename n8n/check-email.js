// Code node "Check the email". The passcode is already checked by the webhook.
// Decides whether the email itself is allowed, and builds it. The page's own checks are never trusted.
const MAX_SUBJECT = 150, MAX_BODY = 3000;
const no = (status, error) => [{ json: { go: false, status, reply: { ok: false, error } } }];

const input = $input.first().json.body;
const text = k => (input && typeof input[k] === 'string' ? input[k].trim() : '');
const to = text('to').toLowerCase(), subject = text('subject'), body = text('body'), intendedTo = text('intendedTo'), sendKey = text('sendKey');

// Anything a mail app could turn into a link or a call, after undoing look-alike and invisible characters
const tidy = s => s.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/。/g, '.');
const LINK = /:\/\/|www\.|\b(?:https?|ftp|mailto|tel|sms):|[\p{L}\p{N}\p{M}_-]+\.(?!example\b)\p{L}{2,}|\d{1,3}(?:\.\d{1,3}){3}|\d(?:[\s().-]*\d){6,}/iu;

if (!/^[a-z0-9._%+-]{1,64}@(?:[a-z0-9-]{1,63}\.)+[a-z]{2,24}$/.test(to)) return no(400, 'Type one valid email address.');
if (!subject || !body) return no(400, 'Add a subject and a message.');
if (subject.length > MAX_SUBJECT || body.length > MAX_BODY) return no(400, 'The email is too long.');
if (/[\u0000-\u001f\u007f]/.test(subject)) return no(400, 'The subject must be one line.');
if (/\[(write|choose|nothing)[^\]]*\]/.test(subject + body)) return no(400, 'Replace the text in [brackets] first.');
if (LINK.test(tidy(subject + '\n' + body))) return no(400, 'Demo emails can’t contain web addresses or phone numbers.');
if (!/^[a-f0-9-]{36}$/i.test(sendKey)) return no(400, 'Close the email and open it again.');

// One person, however the address is written: no +tags, and Gmail ignores dots
let [user, domain] = to.split('@');
user = user.split('+')[0];
if (domain === 'gmail.com' || domain === 'googlemail.com') { user = user.replace(/\./g, ''); domain = 'gmail.com'; }
// Scrambled before it is stored, so the table never holds a readable address
const scramble = s => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of s) { const k = ch.codePointAt(0); a = Math.imul(a ^ k, 2654435761); b = Math.imul(b ^ k, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
};

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
// Long subjects are split so each encoded piece stays inside the 75-character mail limit
const encodeSubject = s => [...s].reduce((parts, ch) => {
  if (Buffer.byteLength(parts[parts.length - 1] + ch) > 42) parts.push('');
  parts[parts.length - 1] += ch;
  return parts;
}, ['']).map(p => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
const madeUp = /^[a-z0-9-]{1,40}@[a-z0-9-]{1,40}\.example$/i.test(intendedTo) ? intendedTo : 'the client';
const message = `Demo copy. In real use this would go to ${madeUp}. The client is made up and you don't need to do anything.\n\n${body}\n\n--\nSent from the client onboarding demo because someone entered this address. If that wasn't you, please ignore it.`;
const mime = [
  `To: ${to}`,
  `Subject: ${encodeSubject('[Demo] ' + subject)}`,
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: base64',
  '',
  b64(message).replace(/.{76}/g, '$&\r\n'),
].join('\r\n');
return [{ json: { go: true, day: new Date().toISOString().slice(0, 10), sendKey, person: scramble(`${user}@${domain}`), raw: Buffer.from(mime).toString('base64url') } }];
