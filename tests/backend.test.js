// Scenario tests for apps-script/Code.gs, run with:  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBackend } = require('./gas-emulator');

const PIN = '4821';
function fresh(now = '2026-12-10T10:00:00-05:00') {
  const b = createBackend({ now });
  b.setup();
  b.setPin(PIN);
  return b;
}
const host = (b, action, extra = {}) => b.call({ action, pin: PIN, ...extra });
function addGuests(b, list) {
  const r = host(b, 'addGuests', { guests: list });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
function guestByName(b, name) {
  return host(b, 'dashboard').guests.find((g) => g.name === name);
}
function slot(b, id) {
  return host(b, 'dashboard').slots.find((s) => s.id === id);
}
function seed(b) {
  addGuests(b, [
    { name: 'Hussain bhai & Yakuta ben', phone: '416 555 0101', type: 'couple', invited: 9 },
    { name: 'Taher bhai family', phone: '(647) 555-0102', type: 'family', invited: 5 },
    { name: 'Ali family', phone: '1-905-555-0103', type: 'family', invited: 4 },
    { name: 'Zahra & Abbas', phone: '+44 7700 900123', type: 'couple' }
  ]);
  return {
    couple: guestByName(b, 'Hussain bhai & Yakuta ben'),
    family: guestByName(b, 'Taher bhai family'),
    family4: guestByName(b, 'Ali family'),
    uk: guestByName(b, 'Zahra & Abbas')
  };
}

test('sheet setup: tabs, defaults, 7 one-hour slots of 10', () => {
  const b = fresh();
  for (const t of ['Settings', 'Slots', 'Guests', 'Log']) assert.ok(b.sheets[t], t);
  assert.equal(b.sheets.Sheet1, undefined, 'empty default tab removed');
  const d = host(b, 'dashboard');
  assert.equal(d.settings.defaultCapacity, '10');
  assert.equal(d.event.dateLabel, 'Saturday, January 2, 2027');
  assert.equal(d.event.timeLabel, '12:00 PM – 7:00 PM');
  assert.deepEqual(d.slots.map((s) => s.label), [
    '12:00 – 1:00 PM', '1:00 – 2:00 PM', '2:00 – 3:00 PM', '3:00 – 4:00 PM', '4:00 – 5:00 PM', '5:00 – 6:00 PM', '6:00 – 7:00 PM']);
  assert.ok(d.slots.every((s) => s.capacity === 10 && s.booked === 0));
  b.setup(); // running setup twice must not duplicate anything
  assert.equal(host(b, 'dashboard').slots.length, 7);
});

test('host PIN: unset, wrong, lockout after 10 wrong tries, reset by new PIN', () => {
  const b = createBackend({ now: '2026-12-10T10:00:00-05:00' });
  b.setup();
  assert.equal(b.call({ action: 'hostLogin', pin: '1234' }).error, 'pin_not_set');
  b.setPin(PIN);
  assert.equal(b.call({ action: 'hostLogin', pin: '0000' }).error, 'bad_pin');
  assert.equal(b.call({ action: 'dashboard', pin: '' }).error, 'bad_pin');
  assert.equal(b.call({ action: 'hostLogin', pin: PIN }).ok, true);
  for (let i = 0; i < 9; i++) b.call({ action: 'hostLogin', pin: '9999' });
  assert.equal(b.call({ action: 'hostLogin', pin: PIN }).error, 'too_many_attempts');
  b.setPin(PIN);
  assert.equal(b.call({ action: 'hostLogin', pin: PIN }).ok, true);
  assert.throws(() => b.setPin('12'), /4–8 digits/);
});

test('adding guests: couple fixed at 2, phone clean-up, duplicates and blanks skipped', () => {
  const b = fresh();
  const g = seed(b);
  assert.equal(g.couple.invited, '2', 'couple forced to 2 even if 9 was sent');
  assert.equal(g.couple.phone, '+1 4165550101');
  assert.equal(g.family.phone, '+1 6475550102');
  assert.equal(g.family4.phone, '+1 9055550103');
  assert.equal(g.uk.phone, '+44 7700900123');
  assert.equal(g.family.status, 'not_invited');
  assert.ok(g.family.token.length >= 12);
  const r = host(b, 'addGuests', { guests: [{ name: 'Dup', phone: '+1 416-555-0101', type: 'couple' }, { name: '  ', phone: '1', type: 'couple' }, { name: 'Big', type: 'family', invited: 0 }] });
  assert.equal(r.added.length, 0);
  assert.equal(r.skipped.length, 3);
  assert.match(r.skipped[0].reason, /Hussain/);
});

test('guest link: unknown token is rejected; valid one shows event, name and availability', () => {
  const b = fresh();
  const g = seed(b);
  assert.equal(b.call({ action: 'getInvite', token: 'nope' }).error, 'not_found');
  assert.equal(b.call({ action: 'getInvite', token: '' }).error, 'not_found');
  const v = b.call({ action: 'getInvite', token: g.family.token });
  assert.equal(v.ok, true);
  assert.equal(v.guest.name, 'Taher bhai family');
  assert.equal(v.guest.type, 'family');
  assert.equal(v.guest.invited, 5);
  assert.equal(v.event.name, 'Imam Jaffer Us Sadiq (AS) Niyaz');
  assert.equal(v.event.hostNames, 'Murtaza & Shahr Bano Lokhandwala');
  assert.equal(v.slots.length, 7);
  assert.equal(v.slots[0].left, 10);
  assert.equal(v.locked, false);
  assert.equal(v.guest.token, undefined, 'token never echoed');
  assert.equal(v.guest.phone, undefined, 'phone not exposed to guest');
});

test('family: all of us attend, then some of us (3 of 5); invalid counts rejected', () => {
  const b = fresh();
  const g = seed(b);
  let r = b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' });
  assert.equal(r.ok, true);
  assert.equal(r.guest.coming, 5);
  assert.equal(slot(b, 'S1200').booked, 5);
  r = b.call({ action: 'respond', token: g.family.token, answer: 'some', coming: 3, slotId: 'S1200' });
  assert.equal(r.guest.coming, 3);
  assert.equal(slot(b, 'S1200').booked, 3, 'two seats freed');
  for (const bad of [0, 5, 6, -1, 'x']) {
    assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'some', coming: bad, slotId: 'S1200' }).error, 'bad_count', String(bad));
  }
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'maybe', slotId: 'S1200' }).error, 'bad_answer');
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S0900' }).error, 'bad_slot');
});

