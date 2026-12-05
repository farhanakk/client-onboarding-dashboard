// Everything that is likely to change: limits, reminder days, document lists, reasons, sample clients.
// "docs" = published by EngageX Pay. "ours" = our own suggestion.
import { isUS } from './countries.js';

export const TODAY = '2026-12-07'; // fixed, so the sample day counts never drift

// Public address of the send step in n8n. Empty means every send is simulated.
export const SEND_URL = 'https://onboarding-demo.tailb2c48d.ts.net/webhook/onboarding-send';

export const STAGES = ['Company details', 'Documents', 'Compliance review', 'Fix needed', 'Bank review', 'Going live', 'Live'];
export const ALL_STAGES = [...STAGES, 'Rejected'];
export const API_STATUSES = ['INCOMPLETE', 'ASSOCIATED_PARTIES_REMAINING', 'PROCESSING', 'REVIEWING', 'IN_COMPLIANCE', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED'];

// Business days
export const LIMITS = {
  'Company details': 3, // ours
  'Documents': 5,       // ours
  'Bank review': 3,     // docs: "about 2 to 3 days", typical and not a promise
  'Going live': 5,      // ours
};
export const REVIEW_LIMITS = { low: 1, standard: 2, high: 4, 'politically exposed': 5 }; // docs
export const REPLY_DAYS = 3; // ours: wait this many business days before reminding again
export const RENEW_DAYS = 30; // ours: ask for a renewed document this many days before it expires

// Calendar days since we asked for a correct document (docs)
export const FIX_DAYS = {
  normal: { remind: 7, final: 12, reply: 14, restrict: 15, offboard: 30 },
  urgent: { remind: 3, final: 5, reply: 7, restrict: 8, offboard: 30 },
};

export const INTERNAL = { reviewer: 'compliance@ourteam.example', escalate: 'compliance@ourteam.example', reassess: 'compliance@ourteam.example', bankask: 'onboarding@bank.example' };

const D = {
  reg: ['Registration document', 'REGISTRATION_DOCUMENT'],
  art: ['Constitutional document', 'CONSTITUTIONAL_DOCUMENT'],
  trust: ['Formation document', 'FORMATION_DOCUMENT'],
  dir: ['Evidence of directors and controllers', 'EVIDENCE_OF_DIRECTORS_AND_CONTROLLERS'],
  sign: ['Proof of signatory authority', 'PROOF_OF_SIGNATORY_AUTHORITY'],
  addr: ['Proof of address', 'PROOF_OF_ADDRESS'],
  tax: ['Tax exempt entity confirmation', 'TAX_EXEMPT_ENTITY_CONFIRMATION'],
  wealth: ['Proof of source of wealth', 'PROOF_OF_SOURCE_OF_WEALTH'],
  funds: ['Proof of source of funds', 'PROOF_OF_SOURCE_OF_FUNDS'],
  share: ['Shareholder register', 'SHAREHOLDER_REGISTER'],
  inc: ['Certificate of incumbency', 'CERT_OF_INCUMBENCY'],
  esign: ['E-signature certificate', 'E_SIGNATURE_CERTIFICATE'],
  activity: ['Proof of nature of business', 'PROOF_OF_NATURE_OF_BUSINESS'],
  name: ['Proof of entity name change', 'PROOF_OF_ENTITY_NAME_CHANGE'],
  taxid: ['Proof of tax identification', 'PROOF_OF_TAX_IDENTIFICATION'],
  chart: ['Ownership chart', 'OWNERSHIP_CHART'],
  licence: ['Business licence', 'PROOF_OF_NATURE_OF_BUSINESS_LICENSE'],
  aml: ['Anti-money-laundering policy', 'PROOF_OF_NATURE_OF_BUSINESS_AML_POLICY'],
  owners: ['ID and proof of address for owners and directors', null],
};
const COMPANY = ['reg', 'art', 'dir', 'sign', 'addr', 'funds', 'share', 'inc', 'esign'];
const CHARITY = ['reg', 'art', 'sign', 'addr', 'tax', 'wealth', 'funds', 'inc', 'esign'];
const BY_TYPE = {
  'LLC': COMPANY,
  'Corporation': COMPANY,
  'Publicly listed company': COMPANY,
  'Partnership': COMPANY.filter(k => k !== 'dir'),
  'Sole proprietor': ['activity', 'name', 'taxid', 'addr', 'funds'],
  'Non-profit': CHARITY,
  'Charity': CHARITY,
  'Private foundation': CHARITY,
  'Trust': ['trust', 'sign', 'addr', 'funds', 'esign'],
  'Public agency': ['art', 'sign', 'addr', 'funds', 'share', 'esign'],
};
export const TYPES = Object.keys(BY_TYPE);

// The documents one client needs, as [{ name, code }]
export function documentsFor({ type, country, companyOwner, activity }) {
  const keys = BY_TYPE[type].filter(k => k !== 'dir' || !isUS(country));
  if (companyOwner) keys.push('chart');
  if (activity === 'disclose') keys.push('licence', 'aml');
  return [...keys, 'owners'].map(k => ({ name: D[k][0], code: D[k][1] }));
}

export const ACTIVITIES = {
  none: 'Nothing to disclose',
  disclose: 'Regulated or high risk, must be disclosed',
  prohibited: 'Prohibited',
};
export const ACTIVITY_HELP = {
  none: '',
  disclose: 'Money services, lending or banking, currency exchange, holding client funds, or processing payments for others. Adds the business licence and anti-money-laundering policy. Each case is decided on its own.',
  prohibited: 'For example weapons, gambling, adult content, tobacco, cannabis, medicines, precious metals, jewellery, luxury goods, debt collection or multi-level marketing.',
};

export const WRONG_REASONS = ['It is more than 90 days old', 'The company name doesn’t match the registration document', 'Ownership doesn’t add up to 100%', 'The document has expired', 'Some pages are missing', 'It isn’t signed'];
export const REJECT_REASONS = ['Documents could not be verified', 'Ownership could not be confirmed', 'Business type is not supported', 'Country is not supported', 'Did not pass compliance checks', 'Client did not send what we asked for', 'Client withdrew', 'Other'];

// Made-up clients. Expected results for each one are in tests/rules.test.js.
export const SAMPLES = [
  { id: 'C01', name: 'Sample Payroll LLC', country: 'UAE', type: 'LLC', risk: 'standard', owner: 'Farhan', apiStatus: 'ACTION_REQUIRED', currencies: 'USD, AED', visits: [['Company details', '2026-11-13'], ['Documents', '2026-11-16'], ['Compliance review', '2026-11-23'], ['Fix needed', '2026-11-25']], fixStarted: '2026-11-25', wrong: ['Shareholder register', 'Ownership adds up to 92%, not 100%'], emails: [['fix', '2026-11-25'], ['remind', '2026-12-02']] },
  { id: 'C02', name: 'Sample Marketplace Pte', country: 'Singapore', currencies: 'USD, SGD', type: 'Corporation', risk: 'standard', owner: 'Farhan', apiStatus: 'ACTION_REQUIRED', usesApi: true, visits: [['Company details', '2026-11-16'], ['Documents', '2026-11-18'], ['Compliance review', '2026-11-26'], ['Fix needed', '2026-11-30']], fixStarted: '2026-11-30', wrong: ['Proof of address', 'It is more than 90 days old'], emails: [['fix', '2026-11-30']] },
  { id: 'C03', name: 'Sample Software LLC', country: 'India', currencies: 'USD, INR', type: 'LLC', risk: 'standard', owner: 'Alex', apiStatus: 'REVIEWING', usesApi: true, visits: [['Company details', '2026-11-23'], ['Documents', '2026-11-24'], ['Compliance review', '2026-12-02']] },
  { id: 'C04', name: 'Sample Textiles Ltd', country: 'Turkey', currencies: 'USD, TRY', type: 'LLC', risk: 'high', owner: 'Alex', apiStatus: 'REVIEWING', visits: [['Company details', '2026-11-24'], ['Documents', '2026-11-26'], ['Compliance review', '2026-12-03']] },
  { id: 'C05', name: 'Sample Logistics Ltd', country: 'Kenya', currencies: 'USD, KES', type: 'Corporation', risk: 'high', owner: 'Farhan', apiStatus: 'APPROVED', bankDecision: 'PENDING', visits: [['Company details', '2026-11-16'], ['Documents', '2026-11-18'], ['Compliance review', '2026-11-26'], ['Bank review', '2026-12-01']] },
  { id: 'C06', name: 'Sample Freelance LLC', country: 'Pakistan', currencies: 'USD, PKR', type: 'LLC', risk: 'standard', owner: 'Alex', apiStatus: 'INCOMPLETE', usesApi: true, received: 4, visits: [['Company details', '2026-11-20'], ['Documents', '2026-11-24']], emails: [['missing', '2026-12-01']] },
  { id: 'C07', name: 'Sample Learning Society', country: 'Nigeria', phone: '', registration: '', type: 'Non-profit', risk: 'high', owner: 'Farhan', apiStatus: 'INCOMPLETE', currencies: 'USD, NGN', visits: [['Company details', '2026-12-04']] },
  { id: 'C08', name: 'Sample Wallet Inc', country: 'Brazil', localPayouts: false, type: 'Corporation', risk: 'high', owner: 'Alex', apiStatus: 'APPROVED', usesApi: true, activity: 'disclose', visits: [['Company details', '2026-10-27'], ['Documents', '2026-10-29'], ['Compliance review', '2026-11-12'], ['Bank review', '2026-11-18'], ['Going live', '2026-11-25']], emails: [['golive', '2026-12-04']] },
  { id: 'C09', name: 'Sample Design LLC', country: 'United Kingdom', currencies: 'USD, GBP', regExpiry: '2026-12-28', type: 'LLC', risk: 'low', owner: 'Farhan', apiStatus: 'APPROVED', firstPayment: '2026-11-27', visits: [['Company details', '2026-11-02'], ['Documents', '2026-11-04'], ['Compliance review', '2026-11-12'], ['Bank review', '2026-11-13'], ['Going live', '2026-11-18'], ['Live', '2026-11-27']] },
  { id: 'C10', name: 'Sample Consulting', country: 'Indonesia', type: 'Sole proprietor', risk: 'low', owner: 'Alex', apiStatus: 'REVIEWING', needsUsd: false, currencies: 'IDR', visits: [['Company details', '2026-11-18'], ['Documents', '2026-11-19'], ['Compliance review', '2026-11-26'], ['Fix needed', '2026-11-30'], ['Compliance review', '2026-12-04']] },
  { id: 'C11', name: 'Sample Trading Ltd', country: 'Bahrain', localPayouts: false, type: 'LLC', risk: 'high', owner: 'Farhan', apiStatus: 'APPROVED', bankDecision: 'REJECTED', rejected: { by: 'bank', reason: 'Ownership could not be confirmed', details: '' }, visits: [['Company details', '2026-11-04'], ['Documents', '2026-11-06'], ['Compliance review', '2026-11-17'], ['Bank review', '2026-11-19'], ['Rejected', '2026-11-25']] },
  { id: 'C12', name: 'Sample Booking GmbH', country: 'Germany', currencies: 'USD, EUR', type: 'LLC', risk: 'standard', owner: 'Alex', apiStatus: 'APPROVED', usesApi: true, firstPayment: '2026-11-18', fixStarted: '2026-12-04', askedBy: 'bank', wrong: ['Registration document', 'The document has expired'], visits: [['Company details', '2026-10-20'], ['Documents', '2026-10-22'], ['Compliance review', '2026-10-30'], ['Bank review', '2026-11-03'], ['Going live', '2026-11-06'], ['Live', '2026-11-18']] },
];
