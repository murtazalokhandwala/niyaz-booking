/**
 * Imam Jaffer Us Sadiq (AS) Niyaz – slot booking backend.
 *
 * This script lives inside the Google Sheet (Extensions › Apps Script) and is
 * deployed as a Web App. The website on GitHub Pages talks only to this script;
 * the Sheet itself stays private.
 *
 * Tabs it manages: Settings, Slots, Guests, Log.
 */

var TABS = { settings: 'Settings', slots: 'Slots', guests: 'Guests', log: 'Log' };
var SLOT_COLS = ['id', 'start', 'end', 'capacity'];
var GUEST_COLS = ['id', 'name', 'phone', 'type', 'invited', 'token', 'status', 'coming', 'slotId',
  'comment', 'commentStatus', 'notes', 'invitedAt', 'respondedAt', 'updatedAt', 'movedByHost', 'reminderSentAt'];
var LOG_COLS = ['time', 'guestId', 'guestName', 'action', 'details', 'by'];

var DEFAULT_SETTINGS = {
  eventName: 'Imam Jaffer Us Sadiq (AS) Niyaz',
  venueName: 'Lokhandwala Residence',
  eventDate: '2027-01-02',
  startTime: '12:00',
  endTime: '19:00',
  slotMinutes: '60',
  defaultCapacity: '10',
  hostNames: 'Murtaza & Shahr Bano Lokhandwala',
  address: '23 Hawkes Drive, Richmond Hill',
  lockDate: '2027-01-01',
  alertEmails: '',
  registrationOpen: 'yes'
};
var SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);
var STATUSES = ['not_invited', 'invited', 'attending', 'declined'];

/* ------------------------------------------------------------------ */
/* Web entry points                                                    */
/* ------------------------------------------------------------------ */

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action === 'getInvite') return json_(handle_({ action: 'getInvite', token: p.token }));
  return json_({ ok: true, service: 'niyaz-booking' });
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' });
  }
  return json_(handle_(body));
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  try {
    var a = String(req.action || '');
    if (a === 'getInvite') return getInvite_(req);
    if (a === 'respond') return withLock_(function () { return once_(req, function () { return respond_(req); }); });
    if (a === 'hostLogin') return hostAuth_(req) || { ok: true };
    var HOST = {
      dashboard: hostDashboard_, saveSettings: hostSaveSettings_, addGuests: hostAddGuests_,
      updateGuest: hostUpdateGuest_, deleteGuest: hostDeleteGuest_, markInvited: hostMarkInvited_,
      setRsvp: hostSetRsvp_, resolveComment: hostResolveComment_, markReminder: hostMarkReminder_
    };
    if (HOST[a]) {
      var denied = hostAuth_(req);
      if (denied) return denied;
      if (a === 'dashboard') return HOST[a](req);
      return withLock_(function () { return once_(req, function () { return HOST[a](req); }); });
    }
    return { ok: false, error: 'unknown_action' };
  } catch (err) {
    return { ok: false, error: 'server_error', message: String(err && err.message || err) };
  }
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'busy' };
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/**
 * Makes a write safe to repeat. The website sends a requestId with every save;
 * if the same id arrives again (double tap, retry after a slow network) the
 * change is NOT applied twice – the current state is returned instead.
 */
function once_(req, fn) {
  var id = String(req.requestId || '').slice(0, 64);
  if (!id) return fn();
  var cache = CacheService.getScriptCache();
  var key = 'rid:' + id;
  var seen = cache.get(key);
  if (seen) {
    var prev = JSON.parse(seen);
    var now = req.action === 'respond' ? getInvite_(req) : hostDashboard_();
    now.repeated = true;
    if (prev.added) now.added = prev.added;
    if (prev.skipped) now.skipped = prev.skipped;
    if (!prev.ok) return prev;
    return now;
  }
  var res = fn();
  var keep = { ok: !!res.ok };
  if (!res.ok) { keep.error = res.error; keep.message = res.message; }
  if (res.added) keep.added = res.added;
  if (res.skipped) keep.skipped = res.skipped;
  if (res.ok) cache.put(key, JSON.stringify(keep), 21600);
  return res;
}

/* ------------------------------------------------------------------ */
/* Sheet helpers                                                       */
/* ------------------------------------------------------------------ */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab "' + name + '". Run Niyaz › Set up sheet.');
  return sh;
}

