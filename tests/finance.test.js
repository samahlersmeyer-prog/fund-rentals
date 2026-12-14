// node tests/finance.test.js — checks the dashboard's returns/debt/reserve math against numbers worked by hand.
// Made-up homes only: this repo is public. (The real-data hand check is done outside the repo.)
const assert = require("assert");
const F = require("../dashboard/finance.js");
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol || 0.01), msg + ": got " + a + ", want " + b);
const now = new Date(2026, 10, 24);

// pmt: $100,000 at 7.5% over 240 months is $805.59 (standard amortization table); impliedRate inverts it.
near(F.pmt(100000, 0.075, 240), 805.59, 0.01, "pmt");
near(F.impliedRate(100000, 805.59, 240), 0.075, 0.0001, "impliedRate");
assert.strictEqual(F.impliedRate(100000, 100, 240), null, "payment too small to ever pay off");
assert.strictEqual(F.monthsTo("2045", now), 228);
assert.strictEqual(F.monthsTo("2045-02-18", now), 219);

// "Oak St", 10 months of P&L: income 12,000; costs 5,000 of which loans 3,000 → other 2,000; tax for the year 1,500.
//   NOI = (12,000 − 2,000) × 1.2 − 1,500 = 10,500. Debt service = 3,000/10 × 12 = 3,600. Cash flow 6,900.
//   Value 120,000 → cap 8.75%. DSCR 2.9167. Balance 60,000 → equity 60,000, LTV 50%. Cash in 25,000 → CoC 27.6%.
// "Elm Ave": income 18,000; costs = loans = 12,000; tax 2,400; payment given 1,100/mo at 7%.
//   NOI = 18,000 × 1.2 − 2,400 = 19,200. DS 13,200. Cash flow 6,000. Value 200,000 → cap 9.6%. DSCR 1.4545.
const props = { names: ["Oak St", "Elm Ave", "Sold Ln", "General Business"], income: [12000, 18000, 4000, 900], costs: [5000, 12000, 100, 9000],
  loans: [3000, 12000, 0, 0], taxes: [1500, 2400, 0, 0] };
const hold = { rows: [
  { name: "Oak St", units: ["oak"], value: 120000, valueAsOf: "2025-09-05", balance: 60000, balanceAsOf: "2025-09-05", rate: null, payment: null, maturity: "2050", cashIn: 25000 },
  { name: "Elm Ave", units: ["elm"], value: 200000, valueAsOf: "2026-10-01", balance: 150000, balanceAsOf: "2026-10-01", rate: 0.07, payment: 1100, maturity: "2045", cashIn: null },
] };
const R = F.returns(props, hold, 10, 0, now);
const O = R.homes[0], E = R.homes[1];
near(O.noi, 10500, 0.01, "Oak NOI");
near(O.debtService, 3600, 0.01, "Oak debt service");
near(O.cashFlow, 6900, 0.01, "Oak cash flow");
near(O.cap, 0.0875, 0.00001, "Oak cap");
near(O.dscr, 2.91667, 0.0001, "Oak DSCR");
near(O.equity, 60000, 0.01, "Oak equity");
near(O.ltv, 0.5, 0.00001, "Oak LTV");
near(O.coc, 0.276, 0.00001, "Oak CoC");
assert.ok(O.rateEst && O.rate > 0.03 && O.rate < 0.035, "Oak rate is estimated from its payment: " + O.rate);
assert.ok(O.flags.some((f) => /value is \d+ months old/.test(f)), "stale value flagged");
near(E.noi, 19200, 0.01, "Elm NOI");
near(E.cashFlow, 6000, 0.01, "Elm cash flow");
near(E.cap, 0.096, 0.00001, "Elm cap");
near(E.dscr, 1.45455, 0.0001, "Elm DSCR");
assert.strictEqual(E.coc, null, "no cash in → no cash-on-cash");
assert.ok(E.flags.indexOf("cash in") >= 0, "missing cash in flagged");
assert.deepStrictEqual(R.unmatched, ["Sold Ln"], "P&L homes with rent but no Owner Properties row are listed");
// Portfolio: NOI 29,700 on 320,000 → cap 9.28%; owed 210,000 → LTV 65.6%; CoC only over homes with cash in.
near(R.total.noi, 29700, 0.01, "total NOI");
near(R.total.cap, 0.0928125, 0.000001, "portfolio cap");
near(R.total.ltv, 0.65625, 0.000001, "portfolio LTV");
near(R.total.coc, 0.276, 0.00001, "portfolio CoC");

