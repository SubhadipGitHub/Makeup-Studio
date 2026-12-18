// Signature check and event parsing for Razorpay webhooks. Uses only Web Crypto, so the unit test
// (tests/unit/razorpay.test.ts) runs it under Node.

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
}

export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

/** Razorpay signs the raw body with the webhook secret (HMAC-SHA256, hex). Compared in constant time. */
export async function verifySignature(body: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = await hmacSha256Hex(secret, body);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.toLowerCase().charCodeAt(i);
  return diff === 0;
}

export interface ParsedEvent {
  type: string;
  link_id: string | null;
  payment_ref: string | null;
  amount_paise: number | null;
  method: string | null;
  paid_at: string | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === 'string' && v.length <= 100 ? v : null);
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/** The fields handle_razorpay_event() needs; nothing about the client is kept. */
export function parseEvent(raw: unknown): ParsedEvent {
  const e = obj(raw);
  const payload = obj(e.payload);
  const link = obj(obj(payload.payment_link).entity);
  const pay = obj(obj(payload.payment).entity);
  const created = int(pay.created_at);
  return {
    type: str(e.event) ?? 'unknown',
    link_id: str(link.id),
    payment_ref: str(pay.id),
    amount_paise: int(pay.amount) ?? int(link.amount_paid),
    method: str(pay.method),
    paid_at: created ? new Date(created * 1000).toISOString() : null,
  };
}