test('couple: both attend = 2, only one of us = 1', () => {
  const b = fresh();
  const g = seed(b);
  let r = b.call({ action: 'respond', token: g.couple.token, answer: 'all', slotId: 'S1300' });
  assert.equal(r.guest.coming, 2);
  r = b.call({ action: 'respond', token: g.couple.token, answer: 'some', coming: 2, slotId: 'S1300' });
  assert.equal(r.guest.coming, 1, 'couple "only one of us" is always 1');
});

test('no waitlist: a guest cannot book a slot without room', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: {}, slots: [{ id: 'S1400', capacity: '6' }] });
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1400' }).ok, true); // 5/6
  const full = b.call({ action: 'respond', token: g.couple.token, answer: 'all', slotId: 'S1400' });
  assert.equal(full.ok, false);
  assert.equal(full.error, 'full');
  assert.equal(full.view.slots.find((s) => s.id === 'S1400').left, 1, 'fresh availability returned');
  assert.equal(b.call({ action: 'respond', token: g.couple.token, answer: 'some', slotId: 'S1400' }).ok, true, 'one seat still fits');
  assert.equal(slot(b, 'S1400').booked, 6);
  const v = b.call({ action: 'getInvite', token: g.family4.token });
  assert.equal(v.slots.find((s) => s.id === 'S1400').left, 0);
});

test('last seats: two guests racing for them – second one is told the slot is full', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: {}, slots: [{ id: 'S1700', capacity: '5' }] });
  // both loaded the page while 5 seats were free
  assert.equal(b.call({ action: 'getInvite', token: g.family.token }).slots.find((s) => s.id === 'S1700').left, 5);
  assert.equal(b.call({ action: 'getInvite', token: g.family4.token }).slots.find((s) => s.id === 'S1700').left, 5);
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1700' }).ok, true);
  assert.equal(b.call({ action: 'respond', token: g.family4.token, answer: 'all', slotId: 'S1700' }).error, 'full');
  assert.equal(slot(b, 'S1700').booked, 5);
});

test('busy lock: a request that cannot get the lock fails safely', () => {
  const b = fresh();
  const g = seed(b);
  b.holdLock();
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' }).error, 'busy');
  b.releaseLock();
  assert.equal(slot(b, 'S1200').booked, 0);
});

