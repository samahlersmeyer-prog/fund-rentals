// The on-the-market read: tax follows assessed value, and a sheriff sale is never an Offer. Run: node tests/market.test.js
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const ctx = vm.createContext({ console: console, Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) }, Session: { getScriptTimeZone: () => "" },  PropertiesService: { getScriptProperties: () => ({ getProperty: () => "" }) } });
vm.runInContext(fs.readFileSync(__dirname + "/../owner-dashboard/Code.gs", "utf8") + "\nthis.api = { marketRead_, marketMerge_, MARKET_HEAD, CONFIG };", ctx);
const { marketRead_, marketMerge_, MARKET_HEAD, CONFIG } = ctx.api;
const rental = Object.assign({}, CONFIG.RENTAL, { RESERVES: 0.08, INSURANCE: 113 });
const c = { comps: [], own: [{ zip: "46819", beds: 2, rent: 1325 }, { zip: "46819", beds: 2, rent: 1325 }], zipRents: {}, rental: rental, today: "2026-12-22", tenYearsAgo: "2016-12-22" };
const home = (x) => Object.assign({ zip: "46819", type: "Single Family", price: 109900, firstPrice: 109900, sqft: 888, beds: 2, baths: 1, dom: 10, source: "RentCast", remarks: "", notes: "", history: "" }, x);

// Tax is 2.25% of the assessed value, so a higher assessment costs exactly that much a month.
const blank = marketRead_(home(), c), low = marketRead_(home({ assessed: 60000 }), c), high = marketRead_(home({ assessed: 180000 }), c);
assert.ok(Math.abs(low.rental.cashFlow - high.rental.cashFlow - 120000 * 0.0225 / 12) <= 1);
assert.ok(low.rental.max > blank.rental.max && blank.rental.max > high.rental.max);
// No assessed value yet: the asking price stands in.
assert.strictEqual(blank.rental.cashFlow, marketRead_(home({ assessed: 109900 }), c).rental.cashFlow);

// A sheriff sale is judged on the likely bid and never says Offer, with or without one.
const s = marketRead_(home({ source: "Sheriff sale", price: 40000, likelyBid: 122000 }), c);
assert.strictEqual(s.verdict, "Sheriff sale"); assert.strictEqual(s.open, null); // you bid, you don't open
assert.strictEqual(s.rental.cashFlow, marketRead_(home({ price: 122000 }), c).rental.cashFlow);
assert.strictEqual(marketRead_(home({ source: "Sheriff sale", price: 40000 }), c).verdict, "Sheriff sale");
assert.strictEqual(marketRead_(home({ price: 40000 }), c).verdict, "Offer");

// A new scan keeps the assessed value and likely bid.
const old = MARKET_HEAD.map(() => ""); old[0] = "a"; old[1] = "1 Oak St, Fort Wayne, IN"; old[2] = "46819"; old[MARKET_HEAD.indexOf("Assessed")] = 99000; old[MARKET_HEAD.indexOf("Likely bid")] = 5;
const row = marketMerge_([old], [{ id: "a", formattedAddress: "1 Oak St, Fort Wayne, IN", zipCode: "46819", price: 1 }], "2026-12-22")[0];
assert.strictEqual(row[MARKET_HEAD.indexOf("Assessed")], 99000); assert.strictEqual(row[MARKET_HEAD.indexOf("Likely bid")], 5);
console.log("market tests passed");
