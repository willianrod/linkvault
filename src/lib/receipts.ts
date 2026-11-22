import { getDb, now } from './db.ts';

/** Structured data extracted from a nota fiscal (NF-e/NFC-e) or purchase receipt. */
export type ReceiptItem = { name: string; qty: number | null; unit: number | null; total: number | null };
export type Receipt = {
  vendor: string; cnpj: string; issued_at: string;
  total: number | null; tax: number | null; discount: number | null; items: ReceiptItem[];
};

/** "R$ 1.234,56" / "1.234,56" / "1234.56" / 1234.56 → 1234.56 */
export function parseMoney(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v * 100) / 100;
  const s = String(v ?? '').trim();
  if (!s) return null;
  const t = s.replace(/[^\d,.-]/g, '');
  if (!/\d/.test(t)) return null;
  const normalized = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function saveReceipt(linkId: number, r: Receipt) {
  getDb().prepare(`INSERT INTO receipts(link_id,vendor,cnpj,issued_at,total,tax,discount,items,created_at)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(link_id) DO UPDATE SET
    vendor=excluded.vendor, cnpj=excluded.cnpj, issued_at=excluded.issued_at,
    total=excluded.total, tax=excluded.tax, discount=excluded.discount, items=excluded.items`)
    .run(linkId, r.vendor, r.cnpj, r.issued_at, r.total, r.tax, r.discount, JSON.stringify(r.items.slice(0, 100)), now());
}

export type ReceiptRow = Receipt & { created_at: number };

export function receiptOf(userId: number, linkId: number): (ReceiptRow & { items: ReceiptItem[] }) | null {
  const r = getDb().prepare(`SELECT r.* FROM receipts r JOIN links l ON l.id=r.link_id WHERE r.link_id=? AND l.user_id=?`)
    .get(linkId, userId) as (Omit<ReceiptRow, 'items'> & { items: string }) | undefined;
  if (!r) return null;
  let items: ReceiptItem[] = [];
  try { items = (JSON.parse(r.items) as ReceiptItem[]).filter((i) => i && i.name); } catch { /* ignore */ }
  return { ...r, items };
}