function readTable_(name, cols) {
  var values = sheet_(name).getDataRange().getValues();
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (row.join('') === '') continue;
    var o = { _row: r + 1 };
    for (var c = 0; c < cols.length; c++) o[cols[c]] = row[c] === undefined || row[c] === null ? '' : String(row[c]);
    rows.push(o);
  }
  return rows;
}

function rowValues_(obj, cols) {
  return cols.map(function (c) { return obj[c] === undefined || obj[c] === null ? '' : String(obj[c]); });
}

function writeRow_(name, cols, obj) {
  var sh = sheet_(name);
  if (obj._row) {
    sh.getRange(obj._row, 1, 1, cols.length).setValues([rowValues_(obj, cols)]);
  } else {
    sh.appendRow(rowValues_(obj, cols));
    obj._row = sh.getLastRow();
  }
}

function readSettings_() {
  var values = sheet_(TABS.settings).getDataRange().getValues();
  var s = {};
  SETTING_KEYS.forEach(function (k) { s[k] = DEFAULT_SETTINGS[k]; });
  for (var r = 1; r < values.length; r++) {
    var k = String(values[r][0] || '').trim();
    if (k && SETTING_KEYS.indexOf(k) >= 0) s[k] = String(values[r][1] === undefined ? '' : values[r][1]).trim();
  }
  return s;
}

function writeSettings_(s) {
  var sh = sheet_(TABS.settings);
  var rows = [['key', 'value']].concat(SETTING_KEYS.map(function (k) { return [k, String(s[k] === undefined ? '' : s[k])]; }));
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
}

function log_(guest, action, details, by) {
  var entry = {
    time: nowIso_(), guestId: guest ? guest.id : '', guestName: guest ? guest.name : '',
    action: action, details: details || '', by: by
  };
  writeRow_(TABS.log, LOG_COLS, entry);
}

/* ------------------------------------------------------------------ */
/* Time + formatting                                                   */
/* ------------------------------------------------------------------ */

function tz_() { return Session.getScriptTimeZone() || 'America/Toronto'; }
function nowIso_() { return Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm:ss"); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }

function toMinutes_(hhmm) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  if (!m) throw new Error('Time must look like 13:00, got "' + hhmm + '"');
  return Number(m[1]) * 60 + Number(m[2]);
}

function fromMinutes_(mins) {
  var h = Math.floor(mins / 60), m = mins % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

function time12_(hhmm, withSuffix) {
  var mins = toMinutes_(hhmm), h = Math.floor(mins / 60), m = mins % 60;
  var suffix = h >= 12 ? 'PM' : 'AM';
  var h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + ':' + (m < 10 ? '0' : '') + m + (withSuffix ? ' ' + suffix : '');
}

function slotLabel_(slot) {
  var sameHalf = (toMinutes_(slot.start) < 720) === (toMinutes_(slot.end) < 720);
  return time12_(slot.start, !sameHalf) + ' – ' + time12_(slot.end, true);
}

function dateLabel_(ymd) {
  var p = String(ymd).split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return days[d.getUTCDay()] + ', ' + months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
}

function generateSlots_(s) {
  var start = toMinutes_(s.startTime), end = toMinutes_(s.endTime), step = Number(s.slotMinutes);
  if (!(step >= 15)) throw new Error('Slot length must be at least 15 minutes');
  if (end <= start) throw new Error('End time must be after start time');
  var slots = [];
  for (var t = start; t + step <= end; t += step) {
    slots.push({ id: 'S' + fromMinutes_(t).replace(':', ''), start: fromMinutes_(t), end: fromMinutes_(t + step), capacity: '' });
  }
  return slots;
}

/* ------------------------------------------------------------------ */
/* Domain helpers                                                      */
/* ------------------------------------------------------------------ */

var CC2_ = ['20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '53',
  '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98'];

/** Every number is stored the same way: "+<country code> <number>", e.g. "+1 6477120752", "+44 7700900123". */
function normalizePhone_(raw) {
  var s = String(raw || '').replace(/^\s*tel:/i, '').trim();
  if (!s) return '';
  var intl = /^[+\uFF0B]/.test(s) || /^00/.test(s.replace(/[^\d+]/g, ''));
  var d = s.replace(/\D/g, '');
  if (!d) return '';
  if (/^00/.test(d) && intl) d = d.slice(2);
  if (!intl) {
    if (d.length === 10) d = '1' + d;
    else if (d.length === 11 && d.charAt(0) === '1') { /* already has 1 */ }
    else if (d.length < 10) return d; // too short to be a full number – keep as typed digits
  }
  var cc = d.charAt(0) === '1' || d.charAt(0) === '7' ? d.slice(0, 1) : CC2_.indexOf(d.slice(0, 2)) >= 0 ? d.slice(0, 2) : d.slice(0, 3);
  return '+' + cc + ' ' + d.slice(cc.length);
}

function phoneKey_(p) { return String(p || '').replace(/\D/g, ''); }

function nameKey_(n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

function newToken_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 14);
}

