// node tests/tax.test.js — checks the year-end tax package against numbers worked by hand.
// Made-up homes only: this repo is public. (The real-data check is done outside the repo.)
const assert = require("assert");
const T = require("../dashboard/tax.js");
const m = (vals) => { const a = Array(12).fill(0); vals.forEach((v, i) => { a[i] = v; }); return a; };
const P = (name, vals) => ({ name, months: m(vals) });

// Oak St rents all year at 1,000. Elm Ave rents Jan–Apr at 900, then stops (sold in May, but nobody recorded the sale).
// Pine Rd was bought in Jan (Cap "Up Front" 30,000) and rents from Mar at 1,200 a month.
// Through Oct (10 months entered): Oak 10,000; Elm 3,600; Pine 8 × 1,200 = 9,600 → rent 23,200.
// Costs: Oak loan payments 500 × 10 = 5,000; Elm repairs 400; General Business insurance 1,500 → 6,900. Net 16,300.
const d = {
  year: 2030, pnl: { name: "2030 Profit & Loss", url: "u" }, allocate: 0,
  blocks: [
    { label: "Rental Income", tab: "Ops", cap: false, totals: true, months: m(Array(10).fill(0).map((_, i) => 1000 + (i < 4 ? 900 : 0) + (i >= 2 ? 1200 : 0))),
      props: [P("Oak St", Array(10).fill(1000)), P("Elm Ave", [900, 900, 900, 900]), P("Pine Road", [0, 0, 1200, 1200, 1200, 1200, 1200, 1200, 1200, 1200])], flags: [] },
    { label: "Security Deposits", tab: "Ops", cap: false, totals: true, months: m([0, 0, 1200]), props: [P("Pine Rd", [0, 0, 1200])], flags: [] },
    { label: "Operating Loan Payments", tab: "Ops", cap: false, totals: true, months: m(Array(10).fill(500)), props: [P("Oak St", Array(10).fill(500))], flags: [] },
    { label: "Operating Expenses", tab: "Ops", cap: false, totals: true, months: m([0, 400]), props: [P("Elm Ave", [0, 400]), P("General Business", [])], flags: [] },
    { label: "Operating Insurance", tab: "Ops", cap: false, totals: true, months: m([999]), props: [P("General Business", [1500])], flags: [] }, // Totals column is off by 501
    { label: "Capital Up Front", tab: "Cap", cap: true, totals: true, months: m([30000]), props: [P("Pine Road", [30000])], flags: [] },
    { label: "Material and Labor", tab: "Cap", cap: true, totals: true, months: m([0, 5000]), props: [P("Oak St", [0, 5000])], flags: [] },
    { label: "Capital Gains (sales)", tab: "Cap", cap: true, totals: true, months: m([]), props: [P("Elm Ave", [])],
      flags: [{ prop: "Elm Ave", month: "May", text: "SOLD NEED NUMBER", cell: "Cap!E80" }] },
    { label: "General Business detail", tab: "Gen Biz", biz: true, totals: true, months: m([50]), props: [P("Tax Prep", [250]), P("Bank Fees", [])], flags: [] },
  ],
  holdings: [{ name: "Oak Street", lender: "Bank A", balance: 50000, balanceAsOf: "2030-12-31", rate: 0.07 },
    { name: "Pine Rd", lender: "Bank B", balance: 90000, balanceAsOf: "2030-06-30", acquired: "2030-01-15", cost: 120000 }],
  balanceSheet: [{ item: "Card", kind: "debt", amount: 1000, asOf: "2030-11-18" }, { item: "Mortgages", kind: "debt", amount: null }],
  cash: [{ asOf: "2030-11-06", amount: 5000 }, { asOf: "2030-12-30", amount: 7000 }, { asOf: "2031-01-02", amount: 7100 }],
  projects: [],
  tenants: [{ unit: "Oak", name: "A", deposit: 1000 }, { unit: "Pine", name: "B", deposit: 0 }],
  ownerLoans: { loans: [{ loan: "L1", lent: "2030-03-01", amount: 10000, rate: 0.08, balance: 10000 }, { loan: "L0", lent: "2029-01-01", amount: 5000, balance: 4000 }],
    ledger: [{ date: "2030-04-01", group: "8%", entry: "Interest paid", amount: 200, status: "Confirmed", note: "" },
      { date: "2030-05-01", group: "8%", entry: "Interest paid", amount: 66.67, status: "Confirmed", note: "ask Jack why" },
      { date: "2030-12-31", group: "8%", entry: "Interest accrued", amount: 666, status: "Calculated", note: "" },
      { date: "2029-12-01", group: "8%", entry: "Interest paid", amount: 999, status: "Confirmed", note: "" }] },
  items: [{ kind: "Owner-paid expense", item: "Phone", amount: 600, who: "Sam" }, { kind: "Placed in service", item: "Oak St", date: "2030-03-01" }],
  preparer: { name: "Derrick", email: "x@example.com" },
};

const R = T.build(d);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, msg + ": got " + a + ", want " + b);
const home = (n) => R.homes.filter((h) => h.name === n)[0];

