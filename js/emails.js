// Email wording, and the checks made before an email leaves the page. The n8n workflow repeats the checks.
import { TODAY, INTERNAL } from './settings.js';
import { askedDocs, missingDocs, daysInStage, fixDays, addDays, niceDate, plural, stageOf, goLiveItems, calendarDays, isApproved, missingDetails, docsToCheck, expiring } from './rules.js';

export const KINDS = {
  fix: 'Wrong document',
  remind: 'Reminder for wrong document',
  final: 'Final warning',
  missing: 'Missing documents',
  details: 'Company details reminder',
  golive: 'Help to go live',
  update: 'General update',
  reviewer: 'Ask our reviewer for an update',
  escalate: 'Tell compliance',
  reassess: 'Ask compliance to reassess',
  renew: 'Renewal reminder',
  bankask: 'Ask the bank for an update',
  bankUsdOff: 'Bank said no: going on without USD',
  bankAnother: 'Bank said no: trying another bank',
  stopped: 'Onboarding stopped',
  withdrawn: 'Client withdrew',
};

export const recipientOf = (c, kind) => INTERNAL[kind] || c.email;
export const recipientLabel = kind => (kind === 'bankask' ? 'The bank' : INTERNAL[kind] ? 'Our compliance team' : 'Client');

const bullets = items => items.map(x => '• ' + x).join('\n');

// "Booking.com" would look like a web address, which demo emails can't contain
const safe = s => s.normalize('NFKC').replace(/\.(?=[\p{L}\p{N}])/gu, ' ').slice(0, 60).trim();
const TO_DO = { agreement: 'Sign the agreement', testing: 'Finish testing in the sandbox', keys: 'Issue your live API keys from your account', usdAccount: 'Receive your USD account details from us', topUp: 'Send your top-up' };
const toDo = (c, k) => (k === 'usdAccount' && c.usesApi ? 'Create your USD virtual account once USD shows as enabled' : TO_DO[k]);

export function draft(c, kind, today = TODAY) {
  const asked = askedDocs(c), stage = stageOf(c), name = safe(c.name);
  const list = bullets(asked.map(d => `${d.name}: ${d.status === 'Wrong' ? d.reason : 'we have not received it'}`)) || '• [choose the document]';
  const one = asked.length !== 1 ? 'documents' : asked[0].name.length > 40 ? 'document' : asked[0].name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
  const started = c.fixStarted || today, tomorrow = addDays(today, 1);
  const later = day => { const d = addDays(started, day); return niceDate(d > tomorrow ? d : tomorrow); }; // never a date that has passed
  const replyBy = later(fixDays(c).reply);
  const approved = isApproved(c), byBank = approved && asked.some(d => d.askedBy === 'bank');
  const paused = byBank && stage === 'Live' ? ' Payments that depend on this bank are paused until the new copy has been reviewed. Your other payments are not affected.' : '';
  const details = missingDetails(c);
  const soon = expiring(c, today)[0], expiringName = soon ? soon.doc.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase()) : 'document', expiringDate = soon ? niceDate(soon.date) : '[date]';
  const toSend = [...missingDocs(c).map(d => d.name), ...(c.ticks.terms ? [] : ['Your acceptance of the terms of service'])];
  const left = [...goLiveItems(c).filter(([k]) => !c.ticks[k]).map(([k]) => toDo(c, k)), 'Make your first payment'];
  const [subject, text] = {
    fix: () => [`Correct ${one} needed for ${name}`, approved
      ? `${byBank ? 'Our banking partner needs' : 'We need'} an up-to-date copy of the following:\n\n${list}\n\nPlease send it by ${replyBy}.${paused}`
      : `Thank you for sending your documents. We have reviewed them, and we need a correct copy of the following:\n\n${list}\n\nPlease send it by ${replyBy} so we can continue with your onboarding.`],
    remind: () => [`Reminder: correct ${one} needed`, `This is a reminder that we are still waiting for a correct copy of the following:\n\n${list}\n\nPlease send it by ${replyBy}.${approved ? paused : ' Your onboarding is on hold until we receive it.'} If something is unclear, reply here and we will help.`],
    final: () => [`Final reminder: correct ${one} needed`, `We have not yet received a correct copy of the following:\n\n${list}\n\nIf we don’t receive it by ${replyBy}, your account may be restricted. Please send it as soon as you can, or reply if you need help.`],
    missing: () => ['Documents we still need from you', `To continue your onboarding, we still need:\n\n${bullets(toSend) || '• [nothing is missing]'}\n\nIf any of these are hard to find, reply here and we will help.`],
    details: () => ['Please complete your company details', `We are ready to start your onboarding, but your company details are not complete yet.${details.length ? ` We still need:\n\n${bullets(details)}\n\n` : ' '}Please finish them when you can, or reply here if you have a question.`],
    golive: () => ['You are approved: next steps', `Your account is approved.${c.usdOff ? ' Our banking partner could not approve a USD account, so you can use the payouts that don’t need one.' : ''} This is what is left:\n\n${bullets(left)}\n\nWould you like us to go through it with you on a short call?`],
    update: () => ['An update on your onboarding', docsToCheck(c).length && !asked.length ? 'Thank you for sending the new copy. We are checking it now and will let you know if we need anything else.' : {
      'Going live': 'Your account is approved, and we are getting the last steps ready with you. We will be in touch shortly, or reply here if you have a question.',
      'Compliance review': 'We have your documents and our team is reviewing them. You don’t need to do anything right now. We will write to you as soon as there is a decision.',
      'Bank review': 'Our team has approved your account, and the bank is now doing its own review. You don’t need to do anything right now. We will write to you as soon as they decide.',
    }[stage] || '[write your message here]'],
    reviewer: () => [`Review update needed: ${name}`, `The compliance review for ${name} has used ${plural(daysInStage(c, 'Compliance review', today), 'business day')}, which is at or past its target.\n\nCan you make a decision today, or tell me what is holding it up?`],
    escalate: () => [`No reply from client: ${name}`, `We asked ${name} for a correct document ${plural(calendarDays(started, today))} ago and have not received it. The final warning has gone out.\n\n${list}\n\nTheir last day to reply is ${replyBy}. The account can be restricted on ${later(fixDays(c).restrict)}. Please tell me if you want to handle this differently.`],
    // The bank's reason is never given to the client
    bankUsdOff: () => ['An update on your USD account', `Our banking partner has finished its review and could not approve a USD account for you. Your account is still approved, and you can keep using the payouts that don’t need a USD account.${stage === 'Live' ? '' : `\n\nThis is what is left to go live:\n\n${bullets(left)}`}\n\nIf you have any questions, reply here and we will help.`],
    bankAnother: () => ['An update on your onboarding', 'The bank review is taking longer than planned, so we are now working with another banking partner. This usually takes 2 to 3 days. You don’t need to do anything right now. We will write to you as soon as there is a decision.'],
    withdrawn: () => ['Your onboarding is closed', 'Thank you for letting us know. We have closed your onboarding for now. If you change your mind, reply to this email and we will pick it up again.'],
    renew: () => [`Your ${expiringName} expires soon`, `Our records show that your ${expiringName} expires on ${expiringDate}. Please send us an up-to-date copy before then, so your account keeps running smoothly.\n\nIf you have already renewed it, reply here with the new copy.`],
    reassess: () => [`Reassessment needed: ${name}`, `${name} has told us its business activity changed from “${c.reassess?.from || 'what we approved'}” to “${c.reassess?.to || 'something new'}”.\n\nCan you reassess the account and tell me if anything needs to change?`],
    stopped: () => ['An update on your onboarding', 'Thank you for your interest in working with us. After careful review, we are unable to continue your onboarding at this time.\n\nIf you have any questions, reply to this email.'],
    bankask: () => [`Review update needed: ${name}`, `${name} has been in your review since ${niceDate(c.visits.at(-1).from)}.\n\nDo you need anything from us? We would like to give them a date.`],
  }[kind]();
  const hello = INTERNAL[kind] ? 'Hello,' : !c.contact || c.contact === 'Sample contact' ? 'Hello there,' : `Hello ${safe(c.contact)},`;
  return { subject, body: `${hello}\n\n${text}\n\nThank you,\nOnboarding team`, intendedTo: recipientOf(c, kind), label: KINDS[kind] };
}