// Insurance spread by rent share: 3,000 over 12,000 + 18,000 → Oak gets 1,200 YTD, 1,440 a year.
const RI = F.returns(props, hold, 10, 3000, now);
near(RI.homes[0].insurance, 1440, 0.01, "Oak insurance share");
near(RI.homes[0].noi, 10500 - 1440, 0.01, "NOI after insurance");

// Avalanche: highest rate first; ties to the smaller balance; unknown rate last; paid-off loans dropped.
const order = F.payoffOrder([{ name: "A", balance: 50000, rate: 0.07 }, { name: "B", balance: 90000, rate: 0.09 }, { name: "C", balance: 10000, rate: null }, { name: "D", balance: 20000, rate: 0.09 }, { name: "E", balance: 0, rate: 0.12 }]);
assert.deepStrictEqual(order.map((x) => x.name), ["D", "B", "A", "C"]);
near(order[0].interestPerMonth, 150, 0.001, "monthly interest");

// Reserves: 3 months of $10,000 + 10 doors × $1,500 = $45,000; $60,000 cash leaves $15,000 free (6 months covered).
const res = F.reserves(60000, 10000, 10);
assert.strictEqual(res.target, 45000);
assert.strictEqual(res.free, 15000);
near(res.months, 6, 0.0001, "months of costs covered");
// Other debts join the pay-down order: a 25% card goes ahead of a 9% mortgage; deposits and 0-balance rows stay out.
const others = [{ item: "Store card", kind: "debt", amount: 5000, rate: 0.25 }, { item: "Deposits held", kind: "deposit", amount: 3000, rate: null },
  { item: "Old note", kind: "debt", amount: 0, rate: 0.05 }];
const order2 = F.payoffOrder([{ name: "B", balance: 90000, rate: 0.09 }], others);
assert.deepStrictEqual(order2.map((x) => x.name), ["Store card", "B"]);
near(order2[0].interestPerMonth, 104.1667, 0.001, "card interest a month");

