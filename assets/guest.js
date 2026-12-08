/* Guest page: opened from the personal link  …/?i=TOKEN */
(function () {
  'use strict';
  var N = window.Niyaz, esc = N.esc;
  var root = document.getElementById('app');
  var token = new URLSearchParams(location.search).get('i') || '';
  var S = { data: null, screen: 'answer', answer: null, partial: 1, sel: null, comment: '', busy: false };

  var ORNAMENT = '<svg width="120" height="14" viewBox="0 0 120 14" aria-hidden="true"><line x1="0" y1="7" x2="48" y2="7" stroke="#D4AE6A"/><path d="M60 1 L66 7 L60 13 L54 7 Z" fill="none" stroke="#D4AE6A" stroke-width="1.5"/><circle cx="60" cy="7" r="1.6" fill="#D4AE6A"/><line x1="72" y1="7" x2="120" y2="7" stroke="#D4AE6A"/></svg>';

  function header(ev, name) {
    return '<header class="welcome">' + ORNAMENT +
      (name ? '<div class="hello">Salam, ' + esc(name) + '</div>' : '') +
      '<div class="lead">You are warmly invited to</div>' +
      '<h1>' + esc(ev ? ev.name : 'Imam Jaffer Us Sadiq (AS) Niyaz') + '</h1>' +
      '<div class="venue">at ' + esc(ev ? ev.venue : 'Lokhandwala Residence') + '</div>' +
      (ev ? '<div class="rule"></div><div class="when">' + esc(ev.dateLabel) + '<br>' + esc(ev.timeLabel) + '</div>' +
        '<div class="host">Hosted by ' + esc(ev.hostNames) + '<br>' + esc(ev.address) + '</div>' : '') +
      '</header>';
  }

  function g() { return S.data.guest; }
  function isCouple() { return g().type === 'couple'; }
  function coming() {
    if (S.answer === 'all') return g().invited;
    if (S.answer === 'some') return isCouple() ? 1 : S.partial;
    return 0;
  }
  function comingLine(n, invited, couple) {
    if (couple) return n >= 2 ? 'Both of you are coming' : 'One of you is coming';
    return n >= invited ? 'All ' + invited + ' of you are coming' : n + ' of ' + invited + ' coming';
  }

  function options() {
    if (isCouple()) return [['all', 'Yes, both of us will attend'], ['some', 'Only one of us will be able to attend'], ['none', 'Regretfully, we won’t be able to attend']];
    var list = [['all', 'Yes, all of us will attend'], ['none', 'Regretfully, none of us will be able to attend']];
    if (g().invited > 1) list.push(['some', 'Some of us will attend']);
    return list;
  }

  function render() {
    var d = S.data;
    var html = header(d.event, d.guest.name) + '<div class="pad stack">';
    if (d.locked || !d.open) html += lockedView();
    else if (S.screen === 'answer') html += answerView();
    else if (S.screen === 'pick') html += pickView();
    else if (S.screen === 'done') html += doneView();
    else if (S.screen === 'declined') html += declinedView();
    html += '</div>';
    root.innerHTML = html;
  }

  function invitationBox() {
    return '<div class="card"><div class="label">Your invitation</div><div class="serif" style="font-size:20px;font-weight:600;margin-top:4px">' + esc(g().name) + '</div></div>';
  }

  function answerView() {
    var h = invitationBox() + '<h2 class="serif" style="margin-top:6px">Will you be joining us?</h2><div class="stack" role="radiogroup" aria-label="Your answer">';
    options().forEach(function (o) {
      h += '<button class="choice" role="radio" aria-checked="' + (S.answer === o[0]) + '" data-act="answer" data-v="' + o[0] + '"><span class="dot"></span><span>' + esc(o[1]) + '</span></button>';
    });
    h += '</div>';
    if (S.answer === 'some' && !isCouple()) {
      var opts = '';
      for (var i = 1; i < g().invited; i++) opts += '<option value="' + i + '"' + (i === S.partial ? ' selected' : '') + '>' + i + ' of ' + g().invited + '</option>';
      h += '<label class="field card">How many of you will attend?<select data-act="partial">' + opts + '</select>' +
        '<span class="hint">Seats not needed are released for other guests.</span></label>';
    }
    var label = S.answer === 'none' ? 'Send my reply' : (g().status === 'attending' ? 'Continue' : 'Choose a time slot');
    h += '<button class="btn primary" data-act="next"' + (S.answer ? '' : ' disabled') + '>' + (S.busy ? 'Sending…' : label) + '</button>';
    if (g().status === 'attending') h += '<button class="btn ghost" data-act="toDone">Back to my booking</button>';
    return h;
  }

  function slotState(sl) {
    var c = coming(), own = g().status === 'attending' && g().slotId === sl.id;
    var fits = sl.left >= c || (own && c <= g().coming);
    var used = sl.capacity - sl.left;
    var status = own ? 'Your current slot' : fits ? (sl.left === 1 ? '1 spot left' : sl.left + ' spots left') : (sl.left === 0 ? 'Full' : 'Not enough space for ' + c);
    return { fits: fits, own: own, status: status, pct: Math.min(100, Math.round(used / Math.max(sl.capacity, 1) * 100)) };
  }

  function pickView() {
    var c = coming();
    var h = '<div class="row" style="justify-content:space-between"><h2 class="serif">Pick a time</h2><span class="small muted">' + esc(comingLine(c, g().invited, isCouple())) + '</span></div><div class="stack" role="radiogroup" aria-label="Time slots">';
    S.data.slots.forEach(function (sl) {
      var st = slotState(sl);
      h += '<button class="slot" role="radio" data-act="slot" data-v="' + esc(sl.id) + '" aria-checked="' + (S.sel === sl.id) + '"' + (st.fits ? '' : ' disabled aria-disabled="true"') + '>' +
        '<span class="top"><b>' + esc(sl.label) + '</b><span class="status">' + esc(st.status) + '</span></span>' +
        '<span class="bar"><i style="width:' + st.pct + '%"></i></span></button>';
    });
    h += '</div>' +
      '<label class="field" style="margin-top:6px">Comment or special request (optional)' +
      '<textarea data-act="comment" maxlength="500" placeholder="e.g. Could we come a little earlier? Or: arriving with an elderly parent.">' + esc(S.comment) + '</textarea>' +
      '<span class="hint">The hosts will see this and may adjust your time. You’ll get a WhatsApp message if they do.</span></label>';
    var sel = S.data.slots.filter(function (s) { return s.id === S.sel; })[0];
    h += '<button class="btn primary" data-act="confirm"' + (sel && !S.busy ? '' : ' disabled') + '>' + (S.busy ? 'Saving…' : sel ? 'Confirm ' + esc(sel.label) : 'Select a time') + '</button>' +
      '<button class="btn ghost" data-act="toAnswer">Back</button>';
    return h;
  }

  function bookedSlot() { return S.data.slots.filter(function (s) { return s.id === g().slotId; })[0]; }

  function doneView() {
    var sl = bookedSlot();
    var h = '<div class="card stack" style="gap:4px"><div class="label" style="color:var(--green)">You’re booked</div>' +
      '<div class="serif" style="font-size:28px;font-weight:600">' + esc(sl ? sl.label : '') + '</div>' +
      '<div class="muted">' + esc(comingLine(g().coming, g().invited, isCouple())) + '</div></div>';
    if (g().comment) h += '<div class="card warn"><b>Your note to the hosts</b><div class="small" style="margin-top:4px">“' + esc(g().comment) + '”</div></div>';
    h += '<button class="btn outline" data-act="toPick">Change time slot</button>' +
      '<button class="btn" data-act="toAnswer">Change who’s coming</button>' +
      '<p class="small muted center">We’ll send you a reminder the evening before. Keep this link – it’s your personal page.' +
      (S.data.event.lockDateLabel ? ' Changes can be made until ' + esc(S.data.event.lockDateLabel) + '.' : '') + '</p>';
    return h;
  }

  function declinedView() {
    return '<div class="card"><div class="serif" style="font-size:20px;font-weight:600;margin-bottom:6px">Thank you for letting us know</div>' +
      '<div class="muted">You’ll be missed. If plans change, you can come back to this link and book a time before the event.</div></div>' +
      '<button class="btn primary" data-act="toAnswer">Change my answer</button>';
  }

  function lockedView() {
    var gg = g(), sl = bookedSlot();
    var h = '<div class="card warn">' + (S.data.open ? 'Changes are now closed.' : 'Registration is closed.') + ' If anything has changed, please message ' + esc(S.data.event.hostNames) + ' directly.</div>';
    if (gg.status === 'attending' && sl) {
      h += '<div class="card"><div class="label" style="color:var(--green)">You’re booked</div><div class="serif" style="font-size:28px;font-weight:600">' + esc(sl.label) + '</div><div class="muted">' + esc(comingLine(gg.coming, gg.invited, isCouple())) + '</div></div>';
    } else if (gg.status === 'declined') {
      h += '<div class="card">You let us know you can’t attend. You’ll be missed.</div>';
    }
    return h;
  }

  function setFromGuest() {
    var gg = g();
    if (gg.status === 'attending') {
      S.answer = gg.coming >= gg.invited ? 'all' : 'some';
      S.partial = Math.min(Math.max(gg.coming, 1), Math.max(gg.invited - 1, 1));
      S.sel = gg.slotId; S.screen = 'done';
    } else if (gg.status === 'declined') {
      S.answer = 'none'; S.screen = 'declined';
    } else {
      S.answer = null; S.partial = Math.max(gg.invited - 1, 1); S.screen = 'answer';
    }
    S.comment = gg.comment || '';
  }

  function submit(req) {
    S.busy = true; render();
    req.action = 'respond'; req.token = token; req.requestId = N.newId();
    return N.api(req).then(function (r) {
      S.busy = false;
      if (r.ok) { S.data = r; setFromGuest(); render(); window.scrollTo(0, 0); return; }
      if (r.error === 'full' && r.view) { S.data = r.view; S.sel = null; render(); }
      else if (r.error === 'locked' || r.error === 'closed') { return load(); }
      else render();
      N.toast(N.errorText(r));
    });
  }

  root.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act]');
    if (!t || t.disabled || S.busy) return;
    var act = t.getAttribute('data-act'), v = t.getAttribute('data-v');
    if (act === 'answer') { S.answer = v; render(); }
    else if (act === 'next') {
      if (S.answer === 'none') submit({ answer: 'none' });
      else {
        S.screen = 'pick';
        var cur = bookedSlot();
        S.sel = cur && slotState(cur).fits ? cur.id : null;
        render(); window.scrollTo(0, 0);
      }
    }
    else if (act === 'slot') { S.sel = v; render(); }
    else if (act === 'confirm') submit({ answer: S.answer, coming: coming(), slotId: S.sel, comment: S.comment });
    else if (act === 'toPick') {
      S.answer = g().coming >= g().invited ? 'all' : 'some';
      S.screen = 'pick'; S.sel = g().slotId; render(); window.scrollTo(0, 0);
    }
    else if (act === 'toAnswer') { S.screen = 'answer'; render(); window.scrollTo(0, 0); }
    else if (act === 'toDone') { setFromGuest(); render(); }
  });
  root.addEventListener('change', function (e) {
    if (e.target.getAttribute('data-act') === 'partial') { S.partial = Number(e.target.value); }
  });
  root.addEventListener('input', function (e) {
    if (e.target.getAttribute('data-act') === 'comment') S.comment = e.target.value;
  });

  function load() {
    if (!token) {
      root.innerHTML = header(null, '') + '<div class="pad"><div class="card">Please open the personal link from your WhatsApp invitation to RSVP.</div></div>';
      return Promise.resolve();
    }
    return N.api({ action: 'getInvite', token: token }).then(function (r) {
      if (!r.ok) {
        root.innerHTML = header(null, '') + '<div class="pad"><div class="card">' +
          esc(r.error === 'not_found' ? 'This link doesn’t look right. Please use the link from your invitation message, or contact the hosts.' : N.errorText(r)) + '</div></div>';
        return;
      }
      S.data = r; setFromGuest(); render();
    });
  }
  load();
})();
