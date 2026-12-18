// Unit test for the calendar feed's iCalendar output, parsed with ical.js as a calendar app would.
// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';
import { buildIcs, fold, type Feed } from '../../supabase/functions/calendar-feed/ics.ts';

const feed: Feed = {
  scope: 'mine',
  studio: "Madhushree's Makeup Artistry",
  site_url: 'https://studio.example/',
  bookings: [
    { id: 'b1', reference: 'MMA-2612-AAAAA', date: '2026-12-31', days: 2, day_no: 1, status: 'confirmed', updated_at: '2026-12-01T10:00:00Z',
      looks: ['Bride', 'Reception look'], area: 'Howrah; near station, west', artists: ['Rina'] },
    { id: 'b1', reference: 'MMA-2612-AAAAA', date: '2027-01-01', days: 2, day_no: 2, status: 'confirmed', updated_at: '2026-12-01T10:00:00Z',
      looks: ['Bride', 'Reception look'], area: 'Howrah; near station, west', artists: ['Rina'] },
    { id: 'b2', reference: 'MMA-2612-BBBBB', date: '2027-02-14', days: 1, day_no: 1, status: 'approved', updated_at: null,
      looks: [], area: null, artists: [] },
  ],
  tasks: [{ id: 't1', title: 'Confirm trial time, and kit', date: '2026-12-28', updated_at: null, reference: 'MMA-2612-AAAAA', booking_id: 'b1' }],
};

const parse = (s: string) => new ICAL.Component(ICAL.parse(s));

test('a calendar app can read the feed', () => {
  const ics = buildIcs(feed, new Date('2026-12-18T00:00:00Z'));
  assert.ok(ics.endsWith('\r\n'));
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), 'lines are folded at 75 octets');

  const cal = parse(ics);
  assert.equal(cal.getFirstPropertyValue('x-wr-calname'), "Madhushree's Makeup Artistry · My bookings");
  const events = cal.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
  assert.equal(events.length, 4);

  const [d1, d2, tentative, task] = [events[0], events[1], events[2], events[3]];
  assert.equal(d1.summary, 'MMA-2612-AAAAA · Bride, Reception look (day 1 of 2)');
  assert.equal(d2.summary, 'MMA-2612-AAAAA · Bride, Reception look (day 2 of 2)');
  assert.notEqual(d1.uid, d2.uid, 'each day has its own stable id');
  assert.ok(d1.startDate.isDate, 'all-day event');
  assert.equal(d1.startDate.toString(), '2026-12-31');
  assert.equal(d1.endDate.toString(), '2027-01-01', 'ends the next day, across the year end');
  assert.equal(d1.location, 'Howrah; near station, west', 'separators survive escaping');
  assert.equal(d1.description, 'Status: Confirmed\nArtists: Rina\nOpen in admin: https://studio.example/admin/bookings/b1');
  assert.equal(d1.component.getFirstPropertyValue('status'), 'CONFIRMED');

  assert.equal(tentative.summary, 'MMA-2612-BBBBB');
  assert.equal(tentative.component.getFirstPropertyValue('status'), 'TENTATIVE');
  assert.equal(tentative.location, null);
  assert.match(tentative.description, /Artists: not assigned yet/);

  assert.equal(task.summary, 'To do: Confirm trial time, and kit (MMA-2612-AAAAA)');
  assert.equal(task.uid, 'task-t1@calendar-feed');
});

test('an empty feed is still a valid calendar', () => {
  const cal = parse(buildIcs({ ...feed, scope: 'studio', site_url: null, bookings: [], tasks: [] }));
  assert.equal(cal.getAllSubcomponents('vevent').length, 0);
  assert.equal(cal.getFirstPropertyValue('x-wr-calname'), "Madhushree's Makeup Artistry · Bookings");
});

test('folding never splits a character', () => {
  const line = 'SUMMARY:' + 'বিয়ের সাজ '.repeat(20);
  const folded = fold(line);
  assert.equal(folded.replace(/\r\n /g, ''), line);
  for (const part of folded.split('\r\n')) assert.ok(new TextEncoder().encode(part).length <= 75);
});