test('changing slot frees seats in the old slot', () => {
  const b = fresh();
  const g = seed(b);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' });
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  assert.equal(slot(b, 'S1200').booked, 0);
  assert.equal(slot(b, 'S1500').booked, 5);
});

test('regret: frees seats, emails hosts once, guest can re-book later', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: { alertEmails: 'murtaza@example.com, shahrbano@example.com' } });
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  assert.equal(b.mails.length, 0, 'no email for a normal booking');
  let r = b.call({ action: 'respond', token: g.family.token, answer: 'none' });
  assert.equal(r.guest.status, 'declined');
  assert.equal(slot(b, 'S1500').booked, 0);
  assert.equal(b.mails.length, 1);
  assert.equal(b.mails[0].to, 'murtaza@example.com,shahrbano@example.com');
  assert.match(b.mails[0].subject, /Regret: Taher bhai family/);
  assert.match(b.mails[0].body, /frees 5 seat\(s\) in the 3:00 – 4:00 PM slot/);
  b.call({ action: 'respond', token: g.family.token, answer: 'none' });
  assert.equal(b.mails.length, 1, 'no second email for the same regret');
  r = b.call({ action: 'respond', token: g.family.token, answer: 'some', coming: 2, slotId: 'S1600' });
  assert.equal(r.guest.status, 'attending');
  assert.equal(slot(b, 'S1600').booked, 2);
  assert.equal(b.mails.length, 1, 'no email for re-booking');
});

test('regret straight from the invite (never booked) still alerts hosts', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: { alertEmails: 'host@example.com' } });
  b.call({ action: 'respond', token: g.couple.token, answer: 'none' });
  assert.equal(b.mails.length, 1);
  assert.doesNotMatch(b.mails[0].body, /frees/);
});

test('comments: emailed when new, not when repeated; host can mark done; cleared when emptied', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: { alertEmails: 'host@example.com' } });
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500', comment: 'Could we come at 2 PM instead?' });
  assert.equal(b.mails.length, 1);
  assert.match(b.mails[0].subject, /Comment from Taher bhai family/);
  assert.match(b.mails[0].body, /Could we come at 2 PM instead\?/);
  assert.equal(guestByName(b, 'Taher bhai family').commentStatus, 'open');
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500', comment: 'Could we come at 2 PM instead?' });
  assert.equal(b.mails.length, 1, 'same comment not re-sent');
  host(b, 'resolveComment', { id: g.family.id });
  assert.equal(guestByName(b, 'Taher bhai family').commentStatus, 'done');
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500', comment: 'Bringing an elderly parent' });
  assert.equal(b.mails.length, 2);
  assert.equal(guestByName(b, 'Taher bhai family').commentStatus, 'open', 'new comment reopens request');
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500', comment: '' });
  assert.equal(guestByName(b, 'Taher bhai family').comment, '');
  b.call({ action: 'respond', token: g.family.token, answer: 'some', coming: 4, slotId: 'S1600' });
  assert.equal(b.mails.length, 2, 'slot and headcount changes do not email');
});

test('alerts are skipped quietly when no email is set', () => {
  const b = fresh();
  const g = seed(b);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500', comment: 'hello' });
  b.call({ action: 'respond', token: g.family.token, answer: 'none' });
  assert.equal(b.mails.length, 0);
});

test('lock date: guests can change through the lock date, not after', () => {
  const b = fresh('2027-01-01T23:30:00-05:00');
  const g = seed(b);
  assert.equal(b.call({ action: 'getInvite', token: g.family.token }).locked, false);
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' }).ok, true);
  b.setNow('2027-01-02T00:05:00-05:00');
  const v = b.call({ action: 'getInvite', token: g.family.token });
  assert.equal(v.locked, true);
  assert.equal(v.guest.slotId, 'S1200', 'booking still visible');
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'none' }).error, 'locked');
  // host can still change things after the lock
  assert.equal(host(b, 'setRsvp', { id: g.family.id, answer: 'declined' }).ok, true);
  // no lock date = never locked
  host(b, 'saveSettings', { settings: { lockDate: '' } });
  assert.equal(b.call({ action: 'getInvite', token: g.family.token }).locked, false);
});

test('registration closed by host', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: { registrationOpen: 'no' } });
  assert.equal(b.call({ action: 'getInvite', token: g.family.token }).open, false);
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' }).error, 'closed');
});

