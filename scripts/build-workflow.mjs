// Builds n8n/send-email.json from the code files, so the tested code is the code that runs.
import { readFileSync, writeFileSync } from 'node:fs';
const code = f => readFileSync(new URL(`../n8n/${f}`, import.meta.url), 'utf8');
const TABLE = { __rl: true, mode: 'name', value: 'onboarding_demo_sends' };
const node = (name, type, typeVersion, x, y, parameters, extra = {}) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, type: 'n8n-nodes-base.' + type, typeVersion, position: [x, y], parameters, ...extra });
const respond = (name, x, y, from = '$json') => node(name, 'respondToWebhook', 1.1, x, y, { respondWith: 'json', responseBody: `={{ JSON.stringify(${from}.reply) }}`, options: { responseCode: `={{ ${from}.status }}` } });
const isTrue = (name, field) => node(name.text, 'if', 2, name.x, name.y, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, combinator: 'and', conditions: [{ id: field, leftValue: `={{ $json.${field} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} });
const condition = (keyName, condition, keyValue) => ({ filters: { conditions: [{ keyName, condition, keyValue }] }, matchType: 'allConditions' });
const column = (name, type = 'string') => ({ id: name, displayName: name, required: false, defaultMatch: false, display: true, type, canBeUsedToMatch: true });
const to = (...names) => names.map(n => (n ? [{ node: n, type: 'main', index: 0 }] : []));

const workflow = {
  name: 'Onboarding demo: send email',
  nodes: [
    node('Webhook', 'webhook', 2, 0, 0, { httpMethod: 'POST', path: 'onboarding-send', authentication: 'headerAuth', responseMode: 'responseNode', options: { allowedOrigins: 'https://farhanakk.github.io' } }, { webhookId: 'onboarding-send' }),
    node('Check the email', 'code', 2, 220, 0, { jsCode: code('check-email.js') }),
    isTrue({ text: 'Email allowed?', x: 440, y: 0 }, 'go'),
    node('Make the table', 'dataTable', 1.1, 660, -120, { resource: 'table', operation: 'create', tableName: TABLE.value, columns: { column: [{ name: 'day', type: 'string' }, { name: 'sendKey', type: 'string' }, { name: 'person', type: 'string' }] }, options: { createIfNotExists: true } }),
    node('Forget earlier days', 'dataTable', 1.1, 880, -120, { resource: 'row', operation: 'deleteRows', dataTableId: TABLE, ...condition('day', 'neq', "={{ $('Check the email').first().json.day }}"), options: {} }, { alwaysOutputData: true }),
    node('Book a place', 'dataTable', 1.1, 1100, -120, { resource: 'row', operation: 'insert', dataTableId: TABLE, columns: { mappingMode: 'defineBelow', value: { day: "={{ $('Check the email').first().json.day }}", sendKey: "={{ $('Check the email').first().json.sendKey }}", person: "={{ $('Check the email').first().json.person }}" }, schema: [column('day'), column('sendKey'), column('person')] }, options: {} }, { executeOnce: true }),
    node('Today’s bookings', 'dataTable', 1.1, 1320, -120, { resource: 'row', operation: 'get', dataTableId: TABLE, ...condition('day', 'eq', "={{ $('Check the email').first().json.day }}"), returnAll: true }),
    node('Check the limits', 'code', 2, 1540, -120, { jsCode: code('check-limits.js') }),
    isTrue({ text: 'Within limits?', x: 1760, y: -120 }, 'go'),
    node('Send with Gmail', 'httpRequest', 4.2, 1980, -240, { method: 'POST', url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', authentication: 'predefinedCredentialType', nodeCredentialType: 'googleOAuth2Api', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ raw: $json.raw }) }}', options: { timeout: 20000 } }, { onError: 'continueErrorOutput' }),
    node('Sent', 'set', 3.4, 2200, -340, { mode: 'raw', jsonOutput: '{ "status": 200, "reply": { "ok": true } }', options: {} }),
    node('Did Gmail refuse?', 'code', 2, 2200, -140, { jsCode: code('send-failed.js') }),
    isTrue({ text: 'Free the place?', x: 2420, y: -140 }, 'free'),
    node('Free the place', 'dataTable', 1.1, 2640, -220, { resource: 'row', operation: 'deleteRows', dataTableId: TABLE, ...condition('id', 'eq', "={{ $json.id }}"), options: {} }, { alwaysOutputData: true }),
    respond('Reply', 2860, 0),
    respond('Reply after freeing', 2860, -220, "$('Did Gmail refuse?').first().json"),
  ],
  connections: {
    'Webhook': { main: to('Check the email') },
    'Check the email': { main: to('Email allowed?') },
    'Email allowed?': { main: to('Make the table', 'Reply') },
    'Make the table': { main: to('Forget earlier days') },
    'Forget earlier days': { main: to('Book a place') },
    'Book a place': { main: to('Today’s bookings') },
    'Today’s bookings': { main: to('Check the limits') },
    'Check the limits': { main: to('Within limits?') },
    'Within limits?': { main: to('Send with Gmail', 'Reply') },
    'Send with Gmail': { main: to('Sent', 'Did Gmail refuse?') },
    'Sent': { main: to('Reply') },
    'Did Gmail refuse?': { main: to('Free the place?') },
    'Free the place?': { main: to('Free the place', 'Reply') },
    'Free the place': { main: to('Reply after freeing') },
  },
  settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'none', saveManualExecutions: false, saveExecutionProgress: false },
  active: false,
};
writeFileSync(new URL('../n8n/send-email.json', import.meta.url), JSON.stringify(workflow, null, 2) + '\n');
