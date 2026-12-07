// node tests/tax.test.js: checks the year-end organizer against numbers worked by hand, and the bugs the Dec 2026
// review found. Made-up homes only: this repo is public. (The real-data check is done outside the repo.)
const assert = require("assert");
const T = require("../dashboard/tax.js");
const m = (vals) => { const a = Array(12).fill(0); vals.forEach((v, i) => { a[i] = v; }); return a; };
const P = (name, vals) => ({ name, months: m(vals) });
const blk = (label, tab, props, extra) => Object.assign({ label, tab, cap: tab === "Cap", totals: true, flags: [], props, months: m([]) }, extra || {});
const withTotals = (b) => { b.months = m([]); b.props.forEach((p) => p.months.forEach((v, i) => { b.months[i] += v; })); return b; };

// Oak St rents all year at 1,000 (10 months entered). Elm Ave rents Jan–Apr at 900, then stops (no sale recorded).
// Pine Rd bought 2030-01-15, $30,000 cash at closing (Cap), rent from Mar at 1,200. Flip Ln is a flip in Owner Projects.
// Rentals through Oct: rent 10,000 + 3,600 + 9,600 = 23,200. Loans: Oak 5,000. Other: Elm repairs 400, GB insurance 1,500.
const base = () => ({
  year: 2030, generatedAt: "2030-11-01T00:00:00Z", pnl: { name: "2030 P&L", url: "u" }, allocate: 0,
  blocks: [
    blk("Rental Income", "Ops", [P("Oak St", Array(10).fill(1000)), P("Elm Ave", [900, 900, 900, 900]), P("Pine Road", [0, 0].concat(Array(8).fill(1200))), P("General Business", [0, 0, 0, 0, 0, 0, 0, 0, 0, 300])]),
    blk("Security Deposits", "Ops", [P("Pine Rd", [0, 0, 1200]), P("Elm Ave", [0, 0, 0, 0, -900])]),
    blk("Operating Loan Payments", "Ops", [P("Oak St", Array(10).fill(500))]),
    blk("Operating Expenses", "Ops", [P("Elm Ave", [0, 400]), P("General Business", [])]),
    blk("Operating Insurance", "Ops", [P("General Business", [1500])], { months: m([999]) }), // Totals column off by 501
    blk("Prop Taxes", "Ops", [P("Flip Ln", [0, 0, 0, 0, 700])]),
    blk("Capital Up Front", "Cap", [P("Pine Road", [30000])]),
    blk("Capital Loan Payments", "Cap", [P("General Business", [100, 166.67]), P("Flip Ln", [0, 800])]),
    blk("Material and Labor", "Cap", [P("Oak St", [0, 5000]), P("Flip Ln", [20000]), P("Clum", [0, 0, 300])]),
    blk("Capital Gains (sales)", "Cap", [P("Elm Ave", [])], { flags: [{ prop: "Elm Ave", month: "May", text: "SOLD NEED NUMBER", cell: "Cap!E80" }] }),
    blk("General Business detail", "Gen Biz", [P("Tax Prep", [250]), P("Bank Fees", [])], { biz: true, flags: [{ prop: "Legal", month: "Jan", text: "ask Jack", cell: "Gen Biz!H3" }] }),
  ].map((b) => (b.label === "Operating Insurance" ? b : withTotals(b))),
  holdings: [{ name: "Oak Street", lender: "Bank A", balance: 50000, balanceAsOf: "2030-12-31", rate: 0.07 },
    { name: "Pine Rd", lender: "Bank B", balance: 90000, balanceAsOf: "2030-12-15", acquired: "2030-01-15", cost: 120000 },
    { name: "Cle Elum", lender: "Bank C", balance: 70000, balanceAsOf: "2031-01-10" },
    { name: "Later Ave", lender: "Bank D", balance: 1, balanceAsOf: "2031-03-01", acquired: "2031-02-17" }, // bought after this year
    { name: "Quiet Ct", acquired: "2030-12-15", cost: 99000 }], // bought in Dec, nothing on the P&L yet
  balanceSheet: [{ item: "Card", kind: "debt", amount: 1000, asOf: "2030-11-18" }, { item: "Interest owed to Sam", kind: "debt", amount: 50, asOf: "2030-11-18" },
    { item: "Security deposits held", kind: "deposit", amount: 5000, asOf: "2029-12-31" }],
  cash: [{ asOf: "2030-12-30", amount: 7000 }, { asOf: "2030-12-31", amount: 7100 }],
  projects: [{ name: "7 Flip Ln (flip)", close: "2030-09-01", price: 150000, agent: 3000, concessions: 0, other: 1000, payoff: 90000, done: true },
    { name: "12 Next St (flip)", close: "2030-12-20", price: 99, done: false }],
  ownerLoans: { url: "x", loans: [{ loan: "L1", lent: "2030-03-01", amount: 10000, rate: 0.08, balance: 10000 }, { loan: "L0", lent: "2029-01-01", amount: 5000, balance: 4000 }],
    ledger: [{ date: "2030-01-05", group: "8%", entry: "Interest paid", amount: 100, status: "Confirmed", note: "" },
      { date: "2030-02-05", group: "8%", entry: "Interest paid", amount: 166.67, status: "Confirmed", note: "ask Jack why" },
      { date: "2030-03-01", group: "8%", entry: "Principal paid", amount: 5000, status: "Confirmed", note: "" },
      { date: "2030-12-31", group: "8%", entry: "Interest accrued", amount: 666, status: "Calculated", note: "" },
      { date: "2029-12-01", group: "8%", entry: "Interest paid", amount: 999, status: "Confirmed", note: "" }] },
  items: [{ kind: "Owner-paid expense", item: "Phone", amount: 600, who: "Sam" }, { kind: "Placed in service", item: "Oak St", date: "2030-03-01" },
    { kind: "Document", item: "7 Flip Ln purchase closing statement" }],
  preparer: { name: "Derrick", email: "x@example.com" },
});

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, msg + ": got " + a + ", want " + b);
const R = T.build(base());
const has = (re, lvl, Rx) => (Rx || R).missing.some((x) => re.test(x.text) && (!lvl || x.lvl === lvl));
const homeOf = (n) => R.homes.concat(R.flips).filter((h) => h.name === n)[0];