// "Pine Road" (Ops) and "Pine Rd" (holdings, deposits) are one home.
assert.deepStrictEqual(R.homes.map((h) => h.name), ["Oak St", "Elm Ave", "Pine Road", "General business"]);
near(R.totals.income, 23200, "rent");
near(R.totals.opsCost, 6900, "operating costs");
near(R.totals.net, 16300, "net");
near(R.totals.deposits, 1200, "deposits are not income");
near(home("Oak St").net, 5000, "Oak net");
near(R.totals.capCost, 35000, "capital (sales excluded)");
assert.deepStrictEqual(R.biz, [{ name: "Tax Prep", amount: 250 }], "Gen Biz detail, zero lines dropped");
assert.strictEqual(R.monthsIn, 10);

// Purchases: Pine bought in 2030 (holdings + Cap up front), first rent in Mar.
assert.strictEqual(R.purchases.length, 1);
assert.strictEqual(R.purchases[0].firstRent, "Mar");
// Rehab on Oak has a placed-in-service date, so it's not asked for.
assert.strictEqual(R.rehab[0].placed, "2030-03-01");

// Loans: Pine's balance is from June, so it needs a Dec statement; Oak's is year-end.
assert.deepStrictEqual(R.loans.map((l) => l.yearEnd), [true, false]);
// Cash: the entry nearest Dec 31 (Dec 30 is 1 day off; Jan 2 is 2).
assert.strictEqual(R.cash.amount, 7000);
// Sam: principal 14,000; 2030 interest paid 266.67 (accrued and 2029 left out); one new loan.
near(R.samLoans.principal, 14000, "principal owed to Sam");
near(R.samLoans.interestPaid, 266.67, "interest paid to Sam in 2030");
assert.strictEqual(R.samLoans.newThisYear.length, 1);
near(R.depositsHeld, 1000, "deposits held");

const has = (re, lvl) => R.missing.some((x) => re.test(x.text) && (!lvl || x.lvl === lvl));
assert.ok(has(/rent through Oct\. Enter Nov–Dec/, "need"), "P&L not finished");
assert.ok(has(/SOLD NEED NUMBER/, "need"), "words where a number goes");
assert.ok(has(/Elm Ave: rent stops after Apr/, "need"), "rent stops, no sale recorded");
assert.ok(has(/Operating Insurance: homes add to 1500 but the Totals column says 999/, "check"), "tie-out");
assert.ok(has(/Pine Road was bought in 2030.*rent starts Mar/, "need"), "purchase docs");
assert.ok(!has(/Oak St: .*rehab/), "Oak rehab already placed in service");
assert.ok(has(/Dec 31 loan statements .*1 loan: Pine Rd \(Bank B\)/, "need"), "stale loan");
assert.ok(has(/Year-end balances for Card/, "need"), "stale card balance");
assert.ok(!has(/Bank balance on Dec 31/), "cash found");
assert.ok(has(/1 interest payment to Sam .* to confirm with Jack/, "check"), "ledger note to confirm");
assert.ok(has(/Deposit amount missing for 1 of 2/, "check"), "deposits");
assert.ok(!has(/^Sam's business costs/), "Sam entered his");
assert.ok(has(/^Jack's business costs/, "need"), "Jack hasn't");
assert.ok(has(/\$600 or more/, "check"), "1099 reminder");
assert.ok(!has(/Add Derrick under People/), "preparer known");

// A recorded sale clears the "rent stops" question and asks for the closing statement instead.
const d2 = JSON.parse(JSON.stringify(d));
d2.projects = [{ name: "Elm Ave (flip)", close: "2030-05-20", price: 150000, agent: 3000, concessions: 0, other: 1000, payoff: 90000, invested: 40000 }];
const R2 = T.build(d2);
assert.ok(!R2.missing.some((x) => /Elm Ave: rent stops/.test(x.text)));
assert.ok(R2.missing.some((x) => /Closing statement for the Elm Ave \(flip\) sale \(2030-05-20\)/.test(x.text)));
near(R2.sales[0].costs, 4000, "selling costs");
// ...and a Document item for it clears that too.
d2.items.push({ kind: "Document", item: "Elm Ave closing statement" });
assert.ok(!T.build(d2).missing.some((x) => /Closing statement for the Elm/.test(x.text)));

// Sheet rows: title bolded, totals row adds up, nothing that Sheets would run as a formula.
const S = T.sheetRows(R, { at: "2030-11-01", pnl: "2030 Profit & Loss" });
assert.strictEqual(S.heads[0], 1);
const tot = S.rows.filter((r) => r[0] === "Total")[0];
assert.strictEqual(tot[1], 23200);
assert.ok(S.rows.every((r) => r.every((c) => typeof c === "number" || typeof c === "string")), "cells are plain");
// Email: plain text, lists what's still needed, never claims it was sent.
const E = T.emailBody(R, { sheet: "https://s" });
assert.ok(/Rent: \$23,200/.test(E) && /Still coming:/.test(E) && /https:\/\/s/.test(E));

console.log("tax tests passed");