function newId_() {
  return 'G' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

function capacityOf_(slot, settings) {
  var c = String(slot.capacity || '').trim();
  return c === '' ? Number(settings.defaultCapacity) : Number(c);
}

function bookedBySlot_(guests, excludeId) {
  var m = {};
  guests.forEach(function (g) {
    if (g.status === 'attending' && g.slotId && g.id !== excludeId) m[g.slotId] = (m[g.slotId] || 0) + Number(g.coming || 0);
  });
  return m;
}

function isLocked_(settings) {
  return !!settings.lockDate && today_() > settings.lockDate;
}

function eventInfo_(s) {
  return {
    name: s.eventName, venue: s.venueName, date: s.eventDate, dateLabel: dateLabel_(s.eventDate),
    timeLabel: time12_(s.startTime, true) + ' – ' + time12_(s.endTime, true),
    hostNames: s.hostNames, address: s.address, lockDate: s.lockDate,
    lockDateLabel: s.lockDate ? dateLabel_(s.lockDate) : ''
  };
}

function findGuestByToken_(token) {
  token = String(token || '').trim();
  if (!token) return { guests: readTable_(TABS.guests, GUEST_COLS), guest: null };
  var guests = readTable_(TABS.guests, GUEST_COLS);
  for (var i = 0; i < guests.length; i++) if (guests[i].token === token) return { guests: guests, guest: guests[i] };
  return { guests: guests, guest: null };
}

function findGuestById_(guests, id) {
  for (var i = 0; i < guests.length; i++) if (guests[i].id === String(id)) return guests[i];
  return null;
}

function sendAlert_(settings, subject, body) {
  var to = String(settings.alertEmails || '').split(/[,;\s]+/).filter(function (x) { return x.indexOf('@') > 0; });
  if (!to.length) return false;
  try {
    MailApp.sendEmail({ to: to.join(','), subject: subject, body: body });
    return true;
  } catch (err) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Guest API                                                           */
/* ------------------------------------------------------------------ */

function guestView_(guest, guests, settings, slots) {
  var booked = bookedBySlot_(guests, guest.id);
  return {
    ok: true,
    event: eventInfo_(settings),
    locked: isLocked_(settings),
    open: settings.registrationOpen !== 'no',
    guest: {
      name: guest.name, type: guest.type, invited: Number(guest.invited), status: guest.status,
      coming: Number(guest.coming || 0), slotId: guest.slotId, comment: guest.comment
    },
    slots: slots.map(function (sl) {
      var cap = capacityOf_(sl, settings);
      return { id: sl.id, label: slotLabel_(sl), capacity: cap, left: Math.max(cap - (booked[sl.id] || 0), 0) };
    })
  };
}

function getInvite_(req) {
  var f = findGuestByToken_(req.token);
  if (!f.guest) return { ok: false, error: 'not_found' };
  return guestView_(f.guest, f.guests, readSettings_(), readTable_(TABS.slots, SLOT_COLS));
}

function respond_(req) {
  var settings = readSettings_();
  var f = findGuestByToken_(req.token);
  var g = f.guest;
  if (!g) return { ok: false, error: 'not_found' };
  if (isLocked_(settings)) return { ok: false, error: 'locked' };
  if (settings.registrationOpen === 'no') return { ok: false, error: 'closed' };
  var slots = readTable_(TABS.slots, SLOT_COLS);
  var invited = Number(g.invited);
  var answer = String(req.answer || '');
  var wasDeclined = g.status === 'declined';
  var commentIn = req.comment === undefined ? null : String(req.comment).trim().slice(0, 500);

  if (answer === 'none') {
    var prevSlot = g.slotId, prevComing = g.coming;
    g.status = 'declined'; g.coming = '0'; g.slotId = ''; g.movedByHost = '';
    g.respondedAt = g.updatedAt = nowIso_();
    writeRow_(TABS.guests, GUEST_COLS, g);
    log_(g, 'declined', prevSlot ? 'Was ' + prevComing + ' in ' + labelFor_(slots, prevSlot) : '', 'guest');
    if (!wasDeclined) {
      sendAlert_(settings, 'Regret: ' + g.name + ' can’t attend the Niyaz',
        g.name + ' replied that they will not be able to attend.' +
        (prevSlot ? '\n\nThis frees ' + prevComing + ' seat(s) in the ' + labelFor_(slots, prevSlot) + ' slot.' : '') +
        '\n\n– Niyaz booking app');
    }
    return withView_(g, settings, slots);
  }

  if (answer !== 'all' && answer !== 'some') return { ok: false, error: 'bad_answer' };
  var coming = answer === 'all' ? invited : Number(req.coming);
  if (answer === 'some') {
    if (g.type === 'couple') coming = 1;
    if (!(coming >= 1 && coming <= invited - 1)) return { ok: false, error: 'bad_count' };
  }
  var slot = null;
  for (var i = 0; i < slots.length; i++) if (slots[i].id === String(req.slotId)) slot = slots[i];
  if (!slot) return { ok: false, error: 'bad_slot' };

  var booked = bookedBySlot_(f.guests, g.id);
  var cap = capacityOf_(slot, settings);
  var keepingOwnSeats = g.status === 'attending' && g.slotId === slot.id && coming <= Number(g.coming || 0);
  if (!keepingOwnSeats && (booked[slot.id] || 0) + coming > cap) {
    return { ok: false, error: 'full', view: guestView_(g, f.guests, settings, slots) };
  }

  var changed = [];
  if (g.slotId !== slot.id) changed.push('slot ' + slotLabel_(slot));
  if (String(g.coming) !== String(coming)) changed.push(coming + ' of ' + invited + ' coming');
  if (g.status !== 'attending') changed.unshift('attending');
  if (g.slotId !== slot.id) g.movedByHost = '';
  g.status = 'attending'; g.coming = String(coming); g.slotId = slot.id;
  g.respondedAt = g.updatedAt = nowIso_();

  var newComment = commentIn !== null && commentIn !== '' && commentIn !== g.comment;
  if (commentIn !== null) {
    if (commentIn === '') { g.comment = ''; g.commentStatus = ''; }
    else if (newComment) { g.comment = commentIn; g.commentStatus = 'open'; }
  }
  writeRow_(TABS.guests, GUEST_COLS, g);
  log_(g, 'booked', changed.join(', ') || 'no change', 'guest');
  if (newComment) {
    log_(g, 'comment', commentIn, 'guest');
    sendAlert_(settings, 'Comment from ' + g.name + ' (Niyaz)',
      g.name + ' left a comment:\n\n“' + commentIn + '”\n\nCurrently booked: ' + coming + ' of ' + invited +
      ' at ' + slotLabel_(slot) + '.\n\nOpen the host page to move their slot or mark the request done.\n\n– Niyaz booking app');
  }
  return withView_(g, settings, slots);
}

function withView_(g, settings, slots) {
  return guestView_(g, readTable_(TABS.guests, GUEST_COLS), settings, slots);
}

function labelFor_(slots, id) {
  for (var i = 0; i < slots.length; i++) if (slots[i].id === id) return slotLabel_(slots[i]);
  return id;
}

/* ------------------------------------------------------------------ */
/* Host API                                                            */
/* ------------------------------------------------------------------ */

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

function hostAuth_(req) {
  var props = PropertiesService.getScriptProperties();
  var hash = props.getProperty('HOST_PIN_HASH');
  if (!hash) return { ok: false, error: 'pin_not_set' };
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('pinFails') || 0);
  if (fails >= 10) return { ok: false, error: 'too_many_attempts' };
  if (sha256Hex_('niyaz:' + String(req.pin || '')) !== hash) {
    cache.put('pinFails', String(fails + 1), 600);
    return { ok: false, error: 'bad_pin' };
  }
  return null;
}

function setHostPin_(pin) {
  pin = String(pin || '').trim();
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN must be 4–8 digits');
  PropertiesService.getScriptProperties().setProperty('HOST_PIN_HASH', sha256Hex_('niyaz:' + pin));
  CacheService.getScriptCache().remove('pinFails');
}

function hostDashboard_() {
  var settings = readSettings_();
  var slots = readTable_(TABS.slots, SLOT_COLS);
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var booked = bookedBySlot_(guests, null);
  var logs = readTable_(TABS.log, LOG_COLS);
  return {
    ok: true,
    settings: settings,
    event: eventInfo_(settings),
    locked: isLocked_(settings),
    today: today_(),
    slots: slots.map(function (sl) {
      var cap = capacityOf_(sl, settings);
      return {
        id: sl.id, start: sl.start, end: sl.end, label: slotLabel_(sl), capacityOverride: sl.capacity,
        capacity: cap, booked: booked[sl.id] || 0
      };
    }),
    guests: guests.map(function (g) { var c = {}; GUEST_COLS.forEach(function (k) { c[k] = g[k]; }); return c; }),
    updates: logs.slice(-40).reverse().map(function (l) { var c = {}; LOG_COLS.forEach(function (k) { c[k] = l[k]; }); return c; })
  };
}

function hostSaveSettings_(req) {
  var current = readSettings_();
  var incoming = req.settings || {};
  var next = {};
  SETTING_KEYS.forEach(function (k) { next[k] = incoming[k] === undefined ? current[k] : String(incoming[k]).trim(); });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.eventDate)) return { ok: false, error: 'bad_date' };
  if (next.lockDate && !/^\d{4}-\d{2}-\d{2}$/.test(next.lockDate)) return { ok: false, error: 'bad_lock_date' };
  if (!(Number(next.defaultCapacity) >= 1)) return { ok: false, error: 'bad_capacity' };

  var guests = readTable_(TABS.guests, GUEST_COLS);
  var existing = readTable_(TABS.slots, SLOT_COLS);
  var slots;
  try { slots = generateSlots_(next); } catch (err) { return { ok: false, error: 'bad_times', message: err.message }; }

  // keep per-slot overrides from the request (or previously saved ones)
  var overrides = {};
  existing.forEach(function (s) { overrides[s.id] = s.capacity; });
  (req.slots || []).forEach(function (s) {
    var v = String(s.capacity === undefined || s.capacity === null ? '' : s.capacity).trim();
    if (v !== '' && !(Number(v) >= 0)) throw new Error('Bad capacity for ' + s.id);
    overrides[String(s.id)] = v;
  });
  slots.forEach(function (s) { s.capacity = overrides[s.id] || ''; });

  var ids = slots.map(function (s) { return s.id; });
  var orphaned = guests.filter(function (g) { return g.status === 'attending' && ids.indexOf(g.slotId) < 0; });
  if (orphaned.length) {
    return { ok: false, error: 'slots_in_use', message: orphaned.map(function (g) { return g.name; }).join(', ') +
      ' are booked in a slot that would disappear. Move them first.' };
  }
  writeSettings_(next);
  var sh = sheet_(TABS.slots);
  sh.clearContents();
  var rows = [SLOT_COLS].concat(slots.map(function (s) { return rowValues_(s, SLOT_COLS); }));
  sh.getRange(1, 1, rows.length, SLOT_COLS.length).setValues(rows);
  log_(null, 'settings', 'Event settings saved', 'host');
  return hostDashboard_();
}