// Names: "Pine Road" = "Pine Rd"; "Clum" (Cap) = "Cle Elum"; "Butt Road"-style short names match whole words only.
assert.ok(T.same("Butt Road", "7329 Butt Rd (flip)") && T.same("Oakdale", "1213 Oakdale"));
assert.ok(!T.same("100 Elm", "1100 Elm Ave") && !T.same("3414 Addison", "3418 Addison"));
assert.strictEqual(T.key("Clum"), T.key("Cle Elum"));
assert.strictEqual(T.key("5329 Bluffton Road"), T.key("5326 Bluffton Road"));

// Rentals vs flips: Flip Ln (in Owner Projects) is kept out of the rental totals.
assert.deepStrictEqual(R.homes.map((h) => h.name), ["Oak St", "Elm Ave", "Pine Road", "General Business".replace("General Business", "General business"), "Clum"]);
assert.deepStrictEqual(R.flips.map((h) => h.name), ["Flip Ln"]);
near(R.totals.income, 23500, "rent incl. 300 booked to General Business");
near(R.totals.loans, 5000, "loan payments, shown on their own");
near(R.totals.other, 1900, "other operating costs (flip's property tax excluded)");
assert.ok(!("net" in R.totals) && !("capCost" in R.totals), "no net or capital total");
// The GB Cap loan payments are Sam's interest: listed once, in Sam's section, not in the Cap table.
near(R.samInCap, 266.67, "Cap GB loan payments set aside");
assert.ok(!homeOf("General business").cap["Capital Loan Payments"]);
near(R.samLoans.interestPaid, 266.67, "interest paid: only 2030 'Interest paid' rows, not principal or accrued");
near(R.samLoans.principal, 14000, "principal owed to Sam");
assert.deepStrictEqual(R.biz, [{ name: "Tax Prep", amount: 250 }]);
assert.strictEqual(R.monthsIn, 10);
assert.strictEqual(R.through, "Jan–Oct entered");

