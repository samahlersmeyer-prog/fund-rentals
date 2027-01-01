// Leased homes have no house number in the public listings.json; the server remembers it. node tests/listings.test.js
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const props = {};
let feed = [];
const ctx = vm.createContext({ console,
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ properties: feed }) }) },
});
vm.runInContext(fs.readFileSync(__dirname + '/../owner-dashboard/Code.gs', 'utf8') +
  '\n;leaseEndsByUnit_ = () => ({}); readOwnerTeam_ = () => []; this.read = () => readListings_({});', ctx);
const home = (number) => [{ id: 'elm', name: 'Elm Ave', street: 'Elm Ave', number, status: 'leased' }];
const address = () => { const r = ctx.read(); assert.ok(!r.error, r.error); return r.units[0].address; };

feed = home(undefined); assert.strictEqual(address(), 'Elm Ave', 'never seen: street only');
feed = home('100'); assert.strictEqual(address(), '100 Elm Ave', 'shown in the file');
feed = home(undefined); assert.strictEqual(address(), '100 Elm Ave', 'remembered once it leaves the file');
assert.strictEqual(ctx.read().units[0].name, '100 Elm Ave', 'label too');
feed = home('102'); address(); feed = home(''); assert.strictEqual(address(), '102 Elm Ave', 'a corrected number wins');
props.HOUSE_NUMBERS = 'broken'; assert.strictEqual(address(), 'Elm Ave', 'a bad saved value never breaks the dashboard');
console.log('listings tests passed');
