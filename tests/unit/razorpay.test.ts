// Unit test for the Razorpay webhook's signature check and event parsing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { parseEvent, verifySignature } from '../../supabase/functions/razorpay-webhook/event.ts';

const paid = {
  entity: 'event', account_id: 'acc_test', event: 'payment_link.paid', contains: ['payment_link', 'order', 'payment'], created_at: 1797580000,
  payload: {
    payment_link: { entity: { id: 'plink_Test123', amount: 800000, amount_paid: 800000, status: 'paid', reference_id: 'abc-1', notes: { payment_id: 'x' } } },
    order: { entity: { id: 'order_Test', amount: 800000 } },
    payment: { entity: { id: 'pay_Test456', amount: 800000, currency: 'INR', status: 'captured', method: 'upi', created_at: 1797580000,
      email: 'client@example.test', contact: '+919800000000', vpa: 'client@upi' } },
  },
};

test('accepts only the body Razorpay signed with the secret', async () => {
  const body = JSON.stringify(paid);
  const sig = createHmac('sha256', 'whsec_test').update(body).digest('hex');
  assert.equal(await verifySignature(body, sig, 'whsec_test'), true);
  assert.equal(await verifySignature(body, sig.toUpperCase(), 'whsec_test'), true, 'hex case does not matter');
  assert.equal(await verifySignature(body, sig, 'another_secret'), false, 'wrong secret');
  assert.equal(await verifySignature(body.replace('800000', '100'), sig, 'whsec_test'), false, 'changed body');
  assert.equal(await verifySignature(body, null, 'whsec_test'), false, 'no signature');
  assert.equal(await verifySignature(body, 'abc', 'whsec_test'), false, 'malformed signature');
});

test('keeps only the fields the database needs', () => {
  const e = parseEvent(paid);
  assert.deepEqual(e, {
    type: 'payment_link.paid', link_id: 'plink_Test123', payment_ref: 'pay_Test456', amount_paise: 800000, method: 'upi',
    paid_at: new Date(1797580000 * 1000).toISOString(),
  });
  assert.ok(!JSON.stringify(e).includes('client'), 'no client email, phone or UPI id');
});

test('expired links and odd payloads parse safely', () => {
  const expired = parseEvent({ event: 'payment_link.expired', payload: { payment_link: { entity: { id: 'plink_Old', status: 'expired' } } } });
  assert.deepEqual(expired, { type: 'payment_link.expired', link_id: 'plink_Old', payment_ref: null, amount_paise: null, method: null, paid_at: null });
  assert.equal(parseEvent(null).type, 'unknown');
  assert.equal(parseEvent({ event: 'payment_link.paid', payload: { payment: { entity: { amount: -5, id: 7 } } } }).amount_paise, null);
});
