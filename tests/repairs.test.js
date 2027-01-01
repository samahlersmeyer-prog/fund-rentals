// Runs Code.gs's repair functions against a fake sheet: Joe's take / pass / limit, owner approval, and the tenant form.
// node tests/repairs.test.js
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

function fakeSheet(rows) {
  const sh = {
    rows,
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(...rows.map((r) => r.length)),
    getMaxColumns: () => 20,
    insertColumnsAfter() {},
    setFrozenRows() {},
    appendRow: (r) => rows.push(r.slice()),
    getRange(row, col, nr = 1, nc = 1) {
      if (typeof row === 'string') return { setDataValidation() {}, getValues: () => [], setValues() {} };
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => ((rows[row - 1 + i] || [])[col - 1 + j] ?? ''))),
        getValue: () => (rows[row - 1] || [])[col - 1] ?? '',
        setValue: (v) => { (rows[row - 1] = rows[row - 1] || [])[col - 1] = v; },
        setValues: (vs) => vs.forEach((r, i) => r.forEach((v, j) => { (rows[row - 1 + i] = rows[row - 1 + i] || [])[col - 1 + j] = v; })),
      };
    },
  };
  return sh;
}

const notes = fakeSheet([['Unit ID', 'Unit', 'Note', 'Status', 'Added by', 'Added on', 'Updated'], ['u1', 'Violet', 'Leaky sink', 'Open', 'Quo line', '2026-12-01', '2026-12-01']]);
const tenants = fakeSheet([['Unit ID', 'Unit', 'Tenant', 'Phone'], ['u1', 'Violet', 'Pat Example', '(260) 555-0101']]);
const props = { NOTES_V2: '1' };
const cache = {};
const ss = { getSheetByName: (n) => ({ 'Owner Rental Notes': notes, 'Owner Tenants': tenants })[n] || null, insertSheet: () => fakeSheet([]) };
const stubs = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  SpreadsheetApp: { openById: () => ss, newDataValidation: () => ({ requireValueInList() { return { build() {} }; } }) },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
  Session: { getScriptTimeZone: () => 'UTC' },
  CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ properties: [{ id: 'u1', name: 'Violet', number: '100', street: 'Violet', status: 'leased' }] }) }) },
  console,
};
const ctx = vm.createContext(stubs);
vm.runInContext(fs.readFileSync(__dirname + '/../owner-dashboard/Code.gs', 'utf8') +
  '\n;this.T = { getRepairs, repairHelper, updateRepair, repairRequest_, setEmail: (e) => { REQ_EMAIL_ = e; } };', ctx);
// Stand-ins for the sheet helpers this test doesn't cover.
vm.runInContext('pnl_ = () => SpreadsheetApp.openById(); readTenants_ = () => [{ unitId: "u1", unit: "Violet", name: "Pat Example", phone: "(260) 555-0101" }]; readListings_ = () => ({ units: [{ id: "u1", address: "100 Violet" }] }); readOwnerTeam_ = () => [];', ctx);
const T = ctx.T;
const same = (a, b, msg) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg); // objects from the vm aren't the same realm
const row = 2; // a plain row number is accepted (no fingerprint)

// The note tab gets the new columns, and an old row reads as not sent to Joe.
T.setEmail('braunrealestatefw@gmail.com');
assert.strictEqual(T.getRepairs().repairs.length, 0, 'not sent to Joe yet');
assert.strictEqual(notes.rows[0][7], 'Helper', 'header added');

// Joe can't take what wasn't sent to him; an owner sends it.
assert.throws(() => T.repairHelper(row, 'take'), /isn't with you/);
assert.throws(() => T.repairHelper(row, 'ask'), /Not authorized/);
T.setEmail('sam.ahlersmeyer@gmail.com');
T.repairHelper(row, 'ask');
assert.strictEqual(notes.rows[1][7], 'Asked');

// Joe sees it with the tenant's phone, takes it, and prices it under his limit.
T.setEmail('braunrealestatefw@gmail.com');
const r = T.getRepairs();
assert.strictEqual(r.repairs[0].tenants[0].phone, '(260) 555-0101');
assert.strictEqual(r.limit, 300);
assert.throws(() => T.updateRepair(row, { cost: 100 }), /take it/);
T.repairHelper(row, 'take');
same(T.updateRepair(row, { pro: 'Me', cost: 120, status: 'Scheduled' }), { helper: 'Taking it' });
assert.strictEqual(notes.rows[1][3], 'Scheduled');

// Over $300: saved, flagged, and can't be closed until an owner OKs it.
assert.throws(() => T.updateRepair(row, { cost: '450', status: 'Done' }), /needs to OK/);
assert.strictEqual(notes.rows[1][7], 'Needs OK');
assert.strictEqual(notes.rows[1][11], 450);
assert.throws(() => T.updateRepair(row, { approve: true }), /Only Sam or Jack/);
T.setEmail('sam.ahlersmeyer@gmail.com');
T.updateRepair(row, { approve: true });
assert.strictEqual(notes.rows[1][7], 'Taking it');
T.setEmail('braunrealestatefw@gmail.com');
T.updateRepair(row, { status: 'Done' });
assert.strictEqual(notes.rows[1][3], 'Done');

// Strangers get nothing.
T.setEmail('someone@gmail.com');
assert.throws(() => T.getRepairs(), /Not authorized/);

// Tenant form: unknown phone isn't filed and gets the same answer as a tenant (no lookup of who rents); a lease phone goes to Joe first.
const beforeUnknown = notes.rows.length;
same(T.repairRequest_({ phone: '260-555-9999', text: 'Door sticks' }), { matched: true });
assert.strictEqual(notes.rows.length, beforeUnknown, 'unknown phone not filed');
assert.throws(() => T.repairRequest_({ phone: '555', text: 'Door sticks' }), /area code/);
const before = notes.rows.length;
same(T.repairRequest_({ phone: '2605550101', trade: 'Plumbing', text: '=Toilet runs', enter: 'yes', times: 'after 4' }), { matched: true });
const filed = notes.rows[before];
assert.strictEqual(filed[2], "Pat says: =Toilet runs");
assert.strictEqual(filed[7], 'Asked');
assert.strictEqual(filed[8], 'Plumbing');
assert.match(filed[12], /OK to enter.*after 4/);
same(T.repairRequest_({ phone: '2605550101', text: 'x', website: 'spam' }), { matched: true }, 'bot field');
assert.strictEqual(notes.rows.length, before + 1, 'bot request not filed');
for (let i = 0; i < 4; i++) T.repairRequest_({ phone: '2605550101', text: 'again ' + i });
assert.throws(() => T.repairRequest_({ phone: '2605550101', text: 'sixth' }), /text \(260\)/, 'rate limit');

console.log('repairs tests passed');
