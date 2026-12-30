// Runs Code.gs's desk review and "our offer" code against a fake deals sheet. node tests/desk.test.js
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const rows = [['Deal ID', 'GC link key', 'Status', 'Address', 'Asking', 'ARV', 'Hold & close %', 'Target profit', 'Kitchen', 'Notes'],
  ['D1', 'secret', 'New', '1 Test St', 125000, 183000, 11.4, 30000, 3700, 'owners only']];
const sh = {
  getLastRow: () => rows.length, getLastColumn: () => rows[0].length, getMaxColumns: () => 99,
  getRange: (r, c, nr = 1, nc = 1) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => rows[r - 1 + i][c - 1 + j] ?? '')),
    getValue: () => rows[r - 1][c - 1] ?? '',
    setValue: (v) => { rows[r - 1][c - 1] = v; },
    setValues: (vs) => vs.forEach((x, i) => x.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; })),
  }),
};
const mail = []; let mailDown = false;
const ctx = vm.createContext({ console: Object.assign({}, console, { warn() {} }),
  MailApp: { sendEmail: (m) => { if (mailDown) throw new Error('down'); mail.push(m); } },
  ContentService: { MimeType: {}, createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }) },
  Utilities: { formatDate: () => '2026-12-18 14:00' }, Session: { getScriptTimeZone: () => 'UTC' },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
});
vm.runInContext(fs.readFileSync(__dirname + '/../owner-dashboard/Code.gs', 'utf8') +
  '\n;dealsBook_ = () => ({ getSheetByName: (n) => (n === "GC Prices" ? PRICES : FAKE) }); compsFor_ = () => null; verifySession_ = (s) => s || ""; dashCacheClear_ = () => {}; this.T = { dealForGc_, submitDesk, submitBid, doPost, updateDeal: (id, c) => writeDeal_(dealsSheet_(), 2, c), OWNER_EDITABLE };', Object.assign(ctx, { FAKE: sh, PRICES: { getLastRow: () => 3, getRange: () => ({ getValues: () => [['Kitchen', 'Widget', 'each', 12.5, 'note'], ['Paint', 'Custom job', 'job', '', '']] }) } }));
const T = ctx.T, col = (h) => rows[1][rows[0].indexOf(h)];

let d = T.dealForGc_('D1', 'secret');
assert.strictEqual(d.budget.max, 7138, 'no offer yet: runs on asking');
assert.strictEqual(d.notes, undefined, 'owner notes stay private');
T.updateDeal('D1', { offer: 110000, deskAsk: 'Stain old or active? | Looks old | Looks active' });
d = T.dealForGc_('D1', 'secret');
assert.strictEqual(d.offer, 110000);
assert.strictEqual(d.budget.max, 22138, 'runs on our offer');