// Balance sheet: blank Amount rows fill from cash, home values and mortgage balances.
// Assets: cash 60,000 + homes 320,000 (Oak 120k + Elm 200k) + truck 8,000 = 388,000.
// Owed: mortgages 210,000 + card 5,000 + deposits 3,000 = 218,000. Equity 170,000; 56.2% owed.
// Books: assets 20,000 + 250,000 = 270,000; owed 205,000 + 4,000 + 3,000 = 212,000; equity 58,000.
const sheet = { rows: [
  { item: "Cash in the bank", kind: "asset", amount: null, book: 20000 },
  { item: "Rental homes", kind: "asset", amount: null, book: 250000 },
  { item: "Truck", kind: "asset", amount: 8000, book: null },
  { item: "Mortgages", kind: "debt", amount: null, book: 205000 },
  { item: "Store card", kind: "debt", amount: 5000, rate: 0.25, book: 4000 },
  { item: "Deposits held", kind: "deposit", amount: 3000, book: 3000 },
] };
const BS = F.balanceSheet(sheet, R.homes, 60000);
assert.strictEqual(BS.total.assets, 388000);
assert.strictEqual(BS.total.owed, 218000);
assert.strictEqual(BS.total.equity, 170000);
near(BS.total.debtRatio, 0.561856, 0.000001, "debt ratio");
assert.strictEqual(BS.total.equityBook, 58000);
assert.ok(BS.assets[0].auto && BS.debts[0].auto, "blank rows marked as filled in");
assert.deepStrictEqual(F.balanceSheet({ rows: [{ item: "Boat", kind: "asset", amount: null }] }, [], 0).missing, ["Boat"]);
// Fully rented: Elm's leases total $1,800/mo = $21,600 a year vs $21,600 actual pace (18,000 × 1.2) → no vacancy.
// Oak's leases total $1,250/mo = $15,000 vs $14,400 pace → $600 vacancy; full NOI 10,500 + 600 = 11,100; cash flow 7,500.
const RF = F.returns(props, hold, 10, 0, now, { oak: 1250, elm: 1800 });
near(RF.homes[0].vacancy, 600, 0.01, "Oak vacancy");
near(RF.homes[0].fullNoi, 11100, 0.01, "Oak fully rented NOI");
near(RF.homes[0].fullCashFlow, 7500, 0.01, "Oak fully rented cash flow");
near(RF.homes[1].vacancy, 0, 0.01, "Elm no vacancy");
near(RF.total.fullCashFlow, 7500 + 6000, 0.01, "portfolio fully rented");
assert.strictEqual(F.returns(props, hold, 10, 0, now).homes[0].fullCashFlow, null, "no rents given → no fully rented number");
// Value today: $100,000 appraised 2 years ago at 3% a year → 106,090 → $106,000 indexed.
const V0 = F.valueNow(100000, "2024-11-24", null, now);
assert.strictEqual(V0.indexed, 106000); assert.strictEqual(V0.value, 106000); assert.strictEqual(V0.source, "indexed");
// A solid comps estimate is used for net worth; the lower of the two for borrowing.
const V1 = F.valueNow(100000, "2024-11-24", { value: 115000, comps: 4, miss: 0.06 }, now);
assert.strictEqual(V1.value, 115000); assert.strictEqual(V1.low, 106000); assert.strictEqual(V1.source, "comps");
// A thin estimate (2 comps) isn't trusted: indexed value is used, but it still pulls the borrowing value down if lower.
const V2 = F.valueNow(100000, "2024-11-24", { value: 98000, comps: 2, miss: 0.07 }, now);
assert.strictEqual(V2.value, 106000); assert.strictEqual(V2.low, 98000);
assert.strictEqual(F.valueNow(null, "", null, now), null);
// Comps far from the appraisal (more than 15%) are flagged, not used; the lower still guards borrowing.
const V3 = F.valueNow(100000, "2024-11-24", { value: 70000, comps: 4, miss: 0.06 }, now);
assert.strictEqual(V3.source, "disagree"); assert.strictEqual(V3.value, 106000); assert.strictEqual(V3.low, 70000);
// No appraisal: the estimate shows, but the home stays out of the totals.
const V4 = F.valueNow(null, "", { value: 150000, comps: 5, miss: 0.05 }, now);
assert.strictEqual(V4.value, null); assert.strictEqual(V4.est, 150000); assert.strictEqual(V4.source, "unappraised");
// The owners' pick wins: "appraisal" keeps the grown appraisal with no flag; "comps" takes the estimate even when far off.
const V5 = F.valueNow(100000, "2024-11-24", { value: 70000, comps: 4, miss: 0.06 }, now, null, "Appraisal");
assert.strictEqual(V5.source, "picked appraisal"); assert.strictEqual(V5.value, 106000); assert.strictEqual(V5.low, 106000);
const V6 = F.valueNow(100000, "2024-11-24", { value: 125000, comps: 4, miss: 0.06 }, now, null, "comps");
assert.strictEqual(V6.source, "picked comps"); assert.strictEqual(V6.value, 125000);
// projectMonth: the open month to its end. Made-up month: Ops has 3,000 of rent posted; the rent log has 5,000 paid
// across three leases of 2,000 each, one still owing 1,000 → rent = max(3,000, 5,000) + 1,000 = 6,000 (the roll's total).
// Loans 1,800 posted of a usual 2,400 → 2,400. Insurance posted in full (500) stays 500. Utilities 50 vs avg 300 → 300.
// Repairs 900 vs avg 400 → 900 (never under what's in). Tax 0. Out = 2,400 + 500 + 300 + 900 = 4,100. Profit 1,900.
const part = { income: 3000, loans: 1800, taxes: 0, insurance: 500, utilities: 50, expenses: 900 };
const leases = [{ due: 2000, paid: 2000 }, { due: 2000, paid: 2000 }, { due: 2000, paid: 1000 }];
const known = { loans: 2400, insurance: 500, utilities: 300, expenses: 400 };
const P = F.projectMonth(part, leases, known);
assert.deepStrictEqual(P, [6000, 2400, 0, 1700, 500, 300, 900, 4100, 1900]);
// Ops ahead of the log (a payment posted that isn't logged): Ops counts, the balance owed still adds.
assert.strictEqual(F.projectMonth({ income: 5500 }, leases, {})[0], 6500);
// The check: every projected line (all but profit) is at least what's in so far, whichever source is ahead.
const actualLines = (p) => { const o = p.insurance + p.utilities + p.expenses; return [p.income, p.loans, p.taxes, o, p.insurance, p.utilities, p.expenses, p.loans + p.taxes + o]; };
[[part, leases, known], [{ income: 9000, loans: 3000, taxes: 700, insurance: 600, utilities: 400, expenses: 50 }, leases, known], [part, [], {}]].forEach(function (c, k) {
  const proj = F.projectMonth(c[0], c[1], c[2]);
  actualLines(c[0]).forEach(function (v, i) { assert.ok(proj[i] >= v - 0.005, "case " + k + " line " + i + ": projected " + proj[i] + " < actual " + v); });
});
// strategy: one $100k loan at 6% (20 years) and one interest-only $50k owner loan at 8%, NOI 30k, no growth.
const S0 = { year: 2027, income: 40000, opex: 10000, cash: 0, value: 300000, rentGrowth: 0, costGrowth: 0, appreciation: 0,
  loans: [{ name: "Bank", balance: 100000, rate: 0.06, payment: F.pmt(100000, 0.06, 240) }, { name: "Owner", balance: 50000, rate: 0.08, payment: 0 }],
  buy: { price: 100000, cashPct: 0.3, loanPct: 0.75, rent: 1200, opexPct: 0.35, rate: 0.07, years: 20, valuePct: 1 } };