test('host books for a guest and moves guests – going over capacity is allowed', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: {}, slots: [{ id: 'S1200', capacity: '6' }] });
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' }); // 5/6
  let r = host(b, 'setRsvp', { id: g.family4.id, answer: 'attending', coming: 4, slotId: 'S1200' });
  assert.equal(r.ok, true);
  assert.equal(slot(b, 'S1200').booked, 9, '9/6 allowed for host');
  assert.equal(guestByName(b, 'Ali family').movedByHost, '', 'first booking is not a move');
  assert.match(r.updates[0].details, /slot now 9\/6/);
  r = host(b, 'setRsvp', { id: g.family4.id, answer: 'attending', coming: 4, slotId: 'S1300' });
  assert.equal(guestByName(b, 'Ali family').movedByHost, 'yes');
  assert.equal(r.updates[0].action, 'moved');
  assert.equal(host(b, 'setRsvp', { id: g.family4.id, answer: 'attending', coming: 5, slotId: 'S1300' }).error, 'bad_count');
  assert.equal(host(b, 'setRsvp', { id: g.family4.id, answer: 'attending', coming: 2, slotId: 'nope' }).error, 'bad_slot');
});

test('guest moved by host into an over-full slot can keep (or reduce) seats but not add', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: {}, slots: [{ id: 'S1200', capacity: '5' }] });
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' }); // 5/5
  host(b, 'setRsvp', { id: g.couple.id, answer: 'attending', coming: 2, slotId: 'S1200' }); // 7/5
  assert.equal(b.call({ action: 'respond', token: g.couple.token, answer: 'all', slotId: 'S1200', comment: 'thanks!' }).ok, true);
  assert.equal(b.call({ action: 'respond', token: g.couple.token, answer: 'some', slotId: 'S1200' }).ok, true); // 6/5
  assert.equal(b.call({ action: 'respond', token: g.couple.token, answer: 'all', slotId: 'S1200' }).error, 'full');
});

test('host marks a booked guest as "can\'t attend" – seats freed, no email', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'saveSettings', { settings: { alertEmails: 'host@example.com' } });
  b.call({ action: 'respond', token: g.family.token, answer: 'some', coming: 4, slotId: 'S1500' });
  const r = host(b, 'setRsvp', { id: g.family.id, answer: 'declined' });
  assert.equal(r.ok, true);
  const f = guestByName(b, 'Taher bhai family');
  assert.equal(f.status, 'declined');
  assert.equal(f.slotId, '');
  assert.equal(slot(b, 'S1500').booked, 0);
  assert.equal(b.mails.length, 0, 'host-made changes do not email the host');
  assert.match(r.updates[0].details, /was 4 in 3:00 – 4:00 PM/);
  // guest re-opens their link and books again
  assert.equal(b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1600' }).ok, true);
});

test('host reset clears an RSVP back to invited / not invited', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'markInvited', { id: g.family.id });
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  host(b, 'setRsvp', { id: g.family.id, answer: 'reset' });
  assert.equal(guestByName(b, 'Taher bhai family').status, 'invited');
  host(b, 'setRsvp', { id: g.couple.id, answer: 'reset' });
  assert.equal(guestByName(b, 'Hussain bhai & Yakuta ben').status, 'not_invited');
});

test('invite sent: not invited → invited, and stays attending if they already replied', () => {
  const b = fresh();
  const g = seed(b);
  host(b, 'markInvited', { id: g.family.id });
  const f = guestByName(b, 'Taher bhai family');
  assert.equal(f.status, 'invited');
  assert.ok(f.invitedAt);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  host(b, 'markInvited', { id: g.family.id }); // resend
  assert.equal(guestByName(b, 'Taher bhai family').status, 'attending');
});

test('edit guest: size change trims headcount, couple forces 2, duplicate number blocked; delete works', () => {
  const b = fresh();
  const g = seed(b);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  let r = host(b, 'updateGuest', { id: g.family.id, name: 'Taher bhai family', phone: '6475550102', type: 'family', invited: 3 });
  assert.equal(r.ok, true);
  assert.equal(guestByName(b, 'Taher bhai family').coming, '3');
  assert.equal(slot(b, 'S1500').booked, 3);
  r = host(b, 'updateGuest', { id: g.family4.id, name: 'Ali bhai & Fatema ben', phone: '9055550103', type: 'couple', invited: 7 });
  assert.equal(guestByName(b, 'Ali bhai & Fatema ben').invited, '2');
  r = host(b, 'updateGuest', { id: g.uk.id, name: 'Zahra & Abbas', phone: '416-555-0101', type: 'couple' });
  assert.equal(r.error, 'duplicate');
  r = host(b, 'deleteGuest', { id: g.uk.id });
  assert.equal(r.guests.length, 3);
  assert.equal(b.call({ action: 'getInvite', token: g.uk.token }).error, 'not_found');
});

