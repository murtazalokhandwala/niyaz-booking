/* Host pages: PIN login, Roster, Guests, Setup and the add / import / RSVP / reminder screens. */
(function () {
  'use strict';
  var N = window.Niyaz, esc = N.esc, MSG = N.MSG;
  var root = document.getElementById('app');
  var ov = document.getElementById('overlay');
  var H = { pin: '', data: null, tab: 'roster', filter: 'all', search: '', o: null, busy: false, lastSync: 0, updatesOpen: false,
    previewIssue: '', shareFile: null };
  var CFG = window.NIYAZ_CONFIG || {};
  // actions that are still allowed while a save is in progress
  var SAFE_WHILE_BUSY = { close: 1, tab: 1, filter: 1, print: 1, csv: 1, refresh: 1, updatesToggle: 1 };
  var TEMPLATE_INFO = [
    ['msgInvite', 'Invitation', 'Used by Send invite, Copy message, Other number and Send with picture. Must include {link}.'],
    ['msgReminder', 'Evening-before reminder', 'Used by the Reminders list. {slot} and {slotStart} are the guest\u2019s own time.'],
    ['msgBooked', 'Booked for them', 'Offered after you book a guest on the RSVP screen.'],
    ['msgMoved', 'Time slot changed', 'Offered after you move a guest to a different slot.'],
    ['msgCancelled', 'Can\u2019t attend', 'Offered after you mark a guest as can\u2019t attend.']
  ];
  try { H.pin = localStorage.getItem('niyazPin') || ''; } catch (e) { H.pin = ''; }

  var STATUS_TEXT = { not_invited: 'Not invited yet', invited: 'Invited · no reply', attending: 'Attending', declined: 'Can’t attend' };
  var ACTION_TEXT = {
    added: 'added to guest list', invite_sent: 'invitation sent', booked: 'booked', declined: 'can’t attend',
    comment: 'left a comment', moved: 'moved', request_done: 'request marked done', edited: 'details edited',
    removed: 'removed', reset: 'RSVP cleared', settings: 'event settings saved'
  };

  /* ---------------- data helpers ---------------- */
  function setBusy(on) { H.busy = on; document.body.classList.toggle('busy', on); }
  function call(action, extra) {
    var req = Object.assign({ action: action, pin: H.pin }, extra || {});
    if (action !== 'dashboard' && !req.requestId) req.requestId = N.newId();
    setBusy(true);
    return N.api(req).then(function (r) {
      setBusy(false);
      if (r.ok && r.guests) { H.data = r; H.lastSync = Date.now(); N.setTemplates(r.settings); }
      if (!r.ok && (r.error === 'bad_pin' || r.error === 'too_many_attempts' || r.error === 'pin_not_set')) {
        H.data = null; forgetPin(); showLogin(N.errorText(r));
      }
      return r;
    });
  }
  function forgetPin() { H.pin = ''; try { localStorage.removeItem('niyazPin'); } catch (e) { /* private mode */ } }
  function guest(id) { return H.data.guests.filter(function (g) { return g.id === id; })[0]; }
  function slotById(id) { return H.data.slots.filter(function (s) { return s.id === id; })[0]; }
  function ev() { return H.data.event; }
  function typeLine(g) { return g.type === 'couple' ? 'Couple · 2' : 'Family · ' + g.invited + ' invited'; }
  function comingText(g) {
    var c = Number(g.coming), inv = Number(g.invited);
    if (g.type === 'couple') return c >= 2 ? '2 (both)' : '1 of 2';
    return c >= inv ? String(c) + ' (all)' : c + ' of ' + inv;
  }
  function stats() {
    var gs = H.data.guests, att = gs.filter(function (g) { return g.status === 'attending'; });
    return {
      people: att.reduce(function (s, g) { return s + Number(g.coming); }, 0),
      attending: att.length,
      invited: gs.filter(function (g) { return g.status !== 'not_invited'; }).length,
      noReply: gs.filter(function (g) { return g.status === 'invited'; }).length,
      requests: gs.filter(function (g) { return g.commentStatus === 'open'; }).length,
      total: gs.length
    };
  }
  function fmtTime(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
    if (!m) return '';
    var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
    var h = Number(m[4]), suf = h >= 12 ? 'PM' : 'AM', h12 = h % 12 === 0 ? 12 : h % 12;
    return mon + ' ' + Number(m[3]) + ', ' + h12 + ':' + m[5] + ' ' + suf;
  }
  function sendLink(phone, text, act, id, label, cls) {
    return '<a class="btn ' + (cls || '') + '" href="' + esc(N.whatsappUrl(phone, text)) + '" target="_blank" rel="noopener"' +
      (act ? ' data-act="' + act + '" data-id="' + esc(id) + '"' : '') + '>' + label + '</a>';
  }

  /* ---------------- login ---------------- */
  function showLogin(msg) {
    closeOverlay();
    root.innerHTML = '<header class="topbar"><div class="eyebrow">Imam Jaffer Us Sadiq (AS) Niyaz</div><h1>Host sign-in</h1></header>' +
      '<form class="pad stack" id="login"><label class="field">Host PIN<input id="pin" type="password" inputmode="numeric" autocomplete="current-password" pattern="[0-9]*" maxlength="8" required></label>' +
      (msg ? '<div class="card danger small" role="alert">' + esc(msg) + '</div>' : '') +
      '<button class="btn primary" type="submit">Open host pages</button>' +
      '<p class="small muted">The PIN is set in the Google Sheet (Niyaz › Set host PIN). This phone will remember it until you tap “Lock”.</p></form>';
    var f = document.getElementById('login');
    document.getElementById('pin').focus();
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      H.pin = document.getElementById('pin').value.trim();
      root.querySelector('button[type=submit]').textContent = 'Checking…';
      call('dashboard').then(function (r) {
        if (r.ok) { try { localStorage.setItem('niyazPin', H.pin); } catch (err) { /* ignore */ } render(); }
        else if (r.error !== 'bad_pin' && r.error !== 'too_many_attempts' && r.error !== 'pin_not_set') showLogin(N.errorText(r));
      });
    });
  }

  /* ---------------- main views ---------------- */
  function render() {
    if (!H.data) return showLogin();
    var st = stats();
    var titles = {
      roster: st.people + ' people · ' + st.attending + ' guests',
      guests: 'Guest list',
      messages: 'WhatsApp messages',
      setup: 'Event setup'
    };
    var subs = {
      roster: st.invited + ' invited · ' + st.noReply + ' not replied · ' + st.requests + ' open request' + (st.requests === 1 ? '' : 's'),
      guests: st.total + ' on the list · ' + st.invited + ' invited',
      messages: 'Change the wording guests receive',
      setup: ev().dateLabel
    };
    var h = '<header class="topbar"><div class="row" style="justify-content:space-between"><div class="eyebrow">' + esc(ev().name) + ' · Host</div>' +
      '<button class="back" data-act="lock" style="padding:0">Lock</button></div>' +
      '<h1>' + esc(titles[H.tab]) + '</h1><div class="sub">' + esc(subs[H.tab]) + '</div></header>' +
      '<nav class="tabs" role="tablist">' +
      ['roster', 'guests', 'messages', 'setup'].map(function (t) {
        return '<button class="tab" role="tab" data-act="tab" data-v="' + t + '" aria-selected="' + (H.tab === t) + '">' + { roster: 'Roster', guests: 'Guests', messages: 'Messages', setup: 'Setup' }[t] + '</button>';
      }).join('') + '</nav>' + syncBar() + '<div class="pad stack" style="padding-top:8px">';
    if (H.previewIssue && H.tab === 'guests') h += '<div class="card warn small" role="note"><b>Invitation picture is not set up yet.</b> ' + esc(H.previewIssue) + '</div>';
    if (H.tab === 'roster') h += rosterView();
    else if (H.tab === 'guests') h += guestsView();
    else if (H.tab === 'messages') h += messagesView();
    else h += setupView();
    h += '</div>';
    root.innerHTML = h;
  }

  function rosterView() {
    var gs = H.data.guests, h = '';
    var reqs = gs.filter(function (g) { return g.commentStatus === 'open'; });
    if (reqs.length) {
      h += '<section class="card warn stack" aria-label="Guest requests"><h2>Guest requests · ' + reqs.length + ' open</h2>';
      reqs.forEach(function (g) {
        var sl = slotById(g.slotId);
        h += '<div class="stack" style="gap:6px;border-top:1px solid var(--warn-line);padding-top:10px">' +
          '<div class="row" style="justify-content:space-between"><b>' + esc(g.name) + (g.status === 'attending' ? ' · ' + esc(g.coming) : '') + '</b><span class="small muted">' + esc(sl ? 'booked ' + N.startWithSuffix(sl) : STATUS_TEXT[g.status]) + '</span></div>' +
          '<div class="small">“' + esc(g.comment) + '”</div>' +
          '<div class="grid2"><button class="btn sm primary" data-act="rsvp" data-id="' + g.id + '">Move / edit</button><button class="btn sm" data-act="resolve" data-id="' + g.id + '">Mark done</button></div></div>';
      });
      h += '</section>';
    }
    var att = gs.filter(function (g) { return g.status === 'attending'; });
    var sent = att.filter(function (g) { return g.reminderSentAt; }).length;
    h += '<div class="card row" style="justify-content:space-between"><div><b>Evening-before reminders</b><div class="small muted">' + sent + ' of ' + att.length + ' sent</div></div>' +
      '<button class="btn sm outline" data-act="reminders">Open</button></div>';
    var ups = (H.data.updates || []).filter(function (u) { return u.action !== 'settings'; }).slice(0, 12);
    if (ups.length) {
      h += '<details class="card" id="updates"' + (H.updatesOpen ? ' open' : '') + '><summary data-act="updatesToggle"><b>Latest updates</b> <span class="small muted">' + ups.length + '</span></summary><ul class="updates" style="margin-top:8px">' +
        ups.map(function (u) {
          return '<li><b>' + esc(u.guestName) + '</b> ' + esc(ACTION_TEXT[u.action] || u.action) + (u.details ? ' – ' + esc(u.details) : '') +
            '<div class="tiny muted">' + esc(fmtTime(u.time)) + (u.by === 'host' ? ' · by host' : '') + '</div></li>';
        }).join('') + '</ul></details>';
    }
    H.data.slots.forEach(function (sl) {
      var inSlot = att.filter(function (g) { return g.slotId === sl.id; });
      var cls = sl.booked > sl.capacity ? 'over' : sl.booked === sl.capacity ? 'full' : '';
      var txt = sl.booked + ' / ' + sl.capacity + (sl.booked > sl.capacity ? ' · over by ' + (sl.booked - sl.capacity) : sl.booked === sl.capacity ? ' · Full' : '') +
        ' · ' + inSlot.length + (inSlot.length === 1 ? ' guest' : ' guests');
      h += '<details class="card slotcard"' + (inSlot.length ? ' open' : '') + '><summary><b>' + esc(sl.label) + '</b><span class="count ' + cls + '">' + esc(txt) + '</span></summary>';
      if (!inSlot.length) h += '<div class="small muted">No one booked yet.</div>';
      inSlot.forEach(function (g) {
        h += '<div class="person"><span>' + esc(g.name) + ' · ' + esc(comingText(g)) +
          (g.movedByHost ? ' <span class="chip moved">moved by host</span>' : '') +
          (g.commentStatus === 'open' ? ' <span class="chip request">request</span>' : '') + '</span>' +
          '<button class="btn sm noprint" data-act="rsvp" data-id="' + g.id + '">Edit</button></div>';
      });
      h += '</details>';
    });
    h += '<div class="grid2 noprint"><button class="btn outline" data-act="print">Print day sheet</button><button class="btn outline" data-act="csv">Download list</button></div>';
    return h;
  }

  function guestsView() {
    var gs = H.data.guests;
    var counts = { all: gs.length, not_invited: 0, invited: 0, attending: 0, declined: 0, request: 0 };
    gs.forEach(function (g) { counts[g.status]++; if (g.commentStatus === 'open') counts.request++; });
    var labels = { all: 'All', not_invited: 'Not invited', invited: 'No reply', attending: 'Attending', declined: 'Can’t attend', request: 'Requests' };
    var h = '<div class="grid2"><button class="btn primary" data-act="addGuest">+ Add guest</button><button class="btn outline" data-act="import">Import / paste</button></div>' +
      '<input class="input" type="search" placeholder="Search name or number" aria-label="Search guests" data-act="search" value="' + esc(H.search) + '">' +
      '<div class="filters" role="group" aria-label="Filter">' + Object.keys(labels).map(function (k) {
        return '<button data-act="filter" data-v="' + k + '" aria-pressed="' + (H.filter === k) + '">' + labels[k] + ' ' + counts[k] + '</button>';
      }).join('') + '</div>';
    var q = H.search.toLowerCase().replace(/\s/g, '');
    var list = gs.filter(function (g) {
      if (H.filter === 'request' ? g.commentStatus !== 'open' : H.filter !== 'all' && g.status !== H.filter) return false;
      return !q || g.name.toLowerCase().replace(/\s/g, '').indexOf(q) >= 0 || g.phone.indexOf(q.replace(/\D/g, '') || '~') >= 0;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    if (!list.length) h += '<div class="card muted">' + (gs.length ? 'No guests match.' : 'No guests yet. Add one, or import from your iPhone contacts.') + '</div>';
    list.forEach(function (g) {
      var sl = slotById(g.slotId);
      h += '<article class="card stack" style="gap:8px" data-guest="' + g.id + '">' +
        '<div class="row" style="justify-content:space-between;align-items:flex-start"><div><div style="font-weight:600">' + esc(g.name) + '</div>' +
        '<div class="small muted">' + esc(typeLine(g)) + (g.phone ? ' · ' + esc(N.displayPhone(g.phone)) : ' · no number') + '</div></div>' +
        '<span class="chip ' + g.status + '">' + esc(STATUS_TEXT[g.status]) + '</span></div>';
      if (g.status === 'attending' && sl) h += '<div class="small"><b>' + esc(comingText(g)) + '</b> at ' + esc(sl.label) + (g.movedByHost ? ' <span class="chip moved">moved by host</span>' : '') + '</div>';
      if (g.comment) h += '<div class="small" style="color:var(--warn-ink)">“' + esc(g.comment) + '”' + (g.commentStatus === 'done' ? ' · done' : '') + '</div>';
      if (g.notes) h += '<div class="tiny muted">Note: ' + esc(g.notes) + '</div>';
      var msg = MSG.invite(ev(), g);
      h += '<div class="grid2">' +
        (g.phone ? sendLink(g.phone, msg, 'sentInvite', g.id, g.status === 'not_invited' ? 'Send invite' : 'Resend invite', 'sm' + (g.status === 'not_invited' ? ' primary' : '')) :
          '<button class="btn sm" disabled>No number</button>') +
        '<button class="btn sm" data-act="copyInvite" data-id="' + g.id + '">Copy message</button>' +
        '<button class="btn sm" data-act="otherNumber" data-id="' + g.id + '">Other number</button>' +
        '<button class="btn sm outline" data-act="rsvp" data-id="' + g.id + '">' + (g.status === 'attending' ? 'Edit RSVP' : 'Book for them') + '</button>' +
        '</div>' + (H.shareFile ? '<button class="btn sm" data-act="sharePic" data-id="' + g.id + '">Send with picture (choose chat in WhatsApp)</button>' : '') +
        '<button class="btn ghost sm" data-act="editGuest" data-id="' + g.id + '">Edit details</button></article>';
    });
    return h;
  }

  function setupView() {
    var s = H.data.settings;
    function f(key, label, type, extra, hint) {
      return '<label class="field">' + label + '<input name="' + key + '" type="' + (type || 'text') + '" value="' + esc(s[key]) + '"' + (extra || '') + '>' +
        (hint ? '<span class="hint">' + hint + '</span>' : '') + '</label>';
    }
    var gapNow = s.slotGap === '' || s.slotGap === undefined ? '0' : String(s.slotGap);
    var gapList = [0, 5, 10, 15, 20, 30, 45, 60];
    if (gapList.indexOf(Number(gapNow)) < 0) gapList.push(Number(gapNow));
    var gaps = gapList.sort(function (a, b) { return a - b; }).map(function (m) {
      return '<option value="' + m + '"' + (String(m) === gapNow ? ' selected' : '') + '>' + (m === 0 ? 'None \u2013 back to back' : m + ' minutes') + '</option>';
    }).join('');
    var lenList = [30, 45, 60, 75, 90, 105, 120];
    if (s.slotMinutes && lenList.indexOf(Number(s.slotMinutes)) < 0) lenList.push(Number(s.slotMinutes));
    var lengths = lenList.sort(function (a, b) { return a - b; }).map(function (m) {
      var hm = m >= 60 ? ' (' + Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : '') + ')' : '';
      return '<option value="' + m + '"' + (String(m) === s.slotMinutes ? ' selected' : '') + '>' + m + ' minutes' + hm + '</option>';
    }).join('');
    var h = '<form class="stack" id="setup">' +
      f('eventName', 'Event name') + f('venueName', 'Venue (shown as “at …”)') +
      f('eventDate', 'Date', 'date') +
      '<div class="grid2">' + f('startTime', 'Start', 'time') + f('endTime', 'End', 'time') + '</div>' +
      '<div class="grid2"><label class="field">Slot length<select name="slotMinutes">' + lengths + '</select></label>' +
      '<label class="field">Gap between slots<select name="slotGap">' + gaps + '</select></label></div>' +
      '<div class="card small" id="slotPreview" aria-live="polite">' + esc(slotPreviewText(s)) + '</div>' +
      f('defaultCapacity', 'Default people per slot', 'number', ' min="1" max="200" inputmode="numeric"') +
      '<div class="card stack" style="gap:0;padding:6px 14px"><div class="row" style="justify-content:space-between;padding:8px 0"><b class="small">Capacity per slot</b><span class="tiny muted">Blank = default (' + esc(s.defaultCapacity) + ')</span></div>' +
      H.data.slots.map(function (sl) {
        var custom = sl.capacityOverride !== '';
        return '<div class="slotcap"><span style="flex:1;font-size:14px">' + esc(sl.label) + '</span><span class="tiny" style="width:60px;color:' + (custom ? 'var(--warn-ink)' : 'var(--muted)') + '">' + (custom ? 'Custom' : 'Default') + '</span>' +
          '<input name="cap_' + esc(sl.id) + '" value="' + esc(sl.capacityOverride) + '" placeholder="' + esc(s.defaultCapacity) + '" inputmode="numeric" aria-label="Max people ' + esc(sl.label) + '"' + (custom ? ' class="custom"' : '') + '></div>';
      }).join('') + '</div>' +
      f('hostNames', 'Hosted by') + f('address', 'Address shown to guests') +
      f('lockDate', 'Guests can change until', 'date', '', 'After this date guests see their booking but must message you to change it. Leave blank to never lock.') +
      f('alertEmails', 'Email alerts for regrets & comments', 'text', ' inputmode="email" placeholder="you@example.com, other@example.com"') +
      '<label class="row" style="min-height:44px"><input class="check" type="checkbox" name="registrationOpen"' + (s.registrationOpen !== 'no' ? ' checked' : '') + '> Registration open</label>' +
      '<button class="btn primary" type="submit">Save event</button>' +
      '<p class="small muted">Changing start, end, slot length or gap re-creates the slots. Custom capacities stay with slots that keep the same start time. Guests booked in a slot that would disappear must be moved first.</p></form>';
    return h;
  }

  // Same rules as generateSlots_ in Code.gs, used for the live preview on the Setup tab.
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; }
  function t12(mins, suffix) {
    var h = Math.floor(mins / 60), m = mins % 60, h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + (m < 10 ? '0' : '') + m + (suffix ? (h >= 12 ? ' PM' : ' AM') : '');
  }
  function slotPreviewText(v) {
    var a = toMin(v.startTime), b = toMin(v.endTime), len = Number(v.slotMinutes), gap = Number(v.slotGap || 0);
    if (isNaN(a) || isNaN(b) || !(len > 0) || b <= a) return 'Check the start and end times.';
    var out = [];
    for (var t = a; t + len <= b; t += len + gap) out.push(t12(t, (t < 720) !== (t + len < 720)) + ' \u2013 ' + t12(t + len, true));
    if (!out.length) return 'No slot fits between the start and end time.';
    var left = b - (a + (out.length - 1) * (len + gap) + len);
    return out.length + ' slot' + (out.length === 1 ? '' : 's') + ': ' + out.join(', ') + (left > 0 ? ' (last ' + left + ' min unused)' : '');
  }
  function updateSlotPreview(f) {
    var el = document.getElementById('slotPreview');
    if (el) el.textContent = slotPreviewText({ startTime: f.elements.startTime.value, endTime: f.elements.endTime.value, slotMinutes: f.elements.slotMinutes.value, slotGap: f.elements.slotGap.value });
  }

  var SAMPLE = { name: 'Hussain bhai & Yakuta ben', type: 'couple', invited: '2', coming: '2', token: 'sample' };
  function sampleSlot() { return H.data.slots[2] || H.data.slots[0] || { label: '2:00 \u2013 3:00 PM' }; }
  function templateProblems(key, text) {
    var known = N.PLACEHOLDERS.map(function (p) { return p[0]; });
    var unknown = (text.match(/\{\w+\}/g) || []).filter(function (t) { return known.indexOf(t) < 0; });
    var out = [];
    if (key === 'msgInvite' && text.trim() && text.indexOf('{link}') < 0) out.push({ level: 'error', text: 'Must include {link} \u2013 guests need it to RSVP.' });
    else if (text.trim() && text.indexOf('{link}') < 0) out.push({ level: 'warn', text: 'Tip: without {link} the guest can\u2019t open their booking from this message.' });
    if (unknown.length) out.push({ level: 'warn', text: 'Not a placeholder, will be sent as typed: ' + unknown.join(', ') });
    if (!text.trim()) out = [{ level: 'warn', text: 'Empty \u2013 the default wording will be used.' }];
    return out;
  }
  function renderPreview(key, text) {
    var shown = text.trim() ? text : H.data.defaultMessages[key];
    return N.fill(shown, ev(), SAMPLE, sampleSlot());
  }
  function problemsHtml(key, text) {
    return templateProblems(key, text).map(function (p) {
      return '<div class="tiny" style="color:' + (p.level === 'error' ? 'var(--red)' : 'var(--warn-ink)') + '">' + esc(p.text) + '</div>';
    }).join('');
  }
  function messagesView() {
    var s = H.data.settings;
    var h = '<form class="stack" id="messages">' +
      '<div class="card small muted">These are the WhatsApp messages the app prepares for you. Tap a grey placeholder to insert it where your cursor is \u2013 it\u2019s replaced with each guest\u2019s details when sending. Previews use a sample guest.</div>';
    TEMPLATE_INFO.forEach(function (t) {
      var key = t[0], val = s[key] || '';
      h += '<section class="card stack" style="gap:10px" aria-label="' + esc(t[1]) + '">' +
        '<div class="row" style="justify-content:space-between;align-items:baseline"><h2>' + esc(t[1]) + '</h2>' +
        '<button type="button" class="btn ghost sm" style="min-height:32px;padding:0" data-act="resetTpl" data-v="' + key + '">Reset to default</button></div>' +
        '<div class="small muted">' + esc(t[2]) + '</div>' +
        '<textarea class="input" style="min-height:170px;font-size:15px;line-height:1.4" name="' + key + '" rows="8" data-tpl="' + key + '" aria-label="' + esc(t[1]) + ' message">' + esc(val) + '</textarea>' +
        '<div class="chips" role="group" aria-label="Insert a placeholder">' + N.PLACEHOLDERS.map(function (p) {
          return '<button type="button" class="chipbtn" data-act="insertVar" data-v="' + p[0] + '" data-target="' + key + '" title="' + esc(p[1]) + '">' + esc(p[0]) + '</button>';
        }).join('') + '</div>' +
        '<div id="warn_' + key + '">' + problemsHtml(key, val) + '</div>' +
        '<div class="label">Preview</div><div class="bubble"><div class="text" id="pv_' + key + '">' + esc(renderPreview(key, val)) + '</div></div>' +
        '</section>';
    });
    h += '<button class="btn primary" type="submit">Save messages</button>' +
      '<p class="small muted">Saved in the Settings tab of your Google Sheet. Messages already sent are not changed.</p></form>';
    return h;
  }
  function onTemplateInput(ta) {
    var key = ta.getAttribute('data-tpl');
    document.getElementById('pv_' + key).textContent = renderPreview(key, ta.value);
    document.getElementById('warn_' + key).innerHTML = problemsHtml(key, ta.value);
  }

  /* ---------------- overlays ---------------- */
  function openOverlay(o) { H.o = o; renderOverlay(); ov.classList.remove('hidden'); ov.scrollTop = 0; document.body.style.overflow = 'hidden'; }
  function closeOverlay() { H.o = null; ov.classList.add('hidden'); ov.innerHTML = ''; document.body.style.overflow = ''; }
  function overlayHead(title, sub) {
    return '<header class="topbar"><button class="back" data-act="close">‹ Back</button><h1>' + esc(title) + '</h1>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</header>';
  }
  function renderOverlay() {
    var o = H.o; if (!o) return;
    var h = '<div class="app">';
    if (o.type === 'guestForm') h += guestFormView(o);
    else if (o.type === 'import') h += importView(o);
    else if (o.type === 'rsvp') h += rsvpView(o);
    else if (o.type === 'reminders') h += remindersView();
    ov.innerHTML = h + '</div>';
  }

  function stepper(value, disabled, prefix) {
    return '<div class="stepper"' + (disabled ? ' aria-disabled="true"' : '') + '><button type="button" data-act="' + prefix + 'Dec" aria-label="Fewer people"' + (disabled ? ' disabled' : '') + '>−</button>' +
      '<output>' + value + '</output><button type="button" data-act="' + prefix + 'Inc" aria-label="More people"' + (disabled ? ' disabled' : '') + '>+</button></div>';
  }

  function previewBubble(text) {
    return '<div class="bubble"><img class="preview-img" src="invite.png" alt="Invitation image: You are invited to Imam Jaffer Us Sadiq (AS) Niyaz">' +
      '<div class="preview-meta">' + esc(ev().name) + ' · ' + esc(ev().venue) + '<br><span class="muted">Kindly RSVP and choose your time</span></div>' +
      '<div class="text">' + esc(text) + '</div></div>';
  }

  function guestFormView(o) {
    var fm = o.form, couple = fm.type === 'couple', existing = !!o.id;
    if (o.saved) {
      var g = guest(o.saved);
      var msg = MSG.invite(ev(), g);
      return overlayHead('Guest saved', g.name) + '<div class="pad stack">' +
        '<div class="card good">' + esc(g.name) + ' is on the guest list. Send the invitation now, or later from the Guests tab.</div>' +
        previewBubble(msg) +
        (g.phone ? sendLink(g.phone, msg, 'sentInvite', g.id, 'Send invite on WhatsApp', 'primary') : '<div class="card small">No WhatsApp number saved – use Copy message.</div>') +
        (H.shareFile ? '<button class="btn" data-act="sharePic" data-id="' + g.id + '">Send with picture (choose chat in WhatsApp)</button>' : '') +
        '<div class="grid2"><button class="btn" data-act="copyInvite" data-id="' + g.id + '">Copy message</button><button class="btn" data-act="addGuest">Add another</button></div>' +
        '<button class="btn ghost" data-act="close">Done</button></div>';
    }
    var preview = MSG.invite(ev(), { name: fm.name.trim() || '[Guest name(s)]', token: 'personal-link' }).replace(/\?i=personal-link/, '?i=…');
    return overlayHead(existing ? 'Edit guest' : 'Add guest') + '<form class="pad stack" id="guestForm">' +
      '<label class="field">Guest name(s)<input name="name" value="' + esc(fm.name) + '" placeholder="e.g. Hussain bhai &amp; Yakuta ben" required autocomplete="off"></label>' +
      '<label class="field">WhatsApp number<input name="phone" value="' + esc(fm.phone) + '" type="tel" inputmode="tel" placeholder="416 555 0101" autocomplete="off"><span class="hint">Spaces and dashes are fine; +1 is added for Canadian numbers.</span></label>' +
      '<div class="field">Invitation type<div class="toggle-pair">' +
      '<button type="button" data-act="type" data-v="couple" aria-pressed="' + couple + '">Couple</button>' +
      '<button type="button" data-act="type" data-v="family" aria-pressed="' + !couple + '">Family</button></div></div>' +
      '<div class="card row" style="justify-content:space-between;' + (couple ? 'background:#F3ECE0' : '') + '"><div><div style="' + (couple ? 'color:#8A7E6E' : '') + '">Number of people invited</div>' +
      '<div class="tiny muted">' + (couple ? 'Fixed at 2 for a couple' : 'Everyone in the family, adults and children') + '</div></div>' + stepper(couple ? 2 : fm.invited, couple, 'inv') + '</div>' +
      '<label class="field">Private note (only hosts see this)<input name="notes" value="' + esc(fm.notes) + '" placeholder="optional"></label>' +
      '<div class="field">Invitation message' + previewBubble(preview) + '</div>' +
      '<button class="btn primary" type="submit"' + (H.busy ? ' disabled' : '') + '>' + (existing ? 'Save changes' : 'Save guest') + '</button>' +
      (existing ? '<button class="btn danger" type="button" data-act="removeGuest">Remove from guest list</button>' : '') +
      '</form>';
  }

  function importView(o) {
    var h = overlayHead('Import guests') + '<div class="pad stack">' +
      '<div class="seg"><button data-act="impMode" data-v="file" aria-pressed="' + (o.mode === 'file') + '">Contacts file</button><button data-act="impMode" data-v="paste" aria-pressed="' + (o.mode === 'paste') + '">Paste guests</button></div>';
    if (o.mode === 'file') {
      h += '<label class="field">Contacts file (.vcf)<input type="file" accept=".vcf,text/vcard,text/x-vcard" data-act="vcf"></label>' +
        '<p class="small muted">On iPhone: Contacts › Lists › hold your “Niyaz” list › Export › Save to Files. Then choose that file here.</p>';
    } else {
      h += '<label class="field">One guest per line: name, number<textarea data-act="pasteText" rows="5" placeholder="Hussain bhai &amp; Yakuta ben, 416 555 0101">' + esc(o.pasteText) + '</textarea></label>' +
        '<button class="btn outline" data-act="readPaste">Read list</button>' +
        '<p class="small muted">Tip: the “Copy for Niyaz” Shortcut copies iPhone contacts in exactly this format.</p>';
    }
    if (o.rows.length) {
      var n = o.rows.filter(function (r) { return r.on && !r.dup; }).length;
      h += '<h2>Review before adding</h2>';
      o.rows.forEach(function (r, i) {
        var couple = r.type === 'couple';
        h += '<div class="card stack" style="gap:10px;padding:12px;' + (r.dup || !r.on ? 'opacity:.6' : '') + '">' +
          '<label class="row"><input class="check" type="checkbox" data-act="impOn" data-i="' + i + '"' + (r.on && !r.dup ? ' checked' : '') + (r.dup ? ' disabled' : '') + '>' +
          '<span style="flex:1"><b>' + esc(r.name || '(no name)') + '</b><br><span class="small muted">' + esc(r.phone ? N.displayPhone(r.phone) : 'no number') + (r.phoneCount > 1 ? ' · mobile (of ' + r.phoneCount + ')' : '') + '</span></span>' +
          (r.dup ? '<span class="tiny" style="color:var(--warn-ink)">Already on list</span>' : '') + '</label>';
        if (r.phone && N.phoneKey(r.phone).length < 10) h += '<div class="tiny" style="color:var(--warn-ink)">This number looks incomplete \u2013 fix it after adding (Edit details).</div>';
        if (r.on && !r.dup) {
          h += '<div class="row"><div class="toggle-pair" style="flex:1"><button data-act="impType" data-i="' + i + '" data-v="couple" aria-pressed="' + couple + '">Couple · 2</button>' +
            '<button data-act="impType" data-i="' + i + '" data-v="family" aria-pressed="' + !couple + '">Family</button></div>' +
            (couple ? '' : '<div class="stepper"><button data-act="impDec" data-i="' + i + '" aria-label="Fewer">−</button><output>' + r.invited + '</output><button data-act="impInc" data-i="' + i + '" aria-label="More">+</button></div>') + '</div>';
        }
        h += '</div>';
      });
      h += '<button class="btn primary" data-act="impAdd"' + (n && !H.busy ? '' : ' disabled') + '>Add ' + n + ' guest' + (n === 1 ? '' : 's') + '</button>' +
        '<p class="small muted">Nothing is sent until you tap Send invite on the guest list.</p>';
    }
    return h + '</div>';
  }

  function rsvpView(o) {
    var g = guest(o.id);
    var cur = g.status === 'attending' ? slotById(g.slotId) : null;
    var sub = typeLine(g) + (cur ? ' · currently ' + comingText(g) + ' at ' + N.startWithSuffix(cur) : ' · ' + STATUS_TEXT[g.status]);
    if (o.saved) {
      var text = o.answer === 'declined' ? MSG.cancelled(ev(), g) : MSG.booked(ev(), g, slotById(g.slotId), o.moved);
      return overlayHead('Saved', g.name) + '<div class="pad stack"><div class="card good">' +
        esc(o.answer === 'declined' ? g.name + ' is marked as can’t attend. Their seats are free again.' : g.name + ' is booked: ' + comingText(g) + ' at ' + slotById(g.slotId).label + '.') + '</div>' +
        (o.notify && g.phone ? '<div class="bubble"><div class="text">' + esc(text) + '</div></div>' + sendLink(g.phone, text, '', '', 'Send this on WhatsApp', 'primary') : '') +
        '<button class="btn ghost" data-act="close">Done</button></div>';
    }
    var h = overlayHead('RSVP for ' + g.name, sub) + '<div class="pad stack">';
    if (g.commentStatus === 'open') h += '<div class="card warn small"><b>Their request:</b> “' + esc(g.comment) + '”</div>';
    h += '<div class="seg"><button data-act="rAns" data-v="attending" aria-pressed="' + (o.answer === 'attending') + '">Attending</button>' +
      '<button data-act="rAns" data-v="declined" aria-pressed="' + (o.answer === 'declined') + '">Can’t attend</button></div>';
    if (o.answer === 'declined') {
      h += '<div class="card small">' + (cur ? 'This removes them from the Roster and frees <b>' + esc(g.coming) + ' seat' + (g.coming === '1' ? '' : 's') + '</b> in the ' + esc(cur.label) + ' slot. ' : '') +
        'They stay on the guest list as “Can’t attend” and can still re-book from their link if plans change.</div>';
    } else {
      var inv = Number(g.invited), opts = '';
      for (var i = inv; i >= 1; i--) {
        var lbl = g.type === 'couple' ? (i === 2 ? 'Both (2)' : 'One of them (1)') : (i === inv ? 'All ' + inv : i + ' of ' + inv);
        opts += '<option value="' + i + '"' + (i === o.coming ? ' selected' : '') + '>' + lbl + '</option>';
      }
      h += '<label class="field">How many are coming?<select data-act="rComing">' + opts + '</select></label><div class="label" style="margin-top:4px">Time slot</div><div class="stack" role="radiogroup" style="gap:8px">';
      H.data.slots.forEach(function (sl) {
        var mine = g.status === 'attending' && g.slotId === sl.id;
        var after = sl.booked - (mine ? Number(g.coming) : 0) + o.coming;
        var over = after > sl.capacity;
        h += '<button class="slot" role="radio" data-act="rSlot" data-v="' + sl.id + '" aria-checked="' + (o.sel === sl.id) + '"><span class="top"><b>' + esc(sl.label) + '</b>' +
          '<span class="status" style="' + (over ? 'color:var(--red)' : '') + '">' + (mine ? 'Current · ' : 'Becomes ') + after + ' / ' + sl.capacity + (over ? ' · over' : '') + '</span></span></button>';
      });
      h += '</div>';
      var s = slotById(o.sel);
      if (s) {
        var mineSel = g.status === 'attending' && g.slotId === s.id;
        var afterSel = s.booked - (mineSel ? Number(g.coming) : 0) + o.coming;
        if (afterSel > s.capacity) h += '<div class="card danger small">This puts ' + esc(s.label) + ' at ' + afterSel + ' of ' + s.capacity + '. That’s allowed for hosts – just confirming you’re OK with the extra people.</div>';
      }
    }
    if (g.commentStatus === 'open') h += '<label class="row small"><input class="check" type="checkbox" data-act="rResolve"' + (o.resolve ? ' checked' : '') + '> Mark their request as done</label>';
    if (g.phone) h += '<label class="row small"><input class="check" type="checkbox" data-act="rNotify"' + (o.notify ? ' checked' : '') + '> Prepare a WhatsApp message to ' + esc(g.name) + ' after saving</label>';
    var ok = o.answer === 'declined' || o.sel;
    var label = o.answer === 'declined' ? 'Mark as can’t attend' : !o.sel ? 'Pick a slot' : 'Save – ' + slotById(o.sel).label;
    h += '<button class="btn primary" data-act="rSave"' + (ok && !H.busy ? '' : ' disabled') + '>' + esc(label) + '</button>';
    if (g.status === 'attending' || g.status === 'declined') h += '<button class="btn ghost" data-act="rReset">Clear their RSVP (back to no reply)</button>';
    return h + '</div>';
  }

  function remindersView() {
    var att = H.data.guests.filter(function (g) { return g.status === 'attending'; });
    var sent = att.filter(function (g) { return g.reminderSentAt; }).length;
    var h = overlayHead('Evening-before reminders', sent + ' of ' + att.length + ' sent') + '<div class="pad stack">' +
      '<p class="small muted">Tap Send for each guest. WhatsApp opens with their own time filled in – press send, then come back here. Ticked guests are done.</p>';
    H.data.slots.forEach(function (sl) {
      var list = att.filter(function (g) { return g.slotId === sl.id; });
      if (!list.length) return;
      h += '<div class="card stack" style="gap:0;padding:8px 14px"><div class="row" style="justify-content:space-between;padding:6px 0"><b>' + esc(sl.label) + '</b><span class="small muted">' + list.length + ' guests</span></div>';
      list.forEach(function (g) {
        var done = !!g.reminderSentAt;
        h += '<div class="person"><span>' + (done ? '✓ ' : '') + esc(g.name) + ' <span class="small muted">· ' + esc(comingText(g)) + '</span></span>' +
          (g.phone ? sendLink(g.phone, MSG.reminder(ev(), g, sl), 'sentReminder', g.id, done ? 'Send again' : 'Send', 'sm' + (done ? '' : ' primary')) : '<span class="tiny muted">no number</span>') + '</div>';
      });
      h += '</div>';
    });
    if (!att.length) h += '<div class="card muted">No one is booked yet.</div>';
    return h + '</div>';
  }

  /* ---------------- actions ---------------- */
  function newForm() { return { name: '', phone: '', type: 'couple', invited: 4, notes: '' }; }
  function readGuestForm() {
    var f = document.getElementById('guestForm');
    if (!f) return;
    H.o.form.name = f.elements.name.value; H.o.form.phone = f.elements.phone.value; H.o.form.notes = f.elements.notes.value;
  }
  function openRsvp(id) {
    var g = guest(id);
    openOverlay({ type: 'rsvp', id: id, answer: g.status === 'declined' ? 'declined' : 'attending',
      coming: g.status === 'attending' ? Number(g.coming) : Number(g.invited), sel: g.status === 'attending' ? g.slotId : null,
      notify: true, resolve: true, saved: false, reqId: N.newId() });
  }
  function downloadCsv() {
    var rows = [['Slot', 'Guest', 'Coming', 'Invited', 'Type', 'WhatsApp', 'Comment', 'Notes']];
    H.data.slots.forEach(function (sl) {
      H.data.guests.filter(function (g) { return g.status === 'attending' && g.slotId === sl.id; }).forEach(function (g) {
        rows.push([sl.label, g.name, g.coming, g.invited, g.type, g.phone, g.comment, g.notes]);
      });
    });
    var csv = rows.map(function (r) { return r.map(function (v) { return '"' + String(v || '').replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = 'niyaz-roster.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }
  function markInBackground(action, id) {
    N.api({ action: action, pin: H.pin, id: id }).then(function (r) {
      if (r.ok && r.guests) { H.data = r; render(); if (H.o) renderOverlay(); }
    });
  }

  function onClick(e) {
    var t = e.target.closest('[data-act]');
    if (!t || t.disabled) return;
    var act = t.getAttribute('data-act'), v = t.getAttribute('data-v'), id = t.getAttribute('data-id');
    var i = Number(t.getAttribute('data-i'));
    var o = H.o;
    if (H.busy && !SAFE_WHILE_BUSY[act]) { e.preventDefault(); return; }
    switch (act) {
      case 'refresh': refresh(true); break;
      case 'insertVar': {
        var ta = root.querySelector('textarea[data-tpl="' + t.getAttribute('data-target') + '"]');
        var st0 = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length, en0 = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : st0;
        ta.value = ta.value.slice(0, st0) + v + ta.value.slice(en0);
        ta.focus(); ta.setSelectionRange(st0 + v.length, st0 + v.length);
        onTemplateInput(ta);
        break;
      }
      case 'resetTpl': {
        var tr = root.querySelector('textarea[data-tpl="' + v + '"]');
        tr.value = H.data.defaultMessages[v]; onTemplateInput(tr);
        N.toast('Default wording restored \u2013 tap Save messages to keep it');
        break;
      }
      case 'updatesToggle': H.updatesOpen = !document.getElementById('updates').open; break;
      case 'sharePic': sharePicture(guest(id)); break;
      case 'tab': H.tab = v; render(); window.scrollTo(0, 0); break;
      case 'lock': forgetPin(); H.data = null; showLogin(); break;
      case 'filter': H.filter = v; render(); break;
      case 'close': closeOverlay(); render(); break;
      case 'print': window.print(); break;
      case 'csv': downloadCsv(); break;
      case 'reminders': openOverlay({ type: 'reminders' }); break;
      case 'resolve': call('resolveComment', { id: id }).then(function (r) { if (r.ok) { render(); N.toast('Request marked done'); } else N.toast(N.errorText(r)); }); break;
      case 'rsvp': openRsvp(id); break;
      case 'addGuest': openOverlay({ type: 'guestForm', id: null, form: newForm(), reqId: N.newId() }); break;
      case 'import': openOverlay({ type: 'import', mode: 'file', rows: [], pasteText: '', reqId: N.newId() }); break;
      case 'editGuest': {
        var g0 = guest(id);
        openOverlay({ type: 'guestForm', id: id, form: { name: g0.name, phone: N.displayPhone(g0.phone), type: g0.type, invited: Number(g0.invited), notes: g0.notes }, reqId: N.newId() });
        break;
      }
      case 'sentInvite': markInBackground('markInvited', id); break;
      case 'sentReminder': markInBackground('markReminder', id); break;
      case 'copyInvite': {
        var gc = guest(id);
        N.copyText(MSG.invite(ev(), gc)).then(function (ok) {
          N.toast(ok ? 'Invitation copied – paste it in WhatsApp' : 'Could not copy');
          if (ok && gc.status === 'not_invited') markInBackground('markInvited', id);
        });
        break;
      }
      case 'otherNumber': {
        var go = guest(id);
        var num = window.prompt('Send ' + go.name + '’s invitation to which WhatsApp number?\n(Their saved number stays the same.)', '');
        if (num === null) break;
        var p = N.normalizePhone(num);
        if (p.replace(/\D/g, '').length < 8) { N.toast('That number looks too short'); break; }
        window.open(N.whatsappUrl(p, MSG.invite(ev(), go)), '_blank', 'noopener');
        if (go.status === 'not_invited') markInBackground('markInvited', id);
        break;
      }
      /* guest form */
      case 'type': readGuestForm(); o.form.type = v; renderOverlay(); break;
      case 'invInc': readGuestForm(); o.form.invited = Math.min(o.form.invited + 1, 50); renderOverlay(); break;
      case 'invDec': readGuestForm(); o.form.invited = Math.max(o.form.invited - 1, 1); renderOverlay(); break;
      case 'removeGuest': {
        var gr = guest(o.id);
        if (!window.confirm('Remove ' + gr.name + ' from the guest list? Their link will stop working.')) break;
        call('deleteGuest', { id: o.id }).then(function (r) { if (r.ok) { closeOverlay(); render(); N.toast('Guest removed'); } else N.toast(N.errorText(r)); });
        break;
      }
      /* import */
      case 'impMode': o.mode = v; renderOverlay(); break;
      case 'readPaste': setImportRows(N.parsePasted(o.pasteText)); break;
      case 'impType': o.rows[i].type = v; renderOverlay(); break;
      case 'impInc': o.rows[i].invited = Math.min(o.rows[i].invited + 1, 50); renderOverlay(); break;
      case 'impDec': o.rows[i].invited = Math.max(o.rows[i].invited - 1, 1); renderOverlay(); break;
      case 'impAdd': {
        var list = o.rows.filter(function (r) { return r.on && !r.dup; }).map(function (r) { return { name: r.name, phone: r.phone, type: r.type, invited: r.type === 'couple' ? 2 : r.invited }; });
        renderOverlay();
        call('addGuests', { guests: list, requestId: o.reqId }).then(function (r) {
          if (!r.ok) { N.toast(N.errorText(r)); renderOverlay(); return; }
          closeOverlay(); H.tab = 'guests'; H.filter = 'not_invited'; render();
          N.toast('Added ' + r.added.length + (r.skipped.length ? ', skipped ' + r.skipped.length : ''));
        });
        break;
      }
      /* rsvp */
      case 'rAns': o.answer = v; renderOverlay(); break;
      case 'rSlot': o.sel = v; renderOverlay(); break;
      case 'rSave': {
        var gs = guest(o.id);
        o.moved = gs.status === 'attending' && o.answer === 'attending' && gs.slotId !== o.sel;
        var req = o.answer === 'declined' ? { id: o.id, answer: 'declined' } : { id: o.id, answer: 'attending', coming: o.coming, slotId: o.sel, resolveComment: o.resolve };
        req.requestId = o.reqId + ':' + o.answer + ':' + (o.sel || '') + ':' + o.coming;
        renderOverlay();
        call('setRsvp', req).then(function (r) {
          if (!r.ok) { N.toast(N.errorText(r)); renderOverlay(); return; }
          if (o.answer === 'declined' && o.resolve && guest(o.id).commentStatus === 'open') {
            call('resolveComment', { id: o.id }).then(function () { o.saved = true; renderOverlay(); render(); });
          } else { o.saved = true; renderOverlay(); render(); }
        });
        break;
      }
      case 'rReset':
        if (!window.confirm('Clear this RSVP? Their seats are freed and they show as not replied.')) break;
        call('setRsvp', { id: o.id, answer: 'reset' }).then(function (r) { if (r.ok) { closeOverlay(); render(); N.toast('RSVP cleared'); } else N.toast(N.errorText(r)); });
        break;
    }
  }

  function setImportRows(parsed) {
    var phones = {}, names = {};
    H.data.guests.forEach(function (g) { if (g.phone) phones[N.phoneKey(g.phone)] = true; names[N.nameKey(g.name)] = N.phoneKey(g.phone); });
    H.o.rows = parsed.map(function (c) {
      var pk = N.phoneKey(c.phone), nk = N.nameKey(c.name);
      var dup = !!(pk && phones[pk]) || (nk in names && (!pk || !names[nk] || names[nk] === pk));
      if (pk) phones[pk] = true;
      names[nk] = pk;
      return { name: c.name, phone: c.phone, phoneCount: c.phoneCount, on: !!c.name && !dup, dup: dup, type: 'couple', invited: 4 };
    });
    if (!H.o.rows.length) N.toast('No contacts found');
    renderOverlay();
  }

  function onChange(e) {
    var t = e.target, act = t.getAttribute('data-act'), o = H.o;
    if (t.form && t.form.id === 'setup' && /^(startTime|endTime|slotMinutes|slotGap)$/.test(t.name)) updateSlotPreview(t.form);
    if (act === 'vcf' && t.files && t.files[0]) {
      var reader = new FileReader();
      reader.onload = function () { setImportRows(N.parseVcf(String(reader.result))); };
      reader.readAsText(t.files[0]);
    } else if (act === 'impOn') { o.rows[Number(t.getAttribute('data-i'))].on = t.checked; renderOverlay(); }
    else if (act === 'rComing') { o.coming = Number(t.value); renderOverlay(); }
    else if (act === 'rResolve') { o.resolve = t.checked; }
    else if (act === 'rNotify') { o.notify = t.checked; }
  }
  function onInput(e) {
    var t = e.target, act = t.getAttribute('data-act');
    if (act === 'search') {
      H.search = t.value;
      var pos = t.selectionStart; render();
      var s = root.querySelector('[data-act=search]'); s.focus(); try { s.setSelectionRange(pos, pos); } catch (err) { /* ignore */ }
    } else if (act === 'pasteText') H.o.pasteText = t.value;
    else if (t.hasAttribute && t.hasAttribute('data-tpl')) onTemplateInput(t);
    else if (t.form && t.form.id === 'setup' && /^(startTime|endTime|slotMinutes|slotGap)$/.test(t.name)) updateSlotPreview(t.form);
    else if (t.form && t.form.id === 'guestForm' && t.name === 'name') {
      H.o.form.name = t.value;
      var txt = ov.querySelector('.bubble .text');
      if (txt) txt.textContent = MSG.invite(ev(), { name: t.value.trim() || '[Guest name(s)]', token: 'personal-link' }).replace(/\?i=personal-link/, '?i=…');
    }
  }
  function onSubmit(e) {
    var f = e.target;
    if (H.busy && f.id !== 'login') { e.preventDefault(); return; }
    if (f.id === 'guestForm') {
      e.preventDefault(); readGuestForm();
      var o = H.o, fm = o.form;
      var payload = { name: fm.name, phone: fm.phone, type: fm.type, invited: fm.type === 'couple' ? 2 : fm.invited, notes: fm.notes };
      payload.requestId = o.reqId;
      var p = o.id ? call('updateGuest', Object.assign({ id: o.id }, payload)) : call('addGuests', { guests: [payload], requestId: o.reqId });
      renderOverlay();
      p.then(function (r) {
        if (!r.ok) { N.toast(N.errorText(r)); renderOverlay(); return; }
        if (o.id) { closeOverlay(); render(); N.toast('Saved'); return; }
        if (!r.added.length) { N.toast(r.skipped[0] ? r.skipped[0].reason : 'Not added'); renderOverlay(); return; }
        o.saved = r.added[0]; renderOverlay(); render(); ov.scrollTop = 0;
      });
    } else if (f.id === 'setup') {
      e.preventDefault();
      var s = {}, slots = [];
      ['eventName', 'venueName', 'eventDate', 'startTime', 'endTime', 'slotMinutes', 'slotGap', 'defaultCapacity', 'hostNames', 'address', 'lockDate', 'alertEmails'].forEach(function (k) { s[k] = f.elements[k].value; });
      s.registrationOpen = f.elements.registrationOpen.checked ? 'yes' : 'no';
      H.data.slots.forEach(function (sl) { slots.push({ id: sl.id, capacity: f.elements['cap_' + sl.id].value.trim() }); });
      var btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
      call('saveSettings', { settings: s, slots: slots }).then(function (r) {
        if (r.ok) { render(); N.toast('Event saved'); } else { btn.disabled = false; btn.textContent = 'Save event'; N.toast(N.errorText(r)); }
      });
    } else if (f.id === 'messages') {
      e.preventDefault();
      var msgs = {}, blocked = false;
      TEMPLATE_INFO.forEach(function (ti) {
        msgs[ti[0]] = f.elements[ti[0]].value;
        if (templateProblems(ti[0], msgs[ti[0]]).some(function (p) { return p.level === 'error'; })) blocked = true;
      });
      if (blocked) { N.toast('The invitation must include {link}'); return; }
      var mb = f.querySelector('button[type=submit]'); mb.textContent = 'Saving\u2026';
      call('saveSettings', { settings: msgs }).then(function (r) {
        if (r.ok) { render(); N.toast('Messages saved'); } else { mb.textContent = 'Save messages'; N.toast(N.errorText(r)); }
      });
    }
  }

  function syncBar() {
    var t = H.lastSync ? new Date(H.lastSync) : null;
    var label = t ? 'Updated ' + t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    return '<div class="syncbar noprint"><span id="synctime">' + esc(label) + '</span><button data-act="refresh">Refresh</button></div>';
  }
  function isTyping() {
    var a = document.activeElement;
    return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox';
  }
  function fingerprint(d) { return JSON.stringify([d.guests, d.slots, d.settings, d.updates && d.updates[0]]); }
  // Quietly fetch the latest data; re-draw only when something changed and only where it won't disturb the host.
  function refresh(manual) {
    if (!H.data || (H.busy && !manual) || (document.hidden && !manual)) return Promise.resolve();
    var before = fingerprint(H.data);
    var sig = function (u) { return u ? [u.time, u.guestId, u.action, u.details, u.by].join('|') : ''; };
    var prevTop = sig(H.data.updates[0]);
    return N.api({ action: 'dashboard', pin: H.pin }).then(function (r) {
      if (!r.ok) { if (manual) N.toast(N.errorText(r)); return; }
      if (H.busy) return;
      var fromGuests = 0;
      for (var i = 0; i < r.updates.length && sig(r.updates[i]) !== prevTop; i++) if (r.updates[i].by === 'guest' && r.updates[i].action !== 'comment') fromGuests++;
      H.data = r; H.lastSync = Date.now(); N.setTemplates(r.settings);
      var changed = fingerprint(r) !== before;
      if (changed && !H.o && !isTyping() && H.tab !== 'setup' && H.tab !== 'messages') render();
      else if (changed && H.o && H.o.type === 'reminders') renderOverlay();
      var st = document.getElementById('synctime');
      if (st) st.textContent = 'Updated ' + new Date(H.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (fromGuests) N.toast(fromGuests + ' new update' + (fromGuests === 1 ? '' : 's') + ' from guests');
      else if (manual) N.toast(changed ? 'Updated' : 'Already up to date');
    });
  }
  setInterval(function () { refresh(false); }, Math.max(2, Number(CFG.refreshSeconds) || 20) * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(false); });
  window.addEventListener('focus', function () { refresh(false); });

  // Picture sharing (iPhone share sheet): sends invite.png as a real photo with the message.
  function loadShareFile() {
    if (!navigator.canShare || !window.File) return;
    fetch('invite.png').then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
      if (!b) return;
      var f = new File([b], 'Niyaz-invitation.png', { type: 'image/png' });
      try { if (navigator.canShare({ files: [f] })) { H.shareFile = f; if (H.data) render(); } } catch (e) { /* not supported */ }
    }).catch(function () { /* offline */ });
  }
  function sharePicture(g) {
    if (!H.shareFile) return;
    var text = MSG.invite(ev(), g);
    N.copyText(text);
    navigator.share({ files: [H.shareFile], text: text }).then(function () {
      if (g.status === 'not_invited') markInBackground('markInvited', g.id);
    }, function () { /* cancelled */ });
  }

  // Checks that index.html's og:image points at this site, so WhatsApp can show the picture.
  function checkPreview() {
    var base = (CFG.siteUrl ? CFG.siteUrl.replace(/\/?$/, '/') : location.origin + location.pathname.replace(/[^/]*$/, ''));
    var want = base + 'invite.png';
    fetch(base + 'index.html', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (html) {
      var m = /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html) || /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i.exec(html);
      var got = m ? m[1] : '';
      if (!got) H.previewIssue = 'index.html has no og:image line.';
      else if (got !== want) H.previewIssue = 'In index.html the og:image line says ' + got + ' but it must be ' + want + ' (SETUP.md step 4.2). Until then WhatsApp shows the message without the picture.';
      else H.previewIssue = '';
      if (H.data && H.tab === 'guests' && !H.o && !isTyping()) render();
    }).catch(function () { /* ignore */ });
  }
  loadShareFile();
  checkPreview();

  [root, ov].forEach(function (el) {
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('input', onInput);
    el.addEventListener('submit', onSubmit);
  });

  if (H.pin) {
    call('dashboard').then(function (r) { if (r.ok) render(); else if (r.error === 'network' || r.error === 'not_configured') showLogin(N.errorText(r)); });
  } else showLogin();
})();