const ds = F.pmt(100000, 0.06, 240) * 12 + 4000;
const coast = F.strategy(S0, { grow: "none" }, 2030);
// Coasting pays out every year's free cash; the interest-only loan never shrinks.
assert.ok(Math.abs(coast.years[0].freeCash - (30000 - ds)) < 1 && Math.abs(coast.years[0].paidOut - coast.years[0].freeCash) < 1);
assert.ok(Math.abs(coast.at.debt - 50000 - coast.years[3].debt + 50000) < 1 && coast.years[3].debt > 50000);
// Paying down clears both loans, so later free cash is the whole NOI; nothing is paid out while anything is owed.
const pd = F.strategy(S0, { grow: "paydown", until: 2045 }, 2046);
assert.ok(pd.years.every(function (y) { return y.debt > 0 ? y.paidOut === 0 : true; }));
assert.ok(pd.at.debt === 0 && Math.abs(pd.at.freeCash - 30000) < 1);
// The owner loan frees 0.67%/mo per dollar vs the bank loan's 0.72%, so the bank loan goes first.
const pd1 = F.strategy(S0, { grow: "paydown", until: 2045 }, 2028);
assert.ok(pd1.at.debt < 150000 && pd1.at.debt > 50000);
// A draw comes out first, even while paying down.
assert.ok(Math.abs(F.strategy(S0, { grow: "paydown", until: 2045, draw: 1000 }, 2027).years[0].paidOut - 1000) < 1e-6);
// Buying: once cash covers 30% of the price, a home is bought and its loan added.
const by = F.strategy(Object.assign({}, S0, { cash: 31000 }), { grow: "buy", until: 2030 }, 2028);
assert.ok(by.years[0].homesBought >= 1 && by.years[1].income > S0.income);
// Payoff years and where extra goes: the bank loan (more payment freed per dollar) gets the first extra dollar.
assert.strictEqual(pd.years[0].ev.extra[0].name, "Bank");
const bank = pd.loans.filter(function (l) { return l.name === "Bank"; })[0], own = pd.loans.filter(function (l) { return l.name === "Owner"; })[0];
assert.ok(bank.off && own.off && bank.off <= own.off && pd.years.filter(function (y) { return y.year === bank.off; })[0].ev.off.indexOf("Bank") >= 0);
// Refinance: a 6% loan refinanced to 4% in 2028 lowers that year's loan payments; the interest-only loan is left alone.
const rf = F.strategy(Object.assign({}, S0, { refi: { year: 2028, rate: 0.04, min: 0.05 } }), { grow: "none" }, 2028);
assert.ok(rf.years[1].debtService < coast.years[1].debtService && rf.loans[1].rate === 0.08);
// plans(): every plan scored; the "income" goal puts the most income in the target year first.
const PL = F.plans(S0, 2040, "income", 0);
assert.ok(PL.length > 20 && PL.every(function (p, i) { return i === 0 || p.score <= PL[i - 1].score; }) && PL[0].score === PL[0].atT.freeCash);
// No cash out of pocket: the home's loan is 75% of its value, no cash is spent on it, and the pace holds (one every 2 years).
const nc = F.strategy(Object.assign({}, S0, { cash: 50000, buy: Object.assign({}, F.RULES.BUY, { price: 100000, rent: 1200 }), ncoop: { ltv: 0.75, bridge: 0.3, perYear: 0.5 } }), { grow: "ncoop", until: 2030 }, 2030);
const ncHome = nc.loans.filter(function (l) { return l.bought; });
assert.ok(ncHome.length === 2 && Math.abs(ncHome[0].start - 75000) < 1 && nc.years[0].ev.buys === 1 && nc.years[1].ev.buys === 0);
assert.ok(nc.years.every(function (y) { return y.held >= 0; }));
// Flips add their profit to cash every year.
assert.ok(Math.abs(F.strategy(Object.assign({}, S0, { flip: 10000 }), { grow: "none" }, 2027).years[0].paidOut - coast.years[0].paidOut - 10000) < 1e-6);
// Target goal: every plan that hits ranks above every plan that misses; among hits, the most paid out first.
const TG = F.plans(S0, 2040, "target", 0, PL[PL.length - 1].atT.freeCash + 1);
const firstMiss = TG.findIndex(function (p) { return !p.hits; });
assert.ok(TG[0].hits && (firstMiss < 0 || TG.slice(firstMiss).every(function (p) { return !p.hits; })));
assert.ok(TG.filter(function (p) { return p.hits; }).every(function (p, i, a) { return i === 0 || p.outT <= a[i - 1].outT; }));
// Pay-out start: with nothing paid out before 2041, every plan that pays us sooner ranks after every plan that doesn't.
const RV = F.plans(S0, 2040, "income", 0, 0, 2041), firstEarly = RV.findIndex(function (p) { return p.early; });
assert.ok(!RV[0].early && RV[0].plan.until >= 2040 && RV.slice(firstEarly).every(function (p) { return p.early; }));
// Coasting while we take nothing out: no buys, normal payments, cash piles up (and counts in equity).
const CO = RV.filter(function (p) { return p.plan.grow === "none"; })[0];
assert.ok(!CO.early && CO.outT === 0 && CO.atT.held > 0 && CO.r.years.every(function (y, i, a) { return i === 0 || y.held >= a[i - 1].held || y.year > 2040; }));
// keepUntil: a pay-down plan that clears its debt holds the cash instead of paying it out.
assert.ok(F.strategy(S0, { grow: "paydown", until: 2045, keepUntil: 2045 }, 2046).years.filter(function (y) { return y.year <= 2045; }).every(function (y) { return y.paidOut === 0; }));
// Risk per added home: nothing for today's homes; with 2 added at $1,000 and 10% climb, $2,200 a year comes out.
const rk = Object.assign({}, S0, { cash: 50000, buy: Object.assign({}, F.RULES.BUY, { price: 100000, rent: 1200 }), ncoop: { ltv: 0.75, bridge: 0.3, perYear: 1 }, risk: { perHome: 1000, climb: 0.1 } });
const rkr = F.strategy(rk, { grow: "ncoop", until: 2030 }, 2030), rk0 = F.strategy(Object.assign({}, rk, { risk: null }), { grow: "ncoop", until: 2030 }, 2030);
// Portfolio risk, no homes today: 2 added at $1,000 and 10% climb per added home cost 2 × 1,000 × 1.2 = $2,400.
assert.ok(rkr.years[0].risk === 0 && Math.abs(rkr.years[2].risk - 2400) < 1e-6 && Math.abs(rk0.years[2].freeCash - rkr.years[2].freeCash - 2400) < 1e-6);
// With 10 homes today, they carry it too, and adding one raises it for all: 11 × 1,000 × 1.1.
const rk10 = F.strategy(Object.assign({}, rk, { risk: { perHome: 1000, climb: 0.1, homes0: 10 } }), { grow: "ncoop", until: 2030 }, 2030);
assert.ok(Math.abs(rk10.years[0].risk - 10000) < 1e-6 && Math.abs(rk10.years[1].risk - 12100) < 1e-6);
// Project risk: 50% × $10k stays in (loan $5k smaller) and 10% × $20k is lost; cash drops by $7k on the buy.
const pj = function (p) { return F.strategy(Object.assign({}, rk, { risk: null, project: p }), { grow: "ncoop", until: 2027 }, 2027); };
const pj0 = pj(null), pj1 = pj({ overPct: 0.5, overAmt: 10000, theftPct: 0.1, theftAmt: 20000 });
const home = function (r) { return r.loans.filter(function (l) { return l.bought; })[0]; };
assert.ok(Math.abs(pj1.years[0].ev.project - 7000) < 1e-6 && Math.abs(home(pj0).start - home(pj1).start - 5000) < 1e-6);
// maxHomes stops buying.
assert.strictEqual(F.strategy(rk, { grow: "ncoop", until: 2030, maxHomes: 2 }, 2030).at.homesBought, 2);
// 25% down stops at maxHomes too, and the cash it would have bought with goes on the loans instead of sitting.
const cap1 = F.strategy(Object.assign({}, rk, { risk: null, cash: 500000 }), { grow: "buy", until: 2030, keepUntil: 2030, maxHomes: 1 }, 2030);
assert.strictEqual(cap1.at.homesBought, 1);
assert.ok(cap1.years[0].ev.extra.length > 0);
// Vacancy cuts a bought home's rent.
const vac = function (v) { return F.strategy(Object.assign({}, rk, { risk: null, vacancy: v }), { grow: "ncoop", until: 2030 }, 2030).years[0].income; };
assert.ok(Math.abs(vac(0) - vac(0.1) - 1200 * 12 * 0.1) < 1e-6);
// DSCR sizing: $1,000 rent, 40% costs, 1.25 coverage at 7.25%/20yr carries about $56k, so ~$19k of a $75k all-in stays in.
const dsc = F.strategy(Object.assign({}, S0, { cash: 60000, buy: Object.assign({}, F.RULES.BUY, { price: 100000, rent: 1000, opexPct: 0.4 }), ncoop: { ltv: 0.75, bridge: 0.3, perYear: 1, dscr: 1.25 } }), { grow: "ncoop", until: 2027 }, 2027);
const dl = dsc.loans.filter(function (l) { return l.bought; })[0], carry = 1000 * 12 * 0.6 / 1.25 / (F.pmt(1, 0.0725, 240) * 12);
assert.ok(Math.abs(dl.start - carry) < 1 && Math.abs(dsc.years[0].ev.project - (75000 - carry)) < 1);
// Separate tax and insurance growth: 10% insurance growth on $1,000 costs $100 more the next year.
const ti = function (g) { return F.strategy(Object.assign({}, S0, { ins: 1000, insGrowth: g }), { grow: "none" }, 2028).years[1].noi; };
assert.ok(Math.abs(ti(0) - ti(0.1) - 100) < 1e-6);
// Cash in the bank earns cashRate; a reset reprices a note and re-amortizes it over what's left.
assert.ok(Math.abs(F.strategy(Object.assign({}, S0, { cash: 10000, cashRate: 0.04 }), { grow: "none", keepUntil: 2027 }, 2027).years[0].freeCash - coast.years[0].freeCash - 400) < 1e-6);
const rs = F.strategy(Object.assign({}, S0, { resetRate: 0.09, loans: [{ name: "Note", balance: 100000, rate: 0.06, payment: F.pmt(100000, 0.06, 240), months: 240, resets: [2028] }] }), { grow: "none" }, 2028);
assert.ok(rs.loans[0].rate === 0.09 && rs.years[1].debtService > rs.years[0].debtService);
// Avalanche order pays the 8% owner loan first; keepOwner leaves it alone; a rent bump raises income.
assert.strictEqual(F.strategy(S0, { grow: "paydown", until: 2045, order: "rate" }, 2027).years[0].ev.extra[0].name, "Owner");
assert.ok(F.strategy(S0, { grow: "paydown", until: 2045, keepOwner: true }, 2030).loans[1].balance === 50000);
assert.ok(Math.abs(F.strategy(S0, { grow: "none", bump: 0.05 }, 2027).years[0].noi - coast.years[0].noi - 2000) < 1e-6);
// End game: holding beats refinancing to live on when the cash earns less than the loan costs; selling pays recapture first.
const eg = F.endgame({ noi: 200000, value: 3000000, cash: 0, basis: 1000000, depTaken: 400000, depYear: 20000, rate: 0.0725, years: 20, ltv: 0.3,
  dscr: 1.25, draw: 0.04, ordTax: 0.25, cgTax: 0.2, recapTax: 0.25, sellCost: 0.07, qbi: true });