function cleanGuestInput_(o) {
  var type = o.type === 'couple' ? 'couple' : 'family';
  var invited = type === 'couple' ? 2 : Math.round(Number(o.invited));
  if (!(invited >= 1 && invited <= 50)) throw new Error('Number of people must be 1–50');
  var name = String(o.name || '').trim();
  if (!name) throw new Error('Guest name is required');
  return { name: name.slice(0, 120), phone: normalizePhone_(o.phone), type: type, invited: String(invited), notes: String(o.notes || '').slice(0, 300) };
}

function hostAddGuests_(req) {
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var phones = {}, names = {};
  guests.forEach(function (g) {
    if (g.phone) phones[phoneKey_(g.phone)] = g.name;
    names[nameKey_(g.name)] = phoneKey_(g.phone);
  });
  var added = [], skipped = [];
  (req.guests || []).forEach(function (raw) {
    var c;
    try { c = cleanGuestInput_(raw); } catch (err) { skipped.push({ name: raw && raw.name || '', reason: err.message }); return; }
    var pk = phoneKey_(c.phone), nk = nameKey_(c.name);
    if (pk && phones[pk]) { skipped.push({ name: c.name, reason: 'Already on the list as ' + phones[pk] }); return; }
    if (nk in names && (!pk || !names[nk] || names[nk] === pk)) { skipped.push({ name: c.name, reason: c.name + ' is already on the list' }); return; }
    var g = {
      id: newId_(), name: c.name, phone: c.phone, type: c.type, invited: c.invited, token: newToken_(),
      status: 'not_invited', coming: '0', slotId: '', comment: '', commentStatus: '', notes: c.notes,
      invitedAt: '', respondedAt: '', updatedAt: nowIso_(), movedByHost: '', reminderSentAt: ''
    };
    writeRow_(TABS.guests, GUEST_COLS, g);
    if (pk) phones[pk] = c.name;
    names[nk] = pk;
    log_(g, 'added', (c.type === 'couple' ? 'Couple' : 'Family') + ' · ' + c.invited + ' invited', 'host');
    added.push(g.id);
  });
  var dash = hostDashboard_();
  dash.added = added; dash.skipped = skipped;
  return dash;
}

