// Code node "Did Gmail refuse?". Only a clear refusal frees the booked place for another try.
// A timeout or a server error may still have sent the email, so its place stays taken.
const e = $input.first().json.error || {};
const code = Number(e.httpCode || e.status || e.statusCode || (String(e.message || '').match(/\b([45]\d\d)\b/) || [])[1] || 0);
const refused = code >= 400 && code < 500 && code !== 408;
return [{ json: {
  free: refused,
  id: $('Check the limits').first().json.id,
  status: refused ? 502 : 504,
  reply: { ok: false, error: refused ? 'Gmail didn’t accept the email. Try again in a minute.' : 'We couldn’t confirm this was sent. Check the inbox before trying again.' },
} }];
