// Each visitor's clients live in their own browser. Nothing is shared or sent anywhere.
import { SAMPLES, API_STATUSES, TYPES } from './settings.js';
import { sampleClient } from './rules.js';
import { draft } from './emails.js';

const KEY = 'onboarding-demo-v2';
export const samples = () => SAMPLES.map(s => sampleClient(s, draft));

export function load(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (Array.isArray(saved) && saved.length && saved.every(c => /^C\d+$/.test(c.id) && API_STATUSES.includes(c.apiStatus) && TYPES.includes(c.type) && c.docs?.length && c.visits?.length && c.ticks && c.emails && c.history)) return saved;
  } catch { /* unreadable or blocked: start again from the samples */ }
  return samples();
}
export function save(clients, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(clients)); } catch { /* private window: changes last until the tab closes */ }
}
export function reset(storage = globalThis.localStorage) {
  try { storage.removeItem(KEY); } catch { /* nothing saved */ }
  return samples();
}
export const onOtherTab = fn => addEventListener('storage', e => { if (e.key === KEY || e.key === null) fn(); });