assert.throws(() => T.submitDesk('D1', 'wrong', { worth: 'Yes' }), /isn't valid/);
assert.throws(() => T.submitDesk('D1', 'secret', { worth: 'hack' }), /Worth a walk/);
T.submitDesk('D1', 'secret', { worth: 'Yes', ask: 'Looks old', rehab: 'Too low', number: 25000, missed: '=HYPERLINK("x")\nwindows' });
assert.strictEqual(col('Desk review'), 'Worth a walk? Yes\nStain old or active? Looks old\nOur rehab guess: Too low, he says $25,000\nAnything missed: =HYPERLINK("x") windows');
assert.strictEqual(col('Desk review at'), '2026-12-18 14:00');
assert.strictEqual(col('Status'), 'Sent to GC');
assert.strictEqual(col('Kitchen'), 3700, 'rehab lines untouched');
assert.ok(!T.OWNER_EDITABLE.includes('deskReview'));
console.log('desk review: all good');

// The GC's price list reaches his page, and the items he picks are saved and read back.
d = T.dealForGc_('D1', 'secret');
assert.deepStrictEqual(JSON.parse(JSON.stringify(d.prices)), [{ line: 'Kitchen', item: 'Widget', unit: 'each', price: 12.5, note: 'note' }, { line: 'Paint', item: 'Custom job', unit: 'job', price: null, note: '' }]);
T.submitBid('D1', 'secret', { kitchen: 38, bidItems: [{ item: 'Widget | odd', qty: 3, price: 12.5 }, { item: 'Custom job', qty: 1, price: null }] });
assert.strictEqual(col('Bid items'), 'Widget odd | 3 | 12.5\nCustom job | 1 | ');
T.submitBid('D1', 'secret', { kitchen: 38 });
assert.deepStrictEqual(JSON.parse(JSON.stringify(T.dealForGc_('D1', 'secret').bidItems)), [{ item: 'Widget odd', qty: 3, price: 12.5 }, { item: 'Custom job', qty: 1, price: null }], 'an older page never wipes them');
assert.ok(T.OWNER_EDITABLE.indexOf('bidItems') < 0);

// His sign-in sees every deal but no owner notes, and each sign-in reaches only its own page.
const ask = (session, action) => T.doPost({ postData: { contents: JSON.stringify({ action, session }) } });
const DAVID = 'david@fortwaynepropertygroup.com', JOE = 'braunrealestatefw@gmail.com';
T.updateDeal('D1', { status: 'New' });
assert.strictEqual(ask(DAVID, 'getGcBids').result.bids[0].status, 'New', 'he sees every deal');
T.updateDeal('D1', { status: 'Sent to GC' });
const list = ask(DAVID, 'getGcBids').result;
assert.strictEqual(list.me, 'David'); assert.strictEqual(list.bids[0].total, 38);
assert.ok(!JSON.stringify(list).includes('owners only'), 'owner notes stay private');
for (const a of ['getDashboardData', 'getRepairs', 'updateDeal']) assert.strictEqual(ask(DAVID, a).ok, false, a);
assert.strictEqual(ask(JOE, 'getGcBids').ok, false);
assert.strictEqual(ask('stranger@example.com', 'getGcBids').notOwner, true);
assert.strictEqual(ask('constructor', 'getGcBids').ok, false);
assert.strictEqual(ask('sam.ahlersmeyer@gmail.com', 'getGcBids').result.owner, true);

// Emails: the contractor is told once per house, the owner when he answers, and a broken email never loses a bid.
mail.length = 0;
const owner = (args) => T.doPost({ postData: { contents: JSON.stringify({ action: 'updateDeal', session: 'sam.ahlersmeyer@gmail.com', args }) } });
rows[1][rows[0].indexOf('GC told')] = '';
mailDown = true;
assert.strictEqual(owner(['D1', { status: 'Sent to GC' }]).ok, true);
assert.strictEqual(col('GC told'), '', 'not marked as told when the email failed');
mailDown = false;
owner(['D1', { status: 'Sent to GC' }]); owner(['D1', { status: 'Sent to GC' }]);
assert.strictEqual(mail.length, 1, 'told once'); assert.strictEqual(mail[0].to, DAVID);
assert.ok(/1 Test St/.test(mail[0].body) && !/secret|owners only/.test(mail[0].body));
const send = (data) => T.doPost({ postData: { contents: JSON.stringify({ action: 'bid.submit', bid: 'D1', k: 'secret', data }) } });
assert.strictEqual(send({ kitchen: 9000, gcNotes: 'roof soon' }).ok, true);
assert.strictEqual(mail[1].to, 'sam.ahlersmeyer@gmail.com'); assert.ok(/\$9,000/.test(mail[1].subject));
assert.ok(/Left blank: .*Roof & Gutters/.test(mail[1].body) && /roof soon/.test(mail[1].body));
mailDown = true; assert.strictEqual(send({ kitchen: 9500 }).ok, true); assert.strictEqual(col('Kitchen'), 9500);
