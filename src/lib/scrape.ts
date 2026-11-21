import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { chromium, type Browser } from 'playwright-core';
import { cfg } from './config.ts';
import { assertPublicUrl } from './ssrf.ts';

export type Scraped = {
  finalUrl: string; title: string; description: string; siteName: string; lang: string; ogImage: string | null;
  text: string; headings: string[]; price: string | null; jsonld: string; shot: Buffer | null; blocked: boolean;
  html: string; // rendered DOM, kept for the offline snapshot
};

let browser: Browser | null = null;
async function getBrowser() {
  if (browser?.isConnected()) return browser;
  browser = await chromium.launch({ executablePath: cfg.chromiumPath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  return browser;
}
export async function closeBrowser() { await browser?.close().catch(() => {}); browser = null; }

const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

export function parseHtml(html: string, baseUrl: string): Omit<Scraped, 'shot' | 'finalUrl' | 'blocked' | 'html'> {
  const $ = cheerio.load(html);
  const meta = (n: string) => $(`meta[property="${n}"],meta[name="${n}"]`).first().attr('content')?.trim() || '';
  const abs = (u: string) => { try { return new URL(u, baseUrl).toString(); } catch { return ''; } };
  const jsonld: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => { const t = $(el).text().trim(); if (t && jsonld.join('').length < 3000) jsonld.push(t.slice(0, 1500)); });
  const headings: string[] = [];
  $('h1,h2,h3').each((_, el) => { const t = $(el).text().replace(/\s+/g, ' ').trim(); if (t && t.length < 140 && headings.length < 25) headings.push(t); });
  const price = meta('product:price:amount') ? `${meta('product:price:amount')} ${meta('product:price:currency')}`.trim() : meta('og:price:amount') || null;
  $('script,style,noscript,svg,nav,footer,header,form,iframe,[aria-hidden="true"]').remove();
  const root = $('main,article,[role="main"]').first();
  const text = (root.length ? root : $('body')).text().replace(/\s+/g, ' ').trim().slice(0, 12000);
  const img = meta('og:image') || meta('twitter:image') || $('link[rel="image_src"]').attr('href') || '';
  return {
    title: meta('og:title') || $('title').first().text().replace(/\s+/g, ' ').trim(), description: meta('og:description') || meta('description') || meta('twitter:description'),
    siteName: meta('og:site_name'), lang: ($('html').attr('lang') || meta('og:locale') || '').slice(0, 5), ogImage: img ? abs(img) : null,
    text, headings, price, jsonld: jsonld.join('\n'),
  };
}

export async function scrape(url: string): Promise<Scraped> {
  await assertPublicUrl(url);
  const b = await getBrowser();
  const ctx = await b.newContext({ userAgent: UA, viewport: { width: 412, height: 915 }, deviceScaleFactor: 1.5, isMobile: true, locale: 'pt-BR', ignoreHTTPSErrors: true });
  try {
    // SSRF guard on every sub-request/redirect
    await ctx.route('**/*', async (route) => {
      try { await assertPublicUrl(route.request().url()); } catch { return route.abort('blockedbyclient'); }
      const t = route.request().resourceType();
      if (t === 'media' || t === 'websocket' || t === 'eventsource') return route.abort();
      return route.continue();
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(25000);
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => window.scrollTo(0, 400)).catch(() => {});
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    const html = await page.content();
    const finalUrl = page.url();
    const parsed = parseHtml(html, finalUrl);
    const status = resp?.status() ?? 0;
    const blocked = status === 403 || status === 429 || /just a moment|attention required|access denied|captcha/i.test(parsed.title) ;
    let shot: Buffer | null = null;
    try { shot = await page.screenshot({ type: 'jpeg', quality: 72, clip: { x: 0, y: 0, width: 412, height: 915 } }); } catch { /* ignore */ }
    return { ...parsed, finalUrl, shot, blocked, html: html.slice(0, 2_500_000) };
  } finally { await ctx.close().catch(() => {}); }
}

export async function downloadImage(url: string, dest: string): Promise<boolean> {
  try {
    await assertPublicUrl(url);
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000), redirect: 'follow' });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(jpeg|png|webp|gif|avif)/.test(ct)) return false;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 2000 || buf.length > 8_000_000) return false;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    return true;
  } catch { return false; }
}
export const extFromMagic = (b: Buffer) => b[0] === 0x89 ? 'png' : b[0] === 0xff ? 'jpg' : b.subarray(0, 4).toString() === 'RIFF' ? 'webp' : b.subarray(0, 3).toString() === 'GIF' ? 'gif' : 'img';