const egk = {}; eg.forEach(function (o) { egk[o.key] = o; });
assert.ok(egk.hold.income > egk.small.income && egk.small.income > egk.max.income && egk.hold.income > egk.sell.income);
assert.ok(Math.abs(egk.max.dscr - 1.25) < 1e-9 && egk.small.loan === 900000);
assert.ok(Math.abs(egk.hold.income - (200000 - 180000 * 0.8 * 0.25)) < 1e-6);
assert.ok(Math.abs(egk.sell.taxNow - (400000 * 0.25 + (2790000 - 1000000 - 400000) * 0.2)) < 1e-6);
// Over 30 years: once the refi is paid off (20 years) its income jumps; buying homes with the refi cash uses the max loan.
const eg30 = F.endgame({ noi: 200000, value: 3000000, cash: 0, basis: 1000000, depTaken: 400000, depYear: 20000, depLeft: 10, rate: 0.0725, years: 20, ltv: 0.3,
  dscr: 1.25, draw: 0.04, invest: 0.06, buyCap: 0.062, ordTax: 0.25, cgTax: 0.2, recapTax: 0.25, sellCost: 0.07, qbi: true, growth: 0.03, appreciation: 0.03, infl: 0.03, span: 30 });
const e30 = {}; eg30.forEach(function (o) { e30[o.key] = o; });
assert.strictEqual(e30.max.series.length, 30);
assert.ok(e30.max.series[21] > e30.max.series[19] * 1.5 && e30.buy.loan === e30.max.loan);
assert.ok(e30.hold.total > e30.max.total && e30.hold.kids > e30.sell.kids);
// Spend: the refi cash is gone by the time the loan is (20 years), spent tax-free, so it pays more early and leaves less.
// Owed at 50: holding pays it on its own payment; a refi pays it off first, so less cash comes out.
const eo = {}; F.endgame(Object.assign({}, { noi: 200000, value: 3000000, cash: 0, basis: 1000000, depTaken: 400000, depYear: 20000, depLeft: 10, rate: 0.0725, years: 20, ltv: 0.3,
  dscr: 1.25, draw: 0.04, invest: 0.06, buyCap: 0.062, ordTax: 0.25, cgTax: 0.2, recapTax: 0.25, sellCost: 0.07, qbi: true, growth: 0.03, appreciation: 0.03, infl: 0.03, span: 30,
  owed: [{ balance: 100000, rate: 0.07, payment: F.pmt(100000, 0.07, 120) }] })).forEach(function (o) { eo[o.key] = o; });
