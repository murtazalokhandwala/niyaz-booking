// Runs apps-script/Code.gs unchanged inside a Node VM with in-memory fakes of the
// Google services it uses (SpreadsheetApp, LockService, CacheService, MailApp,
// PropertiesService, Utilities, Session, ContentService).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function createBackend(opts = {}) {
  let nowMs = opts.now ? new Date(opts.now).getTime() : Date.now();
  const mails = [];
  const props = {};
  const cache = {};
  let lockHeld = false;

  class FakeSheet {
    constructor(name) { this.name = name; this.data = []; }
    _width() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
    getDataRange() {
      const self = this;
      return { getValues() { return self.data.length ? self.data.map((r) => { const w = self._width(); const c = r.slice(); while (c.length < w) c.push(''); return c; }) : [['']]; } };
    }
    getRange(row, col, nr = 1, nc = 1) {
      const self = this;
      if (typeof row === 'string') return { setNumberFormat() { return this; } };
      return {
        setValues(vals) {
          if (vals.length !== nr || vals.some((r) => r.length !== nc)) throw new Error('setValues size mismatch');
          for (let i = 0; i < nr; i++) {
            while (self.data.length < row + i) self.data.push([]);
            const r = self.data[row - 1 + i];
            for (let j = 0; j < nc; j++) { while (r.length < col + j) r.push(''); r[col - 1 + j] = vals[i][j]; }
          }
          return this;
        },
        setNumberFormat() { return this; }
      };
    }
    appendRow(vals) { this.data.push(vals.slice()); return this; }
    getLastRow() { return this.data.length; }
    getMaxRows() { return Math.max(1000, this.data.length); }
    clearContents() { this.data = []; return this; }
    deleteRow(r) { this.data.splice(r - 1, 1); return this; }
    setFrozenRows() { return this; }
  }

  const sheets = { Sheet1: new FakeSheet('Sheet1') };
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new FakeSheet(n)),
    getSheets: () => Object.values(sheets),
    deleteSheet: (sh) => { delete sheets[sh.name]; }
  };

  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(nowMs); }
    static now() { return nowMs; }
  }

  function formatDate(d, tz, fmt) {
    const parts = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
      .formatToParts(new RealDate(d.getTime())).forEach((p) => { parts[p.type] = p.value; });
    const hh = parts.hour === '24' ? '00' : parts.hour;
    if (fmt === 'yyyy-MM-dd') return `${parts.year}-${parts.month}-${parts.day}`;
    if (fmt === "yyyy-MM-dd'T'HH:mm:ss") return `${parts.year}-${parts.month}-${parts.day}T${hh}:${parts.minute}:${parts.second}`;
    throw new Error('formatDate fmt not emulated: ' + fmt);
  }

  const context = {
    Date: FakeDate, JSON, Math, String, Number, Object, Array, RegExp, Error, Intl,
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      getUi: () => { throw new Error('no UI in tests'); }
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (lockHeld) return false; lockHeld = true; return true; },
        releaseLock: () => { lockHeld = false; }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (k in cache ? cache[k] : null),
        put: (k, v) => { cache[k] = String(v); },
        remove: (k) => { delete cache[k]; }
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); }
      })
    },
    MailApp: { sendEmail: (m) => { mails.push(m); } },
    Session: { getScriptTimeZone: () => 'America/Toronto' },
    Utilities: {
      formatDate,
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, text) => Array.from(crypto.createHash('sha256').update(text, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b))
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } })
    }
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
  vm.runInContext(code, context, { filename: 'Code.gs' });

  const api = {
    context, sheets, mails, props, cache,
    setNow(iso) { nowMs = new RealDate(iso).getTime(); },
    setup() { context.setupSheet_(); },
    setPin(pin) { context.setHostPin_(pin); },
    // what the website gets back from a POST to the deployed web app
    call(req) { return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(req) } }).getContent()); },
    callRaw(body) { return JSON.parse(context.doPost({ postData: { contents: body } }).getContent()); },
    holdLock() { lockHeld = true; }, releaseLock() { lockHeld = false; },
    table(name) { return sheets[name].data.map((r) => r.slice()); }
  };
  return api;
}

module.exports = { createBackend };
