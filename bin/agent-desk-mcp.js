#!/usr/bin/env node
// Local MCP server over stdio: `npx agent-desk-mcp`. Reads newline-delimited JSON-RPC from stdin.
// Everything runs on your machine; no network calls, nothing stored.
// With local numbering data (`npx agent-desk-numbering`), it also offers lookup_phone and adds phone details
// (line type, carrier, numbers that cannot be in service) to lead checks, like the hosted server.
import { createInterface } from 'node:readline';
import { handleMcpMessage, toText } from '../src/index.js';
import { hasNumberingData, lookupPhones } from '../src/phone.js';

const numbering = hasNumberingData();
const LOOKUP_TOOL = {
  name: 'lookup_phone',
  title: 'Phone number lookup',
  description: 'Look up US phone numbers in a local copy of the NANPA numbering data: the carrier the number block was assigned to, line type (mobile, landline, VoIP, pager, toll-free), rate center, state and time zone, and whether the exchange or thousands-block is unassigned (a number that cannot be in service). Ported numbers keep their original carrier.',
  inputSchema: { type: 'object', properties: { phones: { type: 'array', items: { type: 'string' }, maxItems: 1000 } }, required: ['phones'] },
};
const ENRICH = { check_lead_contact: 'contact', check_lead_data: 'lead' };
const reply = (id, out) => ({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: toText(LOOKUP_TOOL.name, out) }], structuredContent: out, isError: Boolean(out.error) } });

function handle(msg) {
  if (numbering && msg?.method === 'tools/call' && msg.params?.name === LOOKUP_TOOL.name && msg.id !== undefined) {
    const phones = msg.params.arguments?.phones;
    if (!Array.isArray(phones) || !phones.length) return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Send phones as a non-empty array.' } };
    return reply(msg.id, { results: lookupPhones(phones.slice(0, 1000).map(String)) });
  }
  const kind = numbering && msg?.method === 'tools/call' && ENRICH[msg.params?.name];
  const a = kind && msg.params.arguments;
  if (a && typeof a === 'object') {
    const leads = (kind === 'contact' && Array.isArray(a.leads) ? a.leads : [a]).filter((l) => l && typeof l === 'object' && l.phone && !l.phoneInfo).slice(0, 1000);
    lookupPhones(leads.map((l) => String(l.phone))).forEach((info, i) => { leads[i].phoneInfo = info; });
  }
  const r = handleMcpMessage(msg, { serverInfo: { title: 'Agent Desk (local)' } });
  if (numbering && msg?.method === 'tools/list' && r?.result?.tools) r.result.tools.push(LOOKUP_TOOL);
  return r;
}

const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  for (const m of Array.isArray(msg) ? msg : [msg]) {
    let r;
    try { r = handle(m); } catch (e) { r = m?.id !== undefined ? { jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(e.message || e) } } : null; }
    if (r) send(r);
  }
});
