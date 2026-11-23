#!/usr/bin/env node
/**
 * LinkVault MCP server (stdio). Gives any MCP client — Hermes, Claude, etc —
 * read AND write access to a LinkVault second brain over its REST API.
 *
 * Env: LV_TOKEN (required, an API token: Account → API tokens) and
 *      LV_API (default http://192.168.0.46:3100).
 *
 * Zero deps: speaks JSON-RPC 2.0 over newline-delimited stdio.
 */
import readline from 'node:readline';

const API = process.env.LV_API || 'http://192.168.0.46:3100';
const TOKEN = process.env.LV_TOKEN || '';
if (!TOKEN) { console.error('[linkvault-mcp] LV_TOKEN is required'); process.exit(1); }

const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');

async function api(method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.error === 'string' ? j.error : 'HTTP ' + r.status);
  return j;
}

const fmt = (n) => new Date(n * 1000).toISOString().replace('T', ' ').slice(0, 16);

const TOOLS = [
  {
    name: 'search_items', description: 'Search the user\'s second brain (links AND notes) by what they do. Full-text, typo-tolerant and semantic. Supports operators: tag:x domain:x kind:x "phrase" -exclude after:30d',
    inputSchema: { type: 'object', properties: {
      query: { type: 'string', description: 'free text, remember-by-what-it-does' },
      type: { type: 'string', enum: ['link', 'note'], description: 'restrict to links or notes' },
      limit: { type: 'number', description: 'default 10' },
    }, required: ['query'] },
    run: async (p) => {
      const q = new URLSearchParams({ q: p.query || '', sort: 'relevance', limit: String(Math.min(p.limit || 10, 30)) });
      if (p.type) q.set('type', p.type);
      const r = await api('GET', '/api/links?' + q);
      if (!r.items?.length) return `Nothing found for "${p.query}".`;
      const lines = r.items.map((i) => {
        const head = `- #${i.id} ${i.title || i.domain}${i.item_type === 'note' ? ' [nota]' : ''}`;
        const sum = i.summary || (i.body || '').slice(0, 120) || '';
        return `${head}\n  ${sum}${i.tags?.length ? '\n  tags: ' + i.tags.join(', ') : ''}\n  ${i.item_type === 'note' ? '' : i.url}`;
      });
      return `${r.total} result(s)${r.mode !== 'browse' ? ' (' + r.mode + ')' : ''}\n` + lines.join('\n');
    },
  },
  {
    name: 'get_item', description: 'Read one item in full: link (summary, notes, tags, keywords, snapshots) or note (markdown body, wiki links, backlinks).',
    inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
    run: async (p) => {
      const l = await api('GET', '/api/links/' + p.id);
      const out = [`#${l.id} ${l.title || l.domain}`, l.item_type === 'note' ? '[nota]' : l.url, ''];
      if (l.summary) out.push(l.summary);
      if (l.receipt) {
        const r = l.receipt;
        const brl = (n) => n != null ? 'R$ ' + Number(n).toFixed(2) : '—';
        out.push('', '--- nota fiscal ---',
          `emitida por: ${r.vendor || '—'}${r.cnpj ? ' (CNPJ ' + r.cnpj + ')' : ''}${r.issued_at ? ' · ' + r.issued_at : ''}`);
        for (const it of r.items || []) out.push(`- ${it.name}${it.qty != null ? ` · ${it.qty}x` : ''}${it.total != null ? ' · ' + brl(it.total) : ''}`);
        const itemsSum = (r.items || []).reduce((s, it) => s + (Number(it.total) || 0), 0);
        if (r.discount) out.push(`itens: ${brl(itemsSum)} · descontos: -${brl(r.discount)}`);
        out.push(`total: ${brl(r.total)} · tributos: ${brl(r.tax)}`);
      }
      if (l.transcript?.blocks?.length) {
        const b = l.transcript.blocks;
        const mmss = (t) => Math.floor(t / 3600) ? [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((x, i) => i === 0 ? x : String(x).padStart(2, '0')).join(':') : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
        out.push('', `--- transcrição (${l.transcript.lang || 'auto'}) ---`);
        for (const x of b.slice(0, 3)) out.push(`[${mmss(x.t)}] ${String(x.text).slice(0, 100)}`);
        out.push(`… ${b.length} trechos no total; o texto completo está indexado para busca.`);
      }
      if (l.body) out.push('', '--- corpo ---', l.body.slice(0, 8000));
      if (l.notes) out.push('', 'nota do dono: ' + l.notes);
      if (l.keywords) out.push('keywords: ' + l.keywords);
      if (l.tags?.length) out.push('tags: ' + l.tags.join(', '));
      out.push(`salvo em ${fmt(l.created_at)}${l.open_count ? ` · aberto ${l.open_count}x` : ''}`);
      if (l.backlinks?.length) out.push('mencionado em: ' + l.backlinks.map((b) => `#${b.id} ${b.title}`).join(' · '));
      if (l.snapshots?.length) out.push(`${l.snapshots.length} cópia(s) offline (a última de ${fmt(l.snapshots[0].created_at)})`);
      if (l.error) out.push('erro: ' + l.error);
      return out.join('\n');
    },
  },
  {
    name: 'save_link', description: 'Save a link into the second brain. The worker scrapes it, the agent writes title/summary/tags, and it becomes searchable — the caller does not need to describe the page.',
    inputSchema: { type: 'object', properties: {
      url: { type: 'string' }, note: { type: 'string', description: 'why it was saved / context (optional)' },
    }, required: ['url'] },
    run: async (p) => {
      const r = await api('POST', '/api/links', { url: p.url, notes: p.note || '' });
      const first = (r.results || [])[0] || {};
      if (first.error) return 'Invalid URL.';
      if (first.duplicate) return `Already saved as #${first.id}.`;
      return `Saved as #${first.id}. The agent is scraping and tagging it now; searchable within a minute.`;
    },
  },
  {
    name: 'create_note', description: 'Create a markdown note in the second brain. Mention existing items with [[exact title]] to link them (backlinks flow both ways).',
    inputSchema: { type: 'object', properties: {
      title: { type: 'string' }, body: { type: 'string', description: 'markdown' }, tags: { type: 'array', items: { type: 'string' } },
    } },
    run: async (p) => {
      const r = await api('POST', '/api/notes', { title: p.title || '', body: p.body || '', tags: p.tags || [] });
      return `Note #${r.id} created${p.tags?.length ? ' with tags ' + p.tags.join(', ') : ''}.`;
    },
  },
  {
    name: 'set_reminder', description: 'Schedule a reminder (fired to the user\'s Telegram at the scheduled time). Requires an ISO datetime or epoch seconds; optionally recurring.',
    inputSchema: { type: 'object', properties: {
      when: { type: 'string', description: 'ISO 8601 datetime (e.g. 2026-12-25T09:00:00-03:00) or epoch seconds' },
      text: { type: 'string' }, item_id: { type: 'number' }, recurrence: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly'] },
    }, required: ['when'] },
    run: async (p) => {
      const at = /^\d+$/.test(String(p.when)) ? Number(p.when) : Math.floor(new Date(p.when).getTime() / 1000);
      if (!Number.isFinite(at) || at <= Date.now() / 1000 + 30) return 'Invalid or past datetime — use a future ISO datetime or epoch.';
      const r = await api('POST', '/api/reminders', { remind_at: at, text: p.text || '', item_id: p.item_id, recurrence: p.recurrence || 'none' });
      if (r.error) return 'Rejected: ' + r.error;
      return `Reminder #${r.id} set for ${fmt(at)}${p.recurrence && p.recurrence !== 'none' ? ' (' + p.recurrence + ')' : ''}.`;
    },
  },
];

async function dispatch(params) {
  const tool = TOOLS.find((t) => t.name === params?.name);
  if (!tool) throw new Error('unknown tool ' + params?.name);
  let text;
  try { text = await tool.run(params.arguments || {}); }
  catch (e) { return { content: [{ type: 'text', text: String(e?.message || e) }], isError: true }; }
  return { content: [{ type: 'text', text: String(text) }] };
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let msg; try { msg = JSON.parse(s); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined || id === null) return; // notification (initialized, cancelled…)
  Promise.resolve().then(async () => {
    if (method === 'initialize') return { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'linkvault', version: '1.0.0' } };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools: TOOLS.map(({ run, ...t }) => t) };
    if (method === 'tools/call') return await dispatch(params);
    throw new Error('unknown method ' + method);
  }).then((result) => result !== undefined && send({ jsonrpc: '2.0', id, result }))
    .catch((e) => send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e?.message || e) } }));
});