// Sales: the Done flip only. The not-done one is a check, never "Sold".
assert.deepStrictEqual(R.sales.map((s) => s.name), ["7 Flip Ln (flip)"]);
near(R.sales[0].costs, 4000, "selling costs");
assert.ok(has(/12 Next St \(flip\): target close 2030-12-20 but not marked Done/, "check"));
// The purchase-closing Document doesn't clear the sale's closing statement.
assert.ok(has(/Closing statement for the 7 Flip Ln \(flip\) sale/, "need"));
// A Cap "gain" number is a question, not a sale.
assert.ok(has(/Elm Ave: the Cap tab's "Capital Gains \(sales\)"|Elm Ave: rent stops/));
// Purchases: Pine (Cap + holdings) and Quiet Ct (holdings only, no P&L rows). Later Ave was bought after 2030.
assert.deepStrictEqual(R.purchases.map((p) => p.name).sort(), ["Pine Rd", "Quiet Ct"]);
assert.ok(has(/Quiet Ct was bought in 2030/, "need"));
assert.ok(!R.loans.some((l) => l.name === "Later Ave"), "a home bought later isn't in this year's loans");

// Year-end: Dec 31 or a January statement. Dec 15 isn't.
assert.deepStrictEqual(R.loans.map((l) => [l.name, l.yearEnd]), [["Oak Street", true], ["Pine Rd", false], ["Cle Elum", true]]);
assert.ok(has(/Dec 31 loan statements and Form 1098s for 1 loan: Pine Rd \(Bank B\)/, "need"));
assert.strictEqual(R.cash.amount, 7100, "Dec 31 cash only");
assert.ok(has(/Dec 31 balances for Card\./, "need") && !R.debts.some((x) => /Interest owed/.test(x.item)), "unpaid interest left out");
// Deposits roll forward from last Dec 31: 5,000 + 1,200 − 900 = 5,300. Elm's −900 is asked about.
near(R.depositsEnd, 5300, "deposits held at year end");
assert.ok(has(/Elm Ave \(−\$900\): deposits came off the books/, "check"));

const asks = [
  [/SOLD NEED NUMBER/, "need"], [/"ask Jack" where a number goes/, "need"], [/rent through Oct\. Enter Nov–Dec/, "need"],
  [/Elm Ave: rent stops after Apr/, "check"], [/Operating Insurance: the homes add to \$1,500 but the Totals column says \$999/, "check"],
  [/\$300 of rent is booked to General Business/, "check"], [/Clum: \$300 of material and labor .* Derrick decides repair or improvement/, "check"],
  [/1 interest payment to Sam .* confirm with Jack/, "check"], [/^Jack's business costs/, "need"], [/\$2,000 or more for work in 2030/, "check"],
  [/put money into the Fund or take any out/, "check"], [/forgive or cut/, "check"], [/Flip Ln \(flip\): its loan's 1098/, "check"],
];
asks.forEach(([re, lvl]) => assert.ok(has(re, lvl), "should ask: " + re));
assert.ok(!has(/^Sam's business costs/), "Sam entered his");
assert.ok(!has(/Oak St: .*material/), "Oak placed in service");
assert.ok(!has(/Bank balance on Dec 31/), "cash found");

// Answers clear the asks: a Note for a vacancy, a Debt forgiven item, a Note saying no partner money.
const d2 = base();
d2.items.push({ kind: "Note for Derrick", item: "Elm Ave sat empty May–Dec" }, { kind: "Debt forgiven", item: "Lender forgave a loan", amount: 16000 },
  { kind: "Note for Derrick", item: "No contributions or distributions in 2030" }, { kind: "Document", item: "7 Flip Ln sale closing statement" });
const R2 = T.build(d2);
assert.ok(!has(/Elm Ave: rent stops/, null, R2) && !has(/forgive or cut/, null, R2) && !has(/put money into/, null, R2) && !has(/Closing statement for the 7 Flip/, null, R2));
assert.ok(/Debt forgiven: Lender forgave a loan \(\$16,000\)/.test(T.emailBody(R2, {}, "Jack")) && /\nJack$/.test(T.emailBody(R2, {}, "Jack")));
// 2025 and earlier: the old $600 1099 line.
const d3 = base(); d3.year = 2025; d3.generatedAt = "2026-01-10T00:00:00Z";
assert.ok(has(/\$600 or more/, null, T.build(d3)) && has(/This is a past year/, null, T.build(d3)));
// A tab that couldn't be read is a "need", not an empty section.
const d4 = base(); d4.holdings = { error: "boom" };
assert.ok(has(/Couldn't read Owner Properties \(boom\)/, "need", T.build(d4)));
// Nothing entered: no "undefined" anywhere.
const d5 = base(); d5.blocks = [];
assert.strictEqual(T.build(d5).through, "No rent entered");

// Interest to Sam by loan group, and the rows to confirm with Jack.
assert.deepStrictEqual(R.samLoans.groups.map((g) => [g.group, g.count, g.paid, g.principal]), [["8%", 2, 266.67, 10000]]);
assert.deepStrictEqual(R.samLoans.paid.map((e) => e.confirm), [false, true]);
// Every missing item says where tapping it goes (except the past-year and no-P&L notes).
const go = (re) => R.missing.filter((x) => re.test(x.text))[0].go;
assert.deepStrictEqual(go(/SOLD NEED NUMBER/), { sheet: "Cap", cell: "E80" });
assert.deepStrictEqual(go(/^Jack's business costs/), { add: "Owner-paid expense", item: "", who: "Jack" });
assert.deepStrictEqual(go(/Quiet Ct was bought/), { add: "Document", item: "Quiet Ct purchase closing statement" });
assert.deepStrictEqual(go(/Elm Ave: rent stops/), { fix: "sale", name: "Elm Ave", sheet: "Owner Projects" });
assert.deepStrictEqual(go(/Dec 31 loan statements/).names, ["Pine Rd"]);
assert.ok(R.missing.every((x) => x.go), "every item is tappable");
// Once confirmed with Jack (a line added to the note), the payment drops off the to-confirm list.
const d6 = base(); d6.ownerLoans.ledger[1].note += " Confirmed with Jack (Sam, 2030-12-01).";
assert.ok(!T.build(d6).missing.some((x) => /confirm with Jack/.test(x.text)));

// Sheet rows: plain cells only, no net or capital total.
const S = T.sheetRows(R, { at: "Nov 1, 2030", pnl: "2030 P&L" });
assert.ok(S.rows.every((r) => r.every((c) => typeof c === "number" || typeof c === "string")));
assert.ok(!S.rows.some((r) => /Net before depreciation|Capital \(rehab/.test(r[0] || "")));
assert.strictEqual(S.rows.filter((r) => r[0] === "Total")[0][1], 23500);

// "Context for Derrick" in the email: purchase funding from Notes, each sale's costs and net, Sam's interest,
// P&L cell notes, Notes for Derrick verbatim, then everything still open.
const d7 = base();
d7.holdings[1].cashIn = 32000; d7.holdings[1].balanceAsOf = "2030-01-15";
d7.holdings[1].notes = "Bought Jan 15 for $120,000. Bank B loan $90,000 at closing. Cash in paid from the Oak St line of credit, wired 1/14. Value is a guess.";
d7.projects.push({ name: "9 Old Ave (rental sale)", close: "2030-06-01", price: 200000, payoff: 150000, done: true, costs: [{ label: "Seller concessions", amount: 3000 }, { label: "Tax proration", amount: 1234.5 }] });
d7.items.push({ kind: "Note for Derrick", item: "Elm Ave sat empty from May", note: "(not sold)" });
d7.pnlNotes = [{ cell: "Ops!C9", home: "Oak St", month: "Mar", text: "$500 judgment collection. Moved from General Business 12/1 (Sam)." }];
const R7 = T.build(d7), C = T.context(R7).join("\n"), E = T.emailBody(R7, {}, "Sam");
assert.ok(/Purchase: Pine Rd, closed 2030-01-15[\s\S]*Loan: \$90,000\.00 \(Bank B\)/.test(C), C);
assert.ok(/How the cash was funded: Cash in paid from the Oak St line of credit, wired 1\/14\./.test(C), "funding sentence only");
assert.ok(!/Value is a guess/.test(C));
assert.ok(/Placed in service: Mar 2030 \(first rent on the P&L\)/.test(C));
assert.ok(/Sale: 9 Old Ave \(rental sale\), closed 2030-06-01 \(a rental\)/.test(C) && /Sale: 7 Flip Ln \(flip\).*\(a flip\)/.test(C));
assert.ok(/- Tax proration: \$1,234\.50\n- Loan payoff: \$150,000\.00\n- Net to the Fund: \$45,765\.50/.test(C), "every cost column, then net");
assert.ok(/is net cash to the Fund, not the gain/.test(C));
assert.ok(/Open, to confirm with Jack: 2030-02-05/.test(C));
assert.ok(/- Ops!C9 \(Oak St, Mar\): \$500 judgment collection\./.test(C));
assert.ok(/- Elm Ave sat empty from May \(not sold\)/.test(C));
assert.ok(E.indexOf("P&L totals as entered") < E.indexOf("Context for Derrick:"), "totals, then context");
assert.ok(/Ops tab, rentals:\n- Rent: \$/.test(E), "totals by section");
assert.ok(E.indexOf("Still coming:") < 0, "no Inputs, no Still coming list (the page's checks aren't the email's)");

// Inputs: Still coming lists only Inputs not Received (or N/A); received ones show their value instead.
const d8 = base();
d8.items.push({ kind: "Input", item: "Dec 31 checking balance", who: "Bank", status: "Received", value: 1234.5, note: "", link: "" },
  { kind: "Input", item: "Roof holdback", who: "Sam", status: "Received", value: "refunded", note: "check came 1/9", link: "" },
  { kind: "Input", item: "Lender statement", who: "Bank", status: "Waiting", value: "", note: "", link: "" },
  { kind: "Input", item: "Debt forgiveness", who: "Sam", status: "N/A", value: "", note: "", link: "" });
d8.sales = { url: "u", rows: [["Sales"], ["Cash back is not the gain."], ["Line", "1 Elm St", "Source / note"], ["Type", "Rental", ""], ["Sale price", "$100,000"],
  ["Gain on the sale", "$25,000"], ["Each owner's 50% share of gain", "$12,500"], ["Loan payoff at closing", "$60,000"], ["Cash received in bank", "$35,000"], [], ["OPEN FOR DERRICK"], ["1", "Elm: depreciation."]] };
const R8 = T.build(d8), E8 = T.emailBody(R8, {}, "Sam"), still = E8.slice(E8.indexOf("Still coming:"));
assert.ok(R8.items.every((i) => i.kind !== "Input"), "Inputs stay out of Added by hand");
assert.ok(/Still coming:\n- Lender statement \(Bank\)$/m.test(still) && !/checking|holdback|forgiveness/.test(still), still);
assert.ok(/- Dec 31 checking balance: \$1,234\.50/.test(E8) && /- Roof holdback: refunded \(check came 1\/9\)/.test(E8) && /- Debt forgiveness: not applicable/.test(E8), "received show values");
assert.strictEqual(T.inputStatus(R8).text, "1 item still coming");
d8.items[d8.items.length - 2].status = "Received";
assert.strictEqual(T.inputStatus(T.build(d8)).text, "Ready to send");
assert.ok(/Sales and gains \(from the Sales tab; estimate — Derrick computes final\):/.test(E8), "labelled estimate");
assert.ok(/1 Elm St: Rental\n- Sale price: \$100,000\n- Gain on the sale: \$25,000\n- Each owner's 50% share of gain: \$12,500\n- Cash back \(not the gain\): Loan payoff at closing \$60,000; Cash received in bank \$35,000/.test(E8), "sheet labels and figures");
assert.ok(/Open for Derrick \(Sales tab\):\n- Elm: depreciation\./.test(E8));
assert.ok(!/Sale: 9 Old Ave/.test(E8), "with a Sales tab, sales come from it only");
// No number is typed into the email template: its source has no dollar amounts or 3+ digit literals.
["emailBody", "salesLines", "totalsLines", "context"].forEach(function (f) {
  const src = require("fs").readFileSync(__dirname + "/../dashboard/tax.js", "utf8"), at = src.indexOf("function " + f + "(");
  const body = src.slice(at, src.indexOf("\n  }\n", at)).replace(/\b(1065|1098|1099)s?\b/g, "form"); // form names, not figures
  assert.ok(!/\$\s?\d/.test(body.replace(/"\$"/g, "")) && !/[^\w.]\d{3,}/.test(body), f + " has a hand-typed number");
});
assert.ok(!R7.flips.some((h) => /Old Ave/.test(h.name)), "a rental sale isn't a flip");

// sales(): the P&L's Sales tab, picked by label. Made-up sales only (public repo).
const SL = T.sales({ url: "u", rows: [
  ["2026 Property Sales (estimates)"], ["Cash back is NOT the gain."],
  ["Line", "1 Elm St", "2 Oak Rd", "Source / note"],
  ["Type", "Rental", "Flip", "note"], ["SALE"], ["Sale price", "$100,000", "$90,000", ""], ["Amount realized", "$95,000", "$85,000"],
  ["BASIS"], ["Adjusted basis", "$70,000", "$80,000"], ["GAIN"], ["Gain on the sale", "$25,000", "$5,000"],
  ["  Depreciation recapture (taxed up to 25%)", "$3,000", "$0"], ["  Remaining gain", "$22,000", "$5,000"],
  ["Each owner's 50% share of gain", "$12,500", "$2,500"], ["Set aside for tax (Sam, ~20%)", "$2,500", "$500"], [],
  ["CASH"], ["Loan payoff at closing", "$60,000", "$50,000"], ["Cash to Fund per ALTA", "$35,000", "$35,000"], ["Cash received in bank", "$35,000", "$33,000"], [],
  ["OPEN FOR DERRICK"], ["1", "Elm: depreciation this year."], ["2", "Oak: ordinary vs capital."], ["", ""],
] });
assert.strictEqual(SL.list.length, 2, "two sales; the note column isn't one");
assert.strictEqual(JSON.stringify(SL.list[1]), JSON.stringify({ name: "2 Oak Rd", type: "Flip", price: "$90,000", realized: "$85,000", basis: "$80,000", gain: "$5,000",
  recapture: "$0", remaining: "$5,000", share: "$2,500", setAside: "$500", payoff: "$50,000", cash: "$33,000" }));
assert.strictEqual(JSON.stringify(SL.open), JSON.stringify(["Elm: depreciation this year.", "Oak: ordinary vs capital."]));
assert.strictEqual(T.sales(null).list.length, 0, "no Sales tab, no sales");

console.log("tax tests passed");