function hostUpdateGuest_(req) {
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var g = findGuestById_(guests, req.id);
  if (!g) return { ok: false, error: 'not_found' };
  var c;
  try { c = cleanGuestInput_({ name: req.name, phone: req.phone, type: req.type, invited: req.invited, notes: req.notes }); }
  catch (err) { return { ok: false, error: 'bad_input', message: err.message }; }
  var dup = guests.filter(function (o) { return o.id !== g.id && c.phone && phoneKey_(o.phone) === phoneKey_(c.phone); })[0];
  if (dup) return { ok: false, error: 'duplicate', message: 'That number already belongs to ' + dup.name };
  g.name = c.name; g.phone = c.phone; g.type = c.type; g.invited = c.invited; g.notes = c.notes;
  if (g.status === 'attending' && Number(g.coming) > Number(g.invited)) g.coming = g.invited;
  g.updatedAt = nowIso_();
  writeRow_(TABS.guests, GUEST_COLS, g);
  log_(g, 'edited', 'Guest details updated', 'host');
  return hostDashboard_();
}

function hostDeleteGuest_(req) {
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var g = findGuestById_(guests, req.id);
  if (!g) return { ok: false, error: 'not_found' };
  sheet_(TABS.guests).deleteRow(g._row);
  log_(g, 'removed', 'Removed from guest list', 'host');
  return hostDashboard_();
}