// The email to open from "Email the client"
export function defaultKind(c) {
  const s = stageOf(c);
  if (c.fixStarted && askedDocs(c).length) return 'fix';
  if (s === 'Company details') return 'details';
  if (s === 'Documents' && (missingDocs(c).length || !c.ticks.terms)) return 'missing';
  return s === 'Going live' ? 'golive' : 'update';
}

export const MAX_SUBJECT = 150, MAX_BODY = 3000;
// Anything a mail app could turn into a link or a call, after undoing look-alike and invisible characters
const tidy = s => s.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/。/g, '.');
const LINK = /:\/\/|www\.|\b(?:https?|ftp|mailto|tel|sms):|[\p{L}\p{N}\p{M}_-]+\.(?!example\b)\p{L}{2,}|\d{1,3}(?:\.\d{1,3}){3}|\d(?:[\s().-]*\d){6,}/iu;

// Returns the first thing wrong with an email, or ''
export function checkEmail({ subject, body }) {
  if (!subject.trim()) return 'Add a subject.';
  if (!body.trim()) return 'Add a message.';
  if (/[\r\n]/.test(subject)) return 'The subject must be one line.';
  if (/\[(write|choose|nothing)[^\]]*\]/.test(subject + body)) return 'Replace the text in [brackets] first.';
  if (subject.length > MAX_SUBJECT) return `Keep the subject under ${MAX_SUBJECT} characters.`;
  if (body.length > MAX_BODY) return `Keep the message under ${MAX_BODY} characters.`;
  const link = tidy(subject + '\n' + body).match(LINK);
  if (link) return `Demo emails can’t contain web addresses or phone numbers. Check “${link[0].trim()}”, or add a space after the full stop.`;
  return '';
}
export const isEmail = s => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/.test(s);

// Returns { state: 'sent' | 'simulated' | 'failed', message }
export async function sendEmail({ url, passcode, to, subject, body, intendedTo, sendKey }, fetcher = fetch) {
  if (!url || !passcode) return { state: 'simulated', message: 'Simulated. No real email was sent.' };
  if (!/^[\x21-\x7e]+$/.test(passcode)) return { state: 'failed', message: 'That passcode isn’t right.' };
  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-demo-passcode': passcode },
      body: JSON.stringify({ to, subject, body, intendedTo, sendKey }),
      signal: AbortSignal.timeout(20000),
    });
    if (res.status === 401 || res.status === 403) return { state: 'failed', message: 'That passcode isn’t right.' };
    const out = await res.json().catch(() => ({}));
    if (res.ok && out.ok === true) return { state: 'sent', message: `Sent to ${to}. Check spam if you don’t see it.` };
    return { state: 'failed', message: typeof out.error === 'string' ? out.error : 'The email wasn’t sent. Try again in a minute.' };
  } catch {
    return { state: 'failed', message: 'We couldn’t confirm this was sent. Check the inbox, then try again.' };
  }
}