assert.ok(eo.hold.income < e30.hold.income && eo.hold.series[12] > eo.hold.series[8] && Math.abs(eo.small.cash - (900000 - 100000)) < 1e-6 && Math.abs(e30.sell.cash - eo.sell.cash - 100000) < 1e-6);
assert.ok(e30.spend.series[0] > e30.max.series[0] && e30.spend.kids < e30.max.kids && e30.spend.loan === e30.max.loan);
// Hold with 3% growth and 3% inflation stays about flat in real terms (fixed depreciation shrinks a little) until depreciation runs out, then tax rises.
assert.ok(Math.abs(e30.hold.series[5] / e30.hold.series[0] - 1) < 0.02 && e30.hold.series[11] < e30.hold.series[9]);
// Parking savings on the interest-only line beats leaving them in the bank while saving up to buy.
(function () {
  const s0 = { year: 2027, income: 120000, opex: 40000, value: 1e6, cash: 10000, cashRate: 0.035, rentGrowth: 0.03, costGrowth: 0.03, appreciation: 0.03, vacancy: 0.05,
    loans: [{ name: "Line", balance: 150000, rate: 0.0875, payment: 0 }, { name: "Note", balance: 300000, rate: 0.07, payment: F.pmt(300000, 0.07, 240), months: 240 }],
    buy: { price: 150000, cashPct: 0.28, loanPct: 0.75, rent: 1400, opexPct: 0.4, rate: 0.0725, years: 20 } };
  const a = F.strategy(s0, { grow: "buy", maxHomes: 4, until: 2040, keepUntil: 2040, order: "rate" }, 2040).years.slice(-1)[0];
  const b = F.strategy(s0, { grow: "buy", maxHomes: 4, until: 2040, keepUntil: 2040, order: "rate", park: true }, 2040).years.slice(-1)[0];
  assert.ok(b.equity > a.equity, "parked savings should leave more equity");
})();
// Debt-free cash buys: once nothing is owed, homes are bought outright until a year's free cash reaches the goal.
(function () {
  const s0 = { year: 2027, income: 200000, opex: 70000, value: 2e6, cash: 0, cashRate: 0.035, rentGrowth: 0.03, costGrowth: 0.03, appreciation: 0.03, vacancy: 0.05,
    loans: [{ name: "Note", balance: 200000, rate: 0.07, payment: F.pmt(200000, 0.07, 120), months: 120 }],
    buy: { price: 150000, cashPct: 0.28, loanPct: 0.75, rent: 1400, opexPct: 0.4, rate: 0.0725, years: 20 } };
  const p = { grow: "paydown", order: "rate", until: 2060, keepUntil: 2060 };
  const a = F.strategy(s0, p, 2060).years, b = F.strategy(s0, Object.assign({ cashGoal: 160000 }, p), 2060).years;
  const last = b[b.length - 1];
  assert.ok(last.cashBuys > 0 && last.debt === 0, "buys outright, no new debt");
  const hit = b.filter(function (y) { return y.freeCash >= 160000 * Math.pow(1.03, y.year - 2027); })[0];
  assert.ok(hit && !a.some(function (y) { return y.year === hit.year && y.freeCash >= y.freeCash + 1; }));
  assert.ok(b.filter(function (y) { return y.year > hit.year && y.ev.cash; }).length === 0, "stops buying once the goal is met");
})();
console.log("finance tests: all passed");

// mgmt: 10 doors at $1,300, 95% full, 7% + $399 every 2.5 years = 10 × (1,037.40 + 159.60) = 11,970 in fees;
//   80% kept = 9,576; less 3,000 fixed and 250 per-door = 6,326 net over 150 hours. At 40 doors a $30k coordinator starts.
const M10 = F.mgmt(10);
near(M10.fees, 11970, 0.01, "mgmt fees"); near(M10.net, 6326, 0.01, "mgmt net"); near(M10.hours, 150, 0.01, "mgmt hours");
assert.strictEqual(F.mgmt(39).staff, 0); assert.strictEqual(F.mgmt(40).staff, 30000); assert.strictEqual(F.mgmt(90).staff, 55000);
console.log("mgmt ok");