function hostMarkInvited_(req) {
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var g = findGuestById_(guests, req.id);
  if (!g) return { ok: false, error: 'not_found' };
  if (g.status === 'not_invited') g.status = 'invited';
  g.invitedAt = nowIso_(); g.updatedAt = nowIso_();
  writeRow_(TABS.guests, GUEST_COLS, g);
  log_(g, 'invite_sent', '', 'host');
  return hostDashboard_();
}

function hostSetRsvp_(req) {
  var settings = readSettings_();
  var slots = readTable_(TABS.slots, SLOT_COLS);
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var g = findGuestById_(guests, req.id);
  if (!g) return { ok: false, error: 'not_found' };
  var answer = String(req.answer || '');
  if (answer === 'declined') {
    var was = g.status === 'attending' ? g.coming + ' in ' + labelFor_(slots, g.slotId) : g.status;
    g.status = 'declined'; g.coming = '0'; g.slotId = ''; g.movedByHost = '';
    g.updatedAt = g.respondedAt = nowIso_();
    writeRow_(TABS.guests, GUEST_COLS, g);
    log_(g, 'declined', 'Marked by host (was ' + was + ')', 'host');
    return hostDashboard_();
  }
  if (answer === 'reset') {
    g.status = g.invitedAt ? 'invited' : 'not_invited'; g.coming = '0'; g.slotId = ''; g.movedByHost = '';
    g.updatedAt = nowIso_();
    writeRow_(TABS.guests, GUEST_COLS, g);
    log_(g, 'reset', 'RSVP cleared by host', 'host');
    return hostDashboard_();
  }
  if (answer !== 'attending') return { ok: false, error: 'bad_answer' };
  var coming = Math.round(Number(req.coming));
  if (!(coming >= 1 && coming <= Number(g.invited))) return { ok: false, error: 'bad_count' };
  var slot = null;
  for (var i = 0; i < slots.length; i++) if (slots[i].id === String(req.slotId)) slot = slots[i];
  if (!slot) return { ok: false, error: 'bad_slot' };
  var moved = g.status === 'attending' && g.slotId && g.slotId !== slot.id;
  var booked = bookedBySlot_(guests, g.id);
  var after = (booked[slot.id] || 0) + coming, cap = capacityOf_(slot, settings);
  var parts = [coming + ' of ' + g.invited + ' at ' + slotLabel_(slot)];
  if (after > cap) parts.push('slot now ' + after + '/' + cap);
  g.status = 'attending'; g.coming = String(coming); g.slotId = slot.id;
  if (moved) g.movedByHost = 'yes';
  if (req.resolveComment && g.commentStatus === 'open') g.commentStatus = 'done';
  g.updatedAt = nowIso_(); if (!g.respondedAt) g.respondedAt = g.updatedAt;
  writeRow_(TABS.guests, GUEST_COLS, g);
  log_(g, moved ? 'moved' : 'booked', parts.join(' · '), 'host');
  return hostDashboard_();
}

