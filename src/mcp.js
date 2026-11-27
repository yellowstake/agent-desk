// MCP tools and a transport-free JSON-RPC handler. The tools return facts and verdicts with citations;
// the assistant that calls them does the writing, so it cannot invent the rules.
import { canContact, canContactMany } from './contact.js';
import { checkCallingWindow, stateRules } from './hours.js';
import { checkLead, checkOutreach, OBSERVATIONS } from './checks.js';
import { leadCost } from './cost.js';
import { toText } from './digest.js';

export const VERSION = '2.0.0';
const leadProps = {
  state: { type: 'string', description: 'Two-letter state of the lead, e.g. FL' },
  zip: { type: 'string', description: '5-digit ZIP; used when state is missing and cross-checked when both are given' },
  phone: { type: 'string', description: 'The lead\'s phone number. Places the lead by area code when no state or ZIP is given, and its area code\'s calling hours also apply' },
  lineType: { type: 'string', enum: ['mobile', 'landline', 'voip', 'pager', 'toll-free'], description: 'Line type of the number, if you know it' },
  inquiryDate: { type: 'string', description: 'When the lead submitted the form (ISO date)' },
  consentText: { type: 'string', description: 'The exact consent wording the person agreed to' },
  agencyName: { type: 'string', description: 'Your agency name, to check whether the consent names you' },
  consentNamesYou: { type: 'boolean', description: 'Set if you already know whether the consent names you' },
  onNationalDnc: { type: 'boolean', description: 'Result of your National Do Not Call scrub, if known' },
  onStateDnc: { type: 'boolean', description: 'Result of the state Do Not Call scrub, if the state keeps one' },
  lastDncScrub: { type: 'string', description: 'Date of your last registry scrub (ISO date)' },
  onInternalDnc: { type: 'boolean', description: 'On your internal do-not-call list or opted out' },
  ownLead: { type: 'boolean', description: 'True if the person contacted your agency directly (not a bought lead)' },
  requestedContact: { type: 'boolean', description: 'The person asked you to contact them (matters for Medicare)' },
  partnerListIncludesYou: { type: 'boolean', description: 'The consent names "partners" and your agency is on that linked partner list' },
  lastPurchaseDate: { type: 'string', description: 'Date of the person\'s last purchase from you, for existing customers (ISO date)' },
  callerIsLicensee: { type: 'boolean', description: 'The licensed agent is personally making the call (applies OK and IN exemptions)' },
  optedOut: { type: 'boolean', description: 'The person asked you to stop' },
  line: { type: 'string', enum: ['auto', 'home', 'life', 'health', 'medicare', 'commercial'] },
  vendor: { type: 'string', description: 'Lead vendor name' },
  certificateClaimed: { type: 'boolean', description: 'Whether you claimed the TrustedForm or Jornaya certificate' },
  licensedStates: { type: 'array', items: { type: 'string' }, description: 'States you are licensed in' },
  callsLast24h: { type: 'number', description: 'Sales contacts made to this person in the last 24 hours' },
  contactLog: { type: 'array', items: { type: 'string' }, description: 'ISO times of earlier sales contacts to this person; gives the exact time a call limit reopens' },
  at: { type: 'string', description: 'ISO time to check; defaults to now' },
};

