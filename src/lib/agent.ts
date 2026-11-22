import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cfg, KINDS } from './config.ts';
import { parseMoney, type Receipt, type ReceiptItem } from './receipts.ts';
import type { Scraped } from './scrape.ts';

export type Analysis = { title: string; summary: string; notes: string; tags: string[]; kind: string; keywords: string[]; receipt: Receipt | null };
const LANG_NAME: Record<string, string> = { 'pt-BR': 'Brazilian Portuguese (pt-BR)', en: 'English' };

export function buildPrompt(url: string, s: Scraped, locale: string, userNotes: string) {
  const lang = LANG_NAME[locale] || locale;
  const data = [
    `URL: ${url}`, `Page title: ${s.title}`, `Meta description: ${s.description}`, s.siteName && `Site name: ${s.siteName}`,
    s.price && `Price: ${s.price}`, s.headings.length && `Headings: ${s.headings.join(' | ')}`,
    s.jsonld && `Structured data: ${s.jsonld.slice(0, 1500)}`, userNotes && `User note: ${userNotes}`, `Page text:\n${s.text.slice(0, 5000)}`,
  ].filter(Boolean).join('\n');
  return `You classify a saved web link so the owner can find it later by remembering WHAT it does, not its name.
Do NOT use any tools, do NOT read files. Answer from the data below only. Output ONE JSON object and nothing else (no markdown fences).
Write every value in ${lang}.
Schema:
{"title": "clear name of the site/product/page, max 80 chars",
 "summary": "2-3 sentences: what it is, what it does, who it is for, standout details (price, free/paid, platform)",
 "notes": "1 short sentence: why it could be useful / when to use it",
 "kind": one of ${JSON.stringify(KINDS)},
 "tags": 5-10 short lowercase topical tags (1-2 words each, hyphen for spaces, no # symbol, mix of function, topic, category),
 "keywords": 8-15 extra search words/synonyms/related phrases a person might type to find it, including the main synonyms of what it does,
 "receipt": OPTIONAL — include ONLY when the page is a nota fiscal / electronic invoice (NF-e/NFC-e) or a purchase receipt:
   {"vendor": "razão social do emissor", "cnpj": "CNPJ do emissor (only digits)", "date": "data de emissão como aparece na página",
    "total": valor a pagar as a plain number (ex: 123.45), "tax": total de tributos incidentes as a plain number (null if not shown),
    "discount": descontos/promoções as a plain number (null or 0 if none),
    "items": [{"name": "descrição do item", "qty": 2, "unit": 10.5, "total": 21.0}, …]}
When "receipt" is filled: set "kind" to "receipt", the summary MUST state vendor, date, total paid and (if any) the discount, and tags must include "nota-fiscal" and the vendor name. When the page is NOT a receipt, omit the "receipt" key completely.
<data>
${data}
</data>`;
}

export function extractJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON in agent output');
  return JSON.parse(t.slice(a, b + 1));
}

function coerceReceipt(o: unknown): Receipt | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const items: ReceiptItem[] = (Array.isArray(r.items) ? r.items : []).map((it) => {
    const x = (it || {}) as Record<string, unknown>;
    return {
      name: String(x.name || '').slice(0, 200),
      qty: typeof x.qty === 'number' ? x.qty : parseMoney(x.qty),
      unit: parseMoney(x.unit ?? x.unitPrice ?? x.price),
      total: parseMoney(x.total ?? x.value),
    };
  }).filter((it) => it.name);
  const vendor = String(r.vendor || r.razao_social || '').slice(0, 200);
  const cnpj = String(r.cnpj || '').replace(/\D/g, '').slice(0, 20);
  const issuedAt = String(r.date || r.issued_at || r.data || '').slice(0, 40);
  if (!vendor && !cnpj && !items.length && r.total === undefined) return null;
  return { vendor, cnpj, issued_at: issuedAt, total: parseMoney(r.total), tax: parseMoney(r.tax ?? r.taxes), discount: parseMoney(r.discount ?? r.desconto), items };
}

export function coerce(o: any, fallback: { title: string; description: string }): Analysis {
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[,;]/) : []);
  const kind = (KINDS as readonly string[]).includes(o?.kind) ? o.kind : 'other';
  return {
    title: String(o?.title || fallback.title || '').slice(0, 120), summary: String(o?.summary || fallback.description || '').slice(0, 1200),
    notes: String(o?.notes || '').slice(0, 400), tags: arr(o?.tags).map((s) => s.trim()).filter(Boolean).slice(0, 12), kind,
    keywords: arr(o?.keywords).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    receipt: coerceReceipt(o?.receipt),
  };
}

export function runOpenCode(prompt: string, timeoutMs = 120000): Promise<string> {
  return new Promise((resolve, reject) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-agent-'));
    const p = spawn(cfg.opencodeBin, ['run', '--model', cfg.opencodeModel, '--format', 'json', prompt], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('agent timeout')); }, timeoutMs);
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => {
      clearTimeout(t); fs.rmSync(cwd, { recursive: true, force: true });
      const texts: string[] = [];
      for (const line of out.split('\n')) { try { const e = JSON.parse(line); if (e.type === 'text' && e.part?.text) texts.push(e.part.text); } catch { /* ignore */ } }
      if (!texts.length) return reject(new Error(`agent produced no text (exit ${code}): ${err.slice(-300) || out.slice(-300)}`));
      resolve(texts.join('\n'));
    });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
  });
}

export async function analyze(url: string, s: Scraped, locale: string, userNotes: string): Promise<Analysis> {
  const prompt = buildPrompt(url, s, locale, userNotes);
  let lastErr: unknown;
  for (let i = 0; i < 2; i++) {
    try { return coerce(extractJson(await runOpenCode(prompt)), { title: s.title, description: s.description }); }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}