test('settings: default capacity, per-slot overrides, times, and protection of booked slots', () => {
  const b = fresh();
  const g = seed(b);
  let r = host(b, 'saveSettings', { settings: { defaultCapacity: '12' }, slots: [{ id: 'S1400', capacity: '15' }, { id: 'S1800', capacity: '8' }] });
  assert.equal(r.ok, true);
  const caps = Object.fromEntries(r.slots.map((s) => [s.id, s.capacity]));
  assert.equal(caps.S1200, 12);
  assert.equal(caps.S1400, 15);
  assert.equal(caps.S1800, 8);
  r = host(b, 'saveSettings', { settings: { defaultCapacity: '10' }, slots: [{ id: 'S1400', capacity: '' }] });
  assert.equal(r.slots.find((s) => s.id === 'S1400').capacity, 10, 'blank override returns to default');
  assert.equal(r.slots.find((s) => s.id === 'S1800').capacity, 8, 'other override kept');
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1800' });
  r = host(b, 'saveSettings', { settings: { endTime: '18:00' } });
  assert.equal(r.error, 'slots_in_use');
  assert.match(r.message, /Taher bhai family/);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1200' });
  r = host(b, 'saveSettings', { settings: { endTime: '18:00' } });
  assert.equal(r.slots.length, 6);
  assert.equal(host(b, 'saveSettings', { settings: { endTime: '11:00' } }).error, 'bad_times');
  assert.equal(host(b, 'saveSettings', { settings: { eventDate: 'Jan 2' } }).error, 'bad_date');
  assert.equal(host(b, 'saveSettings', { settings: { defaultCapacity: '0' } }).error, 'bad_capacity');
  assert.equal(host(b, 'saveSettings', { settings: { startTime: '11:30', endTime: '13:30' } }).error, 'slots_in_use');
  host(b, 'setRsvp', { id: g.family.id, answer: 'declined' });
  r = host(b, 'saveSettings', { settings: { startTime: '11:30', endTime: '13:30' } });
  assert.deepEqual(r.slots.map((s) => s.label), ['11:30 AM – 12:30 PM', '12:30 – 1:30 PM']);
});

test('reminders: host can tick a guest as reminded', () => {
  const b = fresh();
  const g = seed(b);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  host(b, 'markReminder', { id: g.family.id });
  assert.ok(guestByName(b, 'Taher bhai family').reminderSentAt);
});

test('updates log lists recent changes newest first', () => {
  const b = fresh();
  const g = seed(b);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  b.call({ action: 'respond', token: g.couple.token, answer: 'none' });
  const u = host(b, 'dashboard').updates;
  assert.equal(u[0].action, 'declined');
  assert.equal(u[0].guestName, 'Hussain bhai & Yakuta ben');
  assert.equal(u[1].action, 'booked');
});

test('bad requests are handled', () => {
  const b = fresh();
  assert.equal(b.callRaw('{not json').error, 'bad_request');
  assert.equal(b.call({ action: 'dropTables' }).error, 'unknown_action');
  assert.equal(JSON.parse(b.context.doGet({ parameter: {} }).getContent()).ok, true);
});

test('sheet stores plain text rows that match the column headers', () => {
  const b = fresh();
  const g = seed(b);
  b.call({ action: 'respond', token: g.family.token, answer: 'all', slotId: 'S1500' });
  const rows = b.table('Guests');
  assert.deepEqual(rows[0].slice(0, 4), ['id', 'name', 'phone', 'type']);
  assert.ok(rows.slice(1).every((r) => r.every((v) => typeof v === 'string')));
});

test('GET requests can only look up an invitation, never host data', () => {
  const b = fresh();
  const g = seed(b);
  const get = (p) => JSON.parse(b.context.doGet({ parameter: p }).getContent());
  assert.equal(get({ action: 'getInvite', token: g.family.token }).guest.name, 'Taher bhai family');
  assert.equal(get({ action: 'dashboard', pin: PIN }).guests, undefined);
});