function hostResolveComment_(req) {
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var g = findGuestById_(guests, req.id);
  if (!g) return { ok: false, error: 'not_found' };
  g.commentStatus = 'done'; g.updatedAt = nowIso_();
  writeRow_(TABS.guests, GUEST_COLS, g);
  log_(g, 'request_done', '', 'host');
  return hostDashboard_();
}

function hostMarkReminder_(req) {
  var guests = readTable_(TABS.guests, GUEST_COLS);
  var g = findGuestById_(guests, req.id);
  if (!g) return { ok: false, error: 'not_found' };
  g.reminderSentAt = nowIso_();
  writeRow_(TABS.guests, GUEST_COLS, g);
  return hostDashboard_();
}

/* ------------------------------------------------------------------ */
/* Sheet menu: one-time setup                                          */
/* ------------------------------------------------------------------ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Niyaz')
    .addItem('1. Set up sheet', 'niyazSetupSheet')
    .addItem('2. Set host PIN', 'niyazSetPin')
    .addItem('Tidy phone numbers', 'niyazTidyPhones')
    .addItem('Send a test alert email', 'niyazTestEmail')
    .addToUi();
}

function niyazSetupSheet() {
  setupSheet_();
  try { SpreadsheetApp.getUi().alert('Sheet is ready. Next: Niyaz › Set host PIN.'); } catch (e) { /* no UI when run from editor */ }
}

function setupSheet_() {
  var ss = ss_();
  function ensure(name, header) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.getRange('A:Z').setNumberFormat('@'); // whole columns stay plain text, including future rows
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, header.length).setValues([header]);
    sh.setFrozenRows(1);
    return sh;
  }
  ensure(TABS.settings, ['key', 'value']);
  ensure(TABS.slots, SLOT_COLS);
  ensure(TABS.guests, GUEST_COLS);
  ensure(TABS.log, LOG_COLS);
  var settings = readSettings_();
  writeSettings_(settings);
  if (readTable_(TABS.slots, SLOT_COLS).length === 0) {
    var slots = generateSlots_(settings);
    var rows = [SLOT_COLS].concat(slots.map(function (s) { return rowValues_(s, SLOT_COLS); }));
    sheet_(TABS.slots).getRange(1, 1, rows.length, SLOT_COLS.length).setValues(rows);
  }
  tidyPhones_();
  var first = ss.getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 4) ss.deleteSheet(first);
}

function niyazSetPin() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Host PIN', 'Choose a 4–8 digit PIN for the host pages:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  try { setHostPin_(r.getResponseText()); ui.alert('PIN saved.'); } catch (err) { ui.alert(err.message); }
}

function niyazTestEmail() {
  var ok = sendAlert_(readSettings_(), 'Test alert from the Niyaz booking app', 'Alerts are working.');
  SpreadsheetApp.getUi().alert(ok ? 'Test email sent.' : 'Add an address in Settings › alertEmails first.');
}

/** Rewrites every phone number in the Guests tab to the standard "+1 6477120752" form. */
function niyazTidyPhones() {
  var n = tidyPhones_();
  try { SpreadsheetApp.getUi().alert(n + ' phone number(s) tidied.'); } catch (e) { /* editor run */ }
}

function tidyPhones_() {
  var guests = readTable_(TABS.guests, GUEST_COLS), n = 0;
  guests.forEach(function (g) {
    var p = normalizePhone_(g.phone);
    if (p !== g.phone) { g.phone = p; writeRow_(TABS.guests, GUEST_COLS, g); n++; }
  });
  return n;
}
