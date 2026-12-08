/* Shared helpers for the guest and host pages. */
(function () {
  'use strict';
  var CFG = window.NIYAZ_CONFIG || {};

  function api(req) {
    if (!CFG.apiUrl || /PASTE_YOUR/.test(CFG.apiUrl)) {
      return Promise.resolve({ ok: false, error: 'not_configured' });
    }
    return fetch(CFG.apiUrl, { method: 'POST', body: JSON.stringify(req), redirect: 'follow' })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'network' }; });
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Same rules as normalizePhone_ in Code.gs: "+<country code> <number>", e.g. "+1 6477120752".
  var CC2 = ['20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '53',
    '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98'];
  function normalizePhone(raw) {
    var s = String(raw || '').replace(/^\s*tel:/i, '').trim();
    if (!s) return '';
    var intl = /^[+\uFF0B]/.test(s) || /^00/.test(s.replace(/[^\d+]/g, ''));
    var d = s.replace(/\D/g, '');
    if (!d) return '';
    if (/^00/.test(d) && intl) d = d.slice(2);
    if (!intl) {
      if (d.length === 10) d = '1' + d;
      else if (d.length === 11 && d.charAt(0) === '1') { /* has 1 */ }
      else if (d.length < 10) return d;
    }
    var cc = d.charAt(0) === '1' || d.charAt(0) === '7' ? d.slice(0, 1) : CC2.indexOf(d.slice(0, 2)) >= 0 ? d.slice(0, 2) : d.slice(0, 3);
    return '+' + cc + ' ' + d.slice(cc.length);
  }
  function displayPhone(p) { return normalizePhone(p); }
  function phoneKey(p) { return String(p || '').replace(/\D/g, ''); }
  function nameKey(n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }

  function siteBase() {
    if (CFG.siteUrl) return CFG.siteUrl.replace(/\/?$/, '/');
    return location.origin + location.pathname.replace(/[^/]*$/, '');
  }

  function guestLink(token) { return siteBase() + '?i=' + encodeURIComponent(token); }

  function whatsappUrl(phone, text) {
    var digits = String(phone || '').replace(/\D/g, '');
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
  }

  function slotStart(label) { return String(label).split(' – ')[0].replace(/^(\d+:\d+)$/, '$1') ; }

  function startWithSuffix(slot) {
    // "12:00 – 1:00 PM" -> "12:00 PM"; "11:30 AM – 12:30 PM" -> "11:30 AM"
    var parts = String(slot.label).split(' – ');
    if (/AM|PM/.test(parts[0])) return parts[0];
    var suffix = /AM/.test(parts[1]) ? 'AM' : 'PM';
    return parts[0] + ' ' + suffix;
  }

  // Built-in wording; the host can change every message on the Messages tab (saved in the Google Sheet).
  var DEFAULT_TEMPLATES = {
    msgInvite: 'Salam {name}.\n\nWe would like to invite you to {event} on {date} from {time}. To help facilitate parking and minimize crowding, kindly RSVP your participation and select your preferred time slot by clicking the invitation link below:\n{link}\n\nAwaiting to welcome you.\n\n{hosts}\n{address}',
    msgReminder: 'Salam {name}, a gentle reminder that we look forward to welcoming you tomorrow, {date}, at {slotStart} for the {event}.\n\nYour link, if anything changes: {link}\n\n{hosts}\n{address}',
    msgBooked: 'Salam {name}, we have noted {coming} for the {event} on {date}, {slot}.\n\nYou can view or change your booking here: {link}\n\n{hosts}\n{address}',
    msgMoved: 'Salam {name}, as discussed, your time for the {event} on {date} is now {slot}.\n\nYou can view or change your booking here: {link}\n\n{hosts}\n{address}',
    msgCancelled: 'Salam {name}, thank you for letting us know. We have noted that you will not be able to attend the {event}. You will be missed! If plans change, you can still book here: {link}\n\n{hosts}'
  };
  var templates = {};
  function setTemplates(settings) {
    templates = {};
    Object.keys(DEFAULT_TEMPLATES).forEach(function (k) { templates[k] = (settings && settings[k]) || DEFAULT_TEMPLATES[k]; });
  }
  setTemplates(null);

  var PLACEHOLDERS = [
    ['{name}', 'Guest name(s)'], ['{event}', 'Event name'], ['{venue}', 'Venue'], ['{date}', 'Date'], ['{time}', 'Event hours'],
    ['{slot}', 'Their time slot'], ['{slotStart}', 'Slot start time'], ['{coming}', 'Who is coming'], ['{link}', 'Personal link'],
    ['{hosts}', 'Hosted by'], ['{address}', 'Address']
  ];

  function comingPhrase(g) {
    var c = Number(g.coming || 0), inv = Number(g.invited || 0);
    if (c >= inv && inv > 0) return g.type === 'couple' ? 'both of you' : 'all ' + inv + ' of you';
    return c + (c === 1 ? ' person' : ' people');
  }

  function fill(tpl, ev, g, slot) {
    var vars = {
      name: g.name, event: ev.name, venue: ev.venue, date: ev.dateLabel, time: ev.timeLabel,
      slot: slot ? slot.label : '', slotStart: slot ? startWithSuffix(slot) : '', coming: comingPhrase(g),
      link: g.token ? guestLink(g.token) : '', hosts: ev.hostNames, address: ev.address
    };
    return String(tpl).replace(/\{(\w+)\}/g, function (m, k) { return Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m; });
  }

  var MSG = {
    invite: function (ev, g) { return fill(templates.msgInvite, ev, g, null); },
    reminder: function (ev, g, slot) { return fill(templates.msgReminder, ev, g, slot); },
    booked: function (ev, g, slot, moved) { return fill(moved ? templates.msgMoved : templates.msgBooked, ev, g, slot); },
    cancelled: function (ev, g) { return fill(templates.msgCancelled, ev, g, null); }
  };

  /* ---- contacts: iPhone .vcf export and pasted lists ---- */
  function parseVcf(text) {
    var unfolded = String(text || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
    var cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
    return cards.map(function (card) {
      var lines = card.split('\n');
      var fn = '', n = '', phones = [];
      lines.forEach(function (line) {
        var m = /^(?:item\d+\.)?([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(line.trim());
        if (!m) return;
        var key = m[1].toUpperCase(), params = m[2].toUpperCase(), val = m[3].replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ').trim();
        if (key === 'FN') fn = val;
        else if (key === 'N') n = val;
        else if (key === 'TEL' && val) {
          val = val.replace(/^tel:/i, '');
          var score = /CELL|MOBILE|IPHONE/.test(params) ? 2 : (/PREF/.test(params) ? 1 : 0);
          if (/FAX/.test(params)) score = -1;
          phones.push({ raw: val, score: score });
        }
      });
      if (!fn && n) {
        var parts = n.split(';');
        fn = [parts[3], parts[1], parts[2], parts[0], parts[4]].filter(Boolean).join(' ').trim();
      }
      phones.sort(function (a, b) { return b.score - a.score; });
      return { name: fn, phone: phones.length ? normalizePhone(phones[0].raw) : '', phoneCount: phones.length };
    }).filter(function (c) { return c.name || c.phone; });
  }

  function parsePasted(text) {
    return String(text || '').split(/\r?\n/).map(function (line) {
      line = line.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u2010-\u2015\u2212]/g, '-').trim();
      if (!line) return null;
      var m = /^(.*?)[\s,;:\t-]*(\+?\(?\d[\d\s().-]{6,}\d)\s*$/.exec(line);
      if (m) return { name: m[1].replace(/[\s,;:\t(\u2013-]+$/, '').trim(), phone: normalizePhone(m[2]), phoneCount: 1 };
      return { name: line.replace(/[,;]+$/, ''), phone: '', phoneCount: 0 };
    }).filter(Boolean);
  }

  var ERRORS = {
    not_configured: 'The app is not connected yet. Add the Web App URL in assets/config.js.',
    network: 'Could not reach the server. Check your connection and try again.',
    busy: 'Many people are booking right now. Please try again in a moment.',
    server_error: 'Something went wrong on the server. Please try again.',
    bad_pin: 'That PIN is not right.',
    pin_not_set: 'No host PIN yet. In the Google Sheet use Niyaz › Set host PIN.',
    too_many_attempts: 'Too many wrong PINs. Please wait 10 minutes.',
    locked: 'Changes are closed now. Please message the hosts directly.',
    closed: 'Registration is closed. Please message the hosts directly.',
    full: 'Sorry, that slot just filled up. Please pick another time.',
    not_found: 'We could not find this invitation.',
    slots_in_use: 'Some guests are booked in a slot that would be removed.',
    duplicate: 'That number is already on the guest list.'
  };
  function errorText(r) { return (r && r.message) || ERRORS[r && r.error] || 'Something went wrong. Please try again.'; }

  function toast(text) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text;
    el.className = 'toast show';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  window.Niyaz = {
    api: api, esc: esc, normalizePhone: normalizePhone, displayPhone: displayPhone, guestLink: guestLink,
    phoneKey: phoneKey, nameKey: nameKey, newId: newId,
    setTemplates: setTemplates, fill: fill, DEFAULT_TEMPLATES: DEFAULT_TEMPLATES, PLACEHOLDERS: PLACEHOLDERS,
    whatsappUrl: whatsappUrl, MSG: MSG, parseVcf: parseVcf, parsePasted: parsePasted, errorText: errorText,
    toast: toast, copyText: copyText, startWithSuffix: startWithSuffix, slotStart: slotStart
  };
})();