export const TOOLS = [
  {
    name: 'check_lead_contact',
    description: 'Can an insurance agent contact this lead, by manual call, autodialed or prerecorded call, or text, and when? Checks consent (does it name you, cover texts and automation), the National and state Do Not Call rules, state calling hours and call caps, licensed-agent exemptions, Medicare limits and lead-vendor contract windows. Returns go / wait / check / stop per channel with citations. Send one lead, or `leads` (up to 1,000) plus shared `defaults`.',
    inputSchema: { type: 'object', properties: { ...leadProps, leads: { type: 'array', items: { type: 'object', properties: leadProps } }, defaults: { type: 'object', properties: leadProps } } },
    run: (a) => (Array.isArray(a.leads) ? canContactMany(a.leads, a.defaults || {}) : canContact(a)),
  },
  {
    name: 'check_lead_data',
    description: 'Check a purchased insurance lead for bad data (invalid or fake phone, placeholder or throwaway email, test names, ZIP outside the claimed state) and get a return request for the lead vendor.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, zip: { type: 'string' }, state: { type: 'string' }, observed: { type: 'array', items: { type: 'string', enum: Object.keys(OBSERVATIONS) }, description: 'What happened when you worked the lead' }, vendor: { type: 'string' }, leadId: { type: 'string' }, received: { type: 'string' } } },
    run: checkLead,
  },
  {
    name: 'check_outreach_message',
    description: 'Check an insurance agent\'s text, email, call script or voicemail against TCPA, CAN-SPAM, unfair-trade-practice and CMS Medicare marketing rules. Returns what to fix, with citations.',
    inputSchema: { type: 'object', properties: { channel: { type: 'string', enum: ['sms', 'email', 'call', 'voicemail'] }, line: { type: 'string', enum: ['auto', 'home', 'life', 'health', 'medicare', 'commercial'] }, text: { type: 'string' } }, required: ['channel', 'text'] },
    run: checkOutreach,
  },
  {
    name: 'state_telemarketing_rules',
    description: 'A US state\'s telemarketing rules for insurance agents: calling hours, Sunday and holiday bans, call caps, state Do Not Call list, automated-call law, call-recording consent and licensed-agent exemptions, each with its citation.',
    inputSchema: { type: 'object', properties: { state: { type: 'string', description: 'Two-letter US state code, e.g. PA' } }, required: ['state'] },
    run: ({ state }) => stateRules(state),
  },
  {
    name: 'check_calling_window',
    description: 'Is a sales call to a person in this US state (or ZIP) inside federal and state calling hours at a given time, and when does it open next?',
    inputSchema: { type: 'object', properties: { state: { type: 'string' }, zip: { type: 'string' }, at: { type: 'string', description: 'ISO 8601 time; defaults to now' }, automated: { type: 'boolean', description: 'True for autodialed or prerecorded calls' } } },
    run: checkCallingWindow,
  },
  {
    name: 'insurance_lead_cost',
    description: 'Cost per policy and break-even cost per lead for an insurance lead source, from cost per lead, contact rate, quote rate, close rate and first-year commission.',
    inputSchema: { type: 'object', properties: { costPerLead: { type: 'number' }, contactRate: { type: 'number', description: 'Percent of leads reached' }, quoteRate: { type: 'number', description: 'Percent of contacts quoted (default 100)' }, closeRate: { type: 'number', description: 'Percent of quotes that bind' }, commission: { type: 'number', description: 'First-year commission per policy in USD' } }, required: ['costPerLead', 'contactRate', 'closeRate', 'commission'] },
    run: leadCost,
  },
];

const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

// One JSON-RPC message in, one reply (or null for notifications) out.
export function handleMcpMessage(msg, { serverInfo = {} } = {}) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid request');
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case 'initialize':
      return rpc(msg.id, {
        protocolVersion: msg.params?.protocolVersion || '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'agent-desk', title: 'Agent Desk', version: VERSION, websiteUrl: 'https://yellowstake.com/tools/agent-desk', ...serverInfo },
        instructions: 'Compliance and lead tools for US insurance agents who buy leads: can I contact this lead (by call, autodialer or text, and when), is this lead bad and returnable, is this message compliant, state telemarketing rules, calling hours, and lead cost. Answers cite their rules and are planning aids, not legal advice. Write any drafts yourself from these facts.',
      });
    case 'ping': return rpc(msg.id, {});
    case 'tools/list': return rpc(msg.id, { tools: TOOLS.map(({ run, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${msg.params?.name}`);
      const out = tool.run(msg.params?.arguments || {});
      // Readable text for people and models; the full result stays in structuredContent for programs.
      return rpc(msg.id, { content: [{ type: 'text', text: toText(tool.name, out) }], structuredContent: out, isError: Boolean(out.error) });
    }
    default: return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
