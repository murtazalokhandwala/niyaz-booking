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

  var MSG = {
    invite: function (ev, g) {
      return 'Salam ' + g.name + '.\n\n' +
        'We would like to invite you to ' + ev.name + ' on ' + ev.dateLabel + ' from ' + ev.timeLabel + '. ' +
        'To help facilitate parking and minimize crowding, kindly RSVP your participation and select your preferred time slot by clicking the invitation link below:\n' +
        guestLink(g.token) + '\n\n' +
        'Awaiting to welcome you.\n\n' + ev.hostNames + '\n' + ev.address;
    },
    reminder: function (ev, g, slot) {
      return 'Salam ' + g.name + ', a gentle reminder that we look forward to welcoming you tomorrow, ' + ev.dateLabel +
        ', at ' + startWithSuffix(slot) + ' for the ' + ev.name + '.\n\nYour link, if anything changes: ' + guestLink(g.token) +
        '\n\n' + ev.hostNames + '\n' + ev.address;
    },
    booked: function (ev, g, slot, moved) {
      var who = Number(g.coming) >= Number(g.invited) ? (g.type === 'couple' ? 'both of you' : 'all ' + g.invited + ' of you') : g.coming + (Number(g.coming) === 1 ? ' person' : ' people');
      var first = moved
        ? 'as discussed, your time for the ' + ev.name + ' on ' + ev.dateLabel + ' is now ' + slot.label + '.'
        : 'we have noted ' + who + ' for the ' + ev.name + ' on ' + ev.dateLabel + ', ' + slot.label + '.';
      return 'Salam ' + g.name + ', ' + first + '\n\n' +
        'You can view or change your booking here: ' + guestLink(g.token) + '\n\n' + ev.hostNames + '\n' + ev.address;
    },
    cancelled: function (ev, g) {
      return 'Salam ' + g.name + ', thank you for letting us know. We have noted that you will not be able to attend the ' + ev.name +
        '. You will be missed! If plans change, you can still book here: ' + guestLink(g.token) + '\n\n' + ev.hostNames;
    }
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
    whatsappUrl: whatsappUrl, MSG: MSG, parseVcf: parseVcf, parsePasted: parsePasted, errorText: errorText,
    toast: toast, copyText: copyText, startWithSuffix: startWithSuffix, slotStart: slotStart
  };
})();