test('phone numbers are always stored as "+<country> <number>"', () => {
  const b = fresh();
  const n = (raw) => b.context.normalizePhone_(raw);
  const cases = {
    '647-712-0752': '+1 6477120752', '(647) 712 0752': '+1 6477120752', '+1 (647) 712-0752': '+1 6477120752',
    '1 647 712 0752': '+1 6477120752', '16477120752': '+1 6477120752', '+16477120752': '+1 6477120752',
    'tel:+1-647-712-0752': '+1 6477120752', '+1 647‑712‑0752': '+1 6477120752', '＋1 647 712 0752': '+1 6477120752',
    '+44 7700 900123': '+44 7700900123', '0044 7700 900123': '+44 7700900123', '+91 98200 12345': '+91 9820012345',
    '+971 50 123 4567': '+971 501234567', '+92 300 1234567': '+92 3001234567', '+254 712 345678': '+254 712345678',
    '': '', 'abc': '', '5550101': '5550101'
  };
  for (const [raw, want] of Object.entries(cases)) assert.equal(n(raw), want, JSON.stringify(raw));
});

test('duplicates are caught whatever the number format; old-format rows are tidied', () => {
  const b = fresh();
  seed(b);
  let r = host(b, 'addGuests', { guests: [{ name: 'New person', phone: '+1 (416) 555-0101', type: 'couple' }] });
  assert.equal(r.added.length, 0);
  // simulate a row saved by the first version ("+14165550101")
  const rows = b.sheets.Guests.data;
  rows[1][2] = '+14165550101';
  r = host(b, 'addGuests', { guests: [{ name: 'Another', phone: '416 555 0101', type: 'couple' }] });
  assert.equal(r.added.length, 0, 'old format still matched');
  assert.equal(b.context.tidyPhones_(), 1);
  assert.equal(rows[1][2], '+1 4165550101');
});

test('same guest name twice is not added again (unless the numbers differ)', () => {
  const b = fresh();
  seed(b);
  let r = host(b, 'addGuests', { guests: [{ name: 'Taher Bhai Family ', type: 'family', invited: 5 }] });
  assert.equal(r.added.length, 0);
  assert.match(r.skipped[0].reason, /already on the list/);
  r = host(b, 'addGuests', { guests: [{ name: 'No Phone', type: 'couple' }, { name: 'no phone', type: 'couple' }] });
  assert.equal(r.added.length, 1, 'duplicate inside one batch caught too');
  r = host(b, 'addGuests', { guests: [{ name: 'Ali family', phone: '416 555 0999', type: 'family', invited: 3 }] });
  assert.equal(r.added.length, 1, 'same name with a different number is a different guest');
});

test('a save sent twice with the same requestId is applied once', () => {
  const b = fresh();
  const req = { guests: [{ name: 'Double Tap', phone: '', type: 'couple' }], requestId: 'abc-123' };
  const first = host(b, 'addGuests', req);
  const second = host(b, 'addGuests', req);
  assert.equal(first.added.length, 1);
  assert.equal(second.repeated, true);
  assert.deepEqual(second.added, first.added, 'repeat returns the original result');
  assert.equal(host(b, 'dashboard').guests.length, 1);
  // a guest's confirm tapped twice
  const g = host(b, 'dashboard').guests[0];
  host(b, 'saveSettings', { settings: { alertEmails: 'h@example.com' } });
  b.call({ action: 'respond', token: g.token, answer: 'none', requestId: 'r1' });
  b.call({ action: 'respond', token: g.token, answer: 'none', requestId: 'r1' });
  assert.equal(b.mails.length, 1);
  // failed attempts are not remembered, so a corrected retry works
  const bad = b.call({ action: 'respond', token: g.token, answer: 'all', slotId: 'nope', requestId: 'r2' });
  assert.equal(bad.error, 'bad_slot');
  assert.equal(b.call({ action: 'respond', token: g.token, answer: 'all', slotId: 'S1200', requestId: 'r2' }).ok, true);
  // host move tapped twice
  host(b, 'setRsvp', { id: g.id, answer: 'attending', coming: 2, slotId: 'S1300', requestId: 'm1' });
  const again = host(b, 'setRsvp', { id: g.id, answer: 'attending', coming: 2, slotId: 'S1300', requestId: 'm1' });
  assert.equal(again.repeated, true);
  assert.equal(host(b, 'dashboard').updates.filter((u) => u.action === 'moved').length, 1);
});
