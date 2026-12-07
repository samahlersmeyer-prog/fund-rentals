/*
 * The Fund · year-end organizer for Derrick (1065 + K-1s). Pure functions, no DOM.
 * Loaded in the page as window.FundTax; tested in node (tests/tax.test.js).
 *
 * build(d) takes getTaxData's answer and returns the organizer: the P&L totals as entered, by home and by section,
 * flips kept apart from rentals, sales and purchases, loans, Sam's loans and the interest paid to him, hand-entered
 * items, and the "still missing" list (the questions Derrick asked in 2024 and 2025, checked against our data).
 * It reports what the sheets say and never decides tax treatment (capital vs repair, flip as inventory, depreciation,
 * the principal/interest split): those are Derrick's. Anything it can't find goes on the list, never into a total.
 */
(function (root) {
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var PARTNERS = [{ name: "Sam", share: 0.5 }, { name: "Jack", share: 0.5 }]; // as on the 2023–2025 K-1s
  // Column headers that name the same home differently on different P&L tabs.
  var ALIASES = { clum: "cle elum", "5329 bluffton": "5326 bluffton" };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function total(a) { return arr(a).reduce(function (t, x) { return t + (+x || 0); }, 0); }
  function r2(n) { return Math.round(n * 100) / 100; }
  // A home name as whole words: "5330 Bluffton Road" → ["5330", "bluffton"]; "7329 Butt Rd (flip)" → ["7329", "butt"].
  function words(name) {
    var s = String(name || "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/\b(road|rd|street|st|avenue|ave|drive|dr|court|ct|lane|ln|place|pl)\b\.?/g, " ")
      .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
    return (ALIASES[s] || s).split(" ").filter(Boolean);
  }
  function key(name) { return words(name).join(""); }
  // Same home when every word of the shorter name is a whole word of the longer one: "Butt Road" = "7329 Butt Rd (flip)",
  // but "100 Elm" ≠ "1100 Elm Ave" and "3414 Addison" ≠ "3418 Addison".
  function same(a, b) {
    var x = words(a), z = words(b);
    if (!x.length || !z.length) return false;
    var s = x.length <= z.length ? x : z, l = s === x ? z : x;
    return s.every(function (w) { return l.indexOf(w) >= 0; });
  }
  function inYear(ymd, y) { return /^\d{4}/.test(ymd || "") && +String(ymd).slice(0, 4) === y; }
  // Schedule L needs Dec 31 balances: a balance dated Dec 31, or a January statement (which shows the Dec 31 balance).
  function yearEnd(ymd, y) { var s = String(ymd || "").slice(0, 10); return s === y + "-12-31" || (s >= (y + 1) + "-01-01" && s <= (y + 1) + "-01-31"); }
  var KIND = {
    income: /rental income|^income$/i, deposit: /secur|deposit/i, loan: /loan/i,
    sale: /gain|sale/i, upfront: /up ?front|purchase|acquisition/i, rehab: /material|labor/i,
  };
  var SOURCES = { blocks: "the P&L", holdings: "Owner Properties", balanceSheet: "Owner Balance Sheet", cash: "Owner Balances", projects: "Owner Projects",
    tenants: "Owner Tenants", ownerLoans: "Owner Loans", items: "Owner Tax Items", pnlNotes: "the P&L's cell notes" };

  function build(d) {
    var y = +d.year, out = { year: y, missing: [], partners: PARTNERS };
    // go: how to fix it. {fix: …} opens a small form right under the item (fix: "loans", "debts", "cash", "sale", "done",
    // "confirm", "person", "money"); {add, item, who} is the Added-by-hand form filled in; {sheet, cell} links to that
    // sheet tab (and cell) for things that live in the P&L itself.
    var need = function (text, where, go) { out.missing.push({ lvl: "need", text: text, where: where || "", go: go || null }); };
    var check = function (text, where, go) { out.missing.push({ lvl: "check", text: text, where: where || "", go: go || null }); };
    // A tab that couldn't be read is said out loud, never shown as an empty section.
    Object.keys(SOURCES).forEach(function (k) { if (d[k] && d[k].error) need("Couldn't read " + SOURCES[k] + " (" + d[k].error + "), so what comes from it is missing below. Refresh, or check the sheet.", SOURCES[k], { sheet: SOURCES[k] }); });
    if (!d.pnl) need("There's no P&L for " + y + " in the portal's list of P&Ls.", "PNL_PAST in owner-dashboard/Code.gs");
    var thisYear = d.generatedAt ? +String(d.generatedAt).slice(0, 4) : y;
    if (y < thisYear) check("This is a past year. Loan balances, Sam's balance and the deposits on file are today's, not Dec 31, " + y + ".", "");
    var items = arr(d.items).filter(function (i) { return i.kind !== "Input"; });
    out.inputs = arr(d.items).filter(function (i) { return i.kind === "Input"; });
    out.salesTab = sales(d.sales && !d.sales.error ? d.sales : null);
    var itemsOf = function (kind) { return items.filter(function (i) { return i.kind === kind; }); };
    var noted = function (re) { return itemsOf("Note for Derrick").some(function (i) { return re.test(i.item + " " + i.note); }); };
    var doc = function (name, re) { return itemsOf("Document").some(function (i) { return same(i.item, name) && re.test(i.item + " " + i.note); }); };

    // Flips: any home in Owner Projects. Kept out of the rental (8825) totals; Derrick decides how they're taxed.
    var projects = arr(d.projects);
    // A project named as a rental ("1213 Oakdale (rental sale)") is a rental being sold, not a flip.
    var flipOf = function (name) { return projects.filter(function (p) { return same(p.name, name) && !/rental/i.test(p.name); })[0] || null; };

    // ---- each home's year, by P&L section ----
    var homes = {}, order = [];
    var home = function (name) {
      var k = /general business/i.test(name) ? "gb" : key(name);
      if (!homes[k]) { homes[k] = { key: k, name: k === "gb" ? "General business" : name, ops: {}, cap: {}, income: 0, deposits: 0, depositMonths: MONTHS.map(function () { return 0; }), months: MONTHS.map(function () { return 0; }) }; order.push(k); }
      return homes[k];
    };
    var opsLabels = [], capLabels = [], biz = [], ties = [];
    var samLedger = d.ownerLoans && !d.ownerLoans.error && arr(d.ownerLoans.ledger).length;
    out.samInCap = 0;
    blocks(d).forEach(function (b) {
      arr(b.flags).forEach(function (f) { var at = String(f.cell || "").split("!"); need(f.prop + ", " + f.month + ": the P&L says \"" + f.text + "\" where a number goes.", f.cell, { sheet: at[0], cell: at[1] }); });
      if (b.biz) { arr(b.props).forEach(function (p) { var t = total(p.months); if (t) biz.push({ name: p.name, amount: r2(t) }); }); return; }
      var labels = b.cap ? capLabels : opsLabels, sum = 0;
      arr(b.props).forEach(function (p) {
        var t = total(p.months);
        sum += t;
        if (!t) return;
        var h = home(p.name);
        if (!b.cap && KIND.income.test(b.label)) { h.income += t; p.months.forEach(function (m, i) { h.months[i] += +m || 0; }); return; }
        if (!b.cap && KIND.deposit.test(b.label)) { h.deposits += t; p.months.forEach(function (m, i) { h.depositMonths[i] += +m || 0; }); return; }
        // Cap loan payments under General Business are the Fund's interest to Sam: shown once, in Sam's section.
        if (b.cap && h.key === "gb" && KIND.loan.test(b.label) && samLedger) { out.samInCap += t; return; }
        var bag = b.cap ? h.cap : h.ops;
        bag[b.label] = (bag[b.label] || 0) + t;
        if (labels.indexOf(b.label) < 0) labels.push(b.label);
      });
      if (b.totals && Math.abs(sum - total(b.months)) > 1) ties.push({ tab: b.tab, text: b.tab + ", " + b.label + ": the homes add to " + money(sum) + " but the Totals column says " + money(total(b.months)) });
    });
    var all = order.map(function (k) { return homes[k]; }).filter(function (h) { return h.income || h.deposits || Object.keys(h.ops).length || Object.keys(h.cap).length; });
    all.forEach(function (h) {
      h.loans = total(Object.keys(h.ops).filter(function (l) { return KIND.loan.test(l); }).map(function (l) { return h.ops[l]; }));
      h.other = total(Object.keys(h.ops).filter(function (l) { return !KIND.loan.test(l); }).map(function (l) { return h.ops[l]; }));
      h.flip = h.key !== "gb" ? flipOf(h.name) : null;
    });
    out.homes = all.filter(function (h) { return !h.flip; });
    out.flips = all.filter(function (h) { return h.flip; });
    out.opsLabels = opsLabels; out.capLabels = capLabels; out.biz = biz;
    var sumOf = function (list, f) { return total(list.map(f)); };
    out.totals = {
      income: sumOf(out.homes, function (h) { return h.income; }),
      deposits: sumOf(out.homes, function (h) { return h.deposits; }),
      loans: sumOf(out.homes, function (h) { return h.loans; }),
      other: sumOf(out.homes, function (h) { return h.other; }),
    };
    out.ops = {}; opsLabels.forEach(function (l) { out.ops[l] = sumOf(out.homes, function (h) { return h.ops[l] || 0; }); });
    out.cap = {}; capLabels.forEach(function (l) { out.cap[l] = sumOf(out.homes, function (h) { return h.cap[l] || 0; }); });

    // Months entered: the last month with any rent. Derrick needs all twelve.
    var inc = MONTHS.map(function (_, i) { return sumOf(all, function (h) { return h.months[i]; }); });
    out.monthsIn = 0; inc.forEach(function (v, i) { if (v) out.monthsIn = i + 1; });
    out.through = out.monthsIn ? (out.monthsIn < 12 ? "Jan–" + MONTHS[out.monthsIn - 1] + " entered" : "Full year") : "No rent entered";
    if (d.pnl && out.monthsIn < 12) need("The P&L has rent through " + (out.monthsIn ? MONTHS[out.monthsIn - 1] : "no month yet") + ". Enter " + (out.monthsIn ? MONTHS[out.monthsIn] + (out.monthsIn < 11 ? "–Dec" : "") : "the year") + " before sending.", "Ops tab", { sheet: "Ops" });
    if (d.allocate && +d.allocate > 0) need(d.allocate + " amount" + (d.allocate > 1 ? "s are" : " is") + " still marked TO ALLOCATE (not split to a home yet).", "Money → To-dos", { fix: "money" });
    ties.forEach(function (t) { check(t.text + ".", "P&L", { sheet: t.tab }); });
    var gb = homes.gb;
    if (gb && gb.income) check(money(gb.income) + " of rent is booked to General Business. Which home was it? Form 8825 lists rent by home.", "Ops tab, Rental Income", { sheet: "Ops" });

    // ---- sales: only projects marked Done with a close date this year ----
    out.sales = [];
    projects.forEach(function (p) {
      if (!inYear(p.close, y)) return;
      if (!p.done) { check(p.name + ": target close " + p.close + " but not marked Done. Did it close? Check Done once it funds.", "Owner Projects", { fix: "done", name: p.name, sheet: "Owner Projects" }); return; }
      // costList: every closing-cost column by name (older servers send only the three fixed ones).
      var list = arr(p.costs).length ? arr(p.costs) : [["Buyer agent fee", p.agent], ["Seller concessions", p.concessions], ["Other closing costs", p.other]].filter(function (c) { return c[1]; }).map(function (c) { return { label: c[0], amount: c[1] }; });
      var costs = r2(total(list.map(function (c) { return c.amount; })));
      out.sales.push({ name: p.name, date: p.close, price: p.price, costs: costs, costList: list, payoff: p.payoff, net: r2((p.price || 0) - costs - (p.payoff || 0)),
        rental: /rental/i.test(p.name) || (!/flip/i.test(p.name) && arr(d.holdings).some(function (h) { return same(h.name, p.name); })) });
    });
    var sold = function (name) { return out.sales.some(function (s) { return same(s.name, name); }); };
    out.sales.forEach(function (s) { if (!doc(s.name, /sale|sold|sell/i)) need("Closing statement for the " + s.name + " sale (" + s.date + ").", "Add a Document with \"sale\" in it", { add: "Document", item: s.name + " sale closing statement" }); });
    all.forEach(function (h) {
      // A number on a Cap "gain/sale" row isn't a sale price (2025's Violet row was neither): ask what it is.
      Object.keys(h.cap).forEach(function (l) { if (KIND.sale.test(l) && h.cap[l] && !sold(h.name)) check(h.name + ": the Cap tab's \"" + l + "\" row shows " + money(h.cap[l]) + ". What is it? If the home sold, add the sale to Owner Projects.", "Cap tab", { sheet: "Cap" }); });
      // Rent that stops for good: sold or sitting empty. Either answer clears it.
      var last = -1, first = -1;
      h.months.forEach(function (v, i) { if (v > 0) { last = i; if (first < 0) first = i; } });
      h.firstRent = first;
      if (h.key === "gb" || h.flip || last < 0 || out.monthsIn - 1 - last < 2 || sold(h.name) || noted(new RegExp(words(h.name).join("|"), "i"))) return;
      check(h.name + ": rent stops after " + MONTHS[last] + ". If it sold, add the sale to Owner Projects (closing statement, price, date, payoff). If it sat empty, add a Note for Derrick saying so.", "Owner Projects", { fix: "sale", name: h.name, sheet: "Owner Projects" });
    });

    // ---- purchases: homes acquired this year (with or without P&L activity) or with up-front capital ----
    var holdings = arr(d.holdings).filter(function (h) { return !h.acquired || String(h.acquired).slice(0, 10) <= y + "-12-31"; });
    out.purchases = [];
    var bought = function (name, date, cost, upfront, firstRent) {
      var p = out.purchases.filter(function (x) { return same(x.name, name); })[0];
      if (p) { p.date = p.date || date; p.cost = p.cost || cost; p.upfront += upfront; p.firstRent = p.firstRent || firstRent; return; }
      out.purchases.push({ name: name, date: date || "", cost: cost || null, upfront: upfront || 0, firstRent: firstRent || "" });
    };
    holdings.forEach(function (h) { if (inYear(h.acquired, y)) bought(h.name, h.acquired, h.cost, 0, ""); });
    all.forEach(function (h) {
      var up = total(Object.keys(h.cap).filter(function (l) { return KIND.upfront.test(l); }).map(function (l) { return h.cap[l]; }));
      if (up || out.purchases.some(function (p) { return same(p.name, h.name); })) bought(h.name, "", null, up, h.firstRent >= 0 ? MONTHS[h.firstRent] : "");
    });
    out.purchases.forEach(function (p) {
      p.hold = holdings.filter(function (h) { return same(h.name, p.name); })[0] || null;
      if (!doc(p.name, /purchase|bought|buy/i)) need(p.name + " was bought in " + y + ": the purchase closing statement (price, loan, closing costs) and how the cash at closing was paid for" + (p.firstRent ? "; rent starts " + p.firstRent : "") + ".", "Add a Document with \"purchase\" in it", { add: "Document", item: p.name + " purchase closing statement" });
    });

    // ---- rehab on homes we keep: Derrick decides repair or improvement ----
    out.rehab = [];
    out.homes.forEach(function (h) {
      var amt = total(Object.keys(h.cap).filter(function (l) { return KIND.rehab.test(l); }).map(function (l) { return h.cap[l]; }));
      if (!amt || h.key === "gb") return;
      var placed = itemsOf("Placed in service").filter(function (i) { return same(i.item, h.name); })[0];
      out.rehab.push({ name: h.name, amount: amt, placed: placed ? (placed.date || placed.note || "entered") : "" });
      if (!placed && !out.purchases.some(function (p) { return same(p.name, h.name); })) check(h.name + ": " + money(amt) + " of material and labor on the Cap tab. What was the work, and when was it done? Derrick decides repair or improvement.", "Add a Placed in service item or a Note", { add: "Placed in service", item: h.name });
    });

    // ---- loans on the homes ----
    out.loans = holdings.filter(function (h) { return h.lender || h.balance; }).map(function (h) {
      return { name: h.name, lender: h.lender, balance: h.balance, asOf: h.balanceAsOf, rate: h.rate, yearEnd: yearEnd(h.balanceAsOf, y) };
    });
    var stale = out.loans.filter(function (l) { return !l.yearEnd && !sold(l.name); });
    if (stale.length) need("Dec 31 loan statements and Form 1098s for " + stale.length + " loan" + (stale.length > 1 ? "s" : "") + ": " + stale.map(function (l) { return l.name + (l.lender ? " (" + l.lender + ")" : ""); }).join(", ") + ". Then update Balance and Balance as of.", "Owner Properties", { fix: "loans", names: stale.map(function (l) { return l.name; }), sheet: "Owner Properties" });
    out.flips.forEach(function (h) { if (!doc(h.name, /1098|loan/i)) check(h.name + " (flip): its loan's 1098 or interest paid, and the loan payoff at sale.", "Add a Document", { add: "Document", item: h.name + " loan 1098" }); });

    // ---- other debts and cash (Owner Balance Sheet, Owner Balances) ----
    out.debts = arr(d.balanceSheet).filter(function (r) { return r.kind === "debt" && r.amount != null && !/interest owed/i.test(r.item); });
    var staleDebt = out.debts.filter(function (r) { return r.amount && !yearEnd(r.asOf, y); });
    if (staleDebt.length) need("Dec 31 balances for " + staleDebt.map(function (r) { return r.item; }).join(", ") + ".", "Owner Balance Sheet", { fix: "debts", names: staleDebt.map(function (r) { return r.item; }), sheet: "Owner Balance Sheet" });
    out.cash = arr(d.cash).filter(function (c) { return String(c.asOf).slice(0, 10) === y + "-12-31"; }).pop() || null;
    if (!out.cash) need("Bank balance on Dec 31, " + y + " (Bippus checking statement).", "Cash on hand (top of the page)", { fix: "cash" });

    // ---- deposits: taken and given back this year (P&L), held at the start (Owner Balance Sheet) ----
    var held = arr(d.balanceSheet).filter(function (r) { return r.kind === "deposit" && r.amount != null; })[0];
    out.depositsStart = held && inYear(held.asOf, y - 1) && yearEnd(held.asOf, y - 1) ? held.amount : null;
    out.depositsEnd = out.depositsStart == null ? null : r2(out.depositsStart + out.totals.deposits);
    var back = out.homes.filter(function (h) { return h.depositMonths.some(function (v) { return v < 0; }); });
    check((back.length ? back.map(function (h) { return h.name + " (" + money(total(h.depositMonths.filter(function (v) { return v < 0; }))) + ")"; }).join(", ") + ": deposits came off the books. For each, was it returned, kept for damage or unpaid rent, or used as last month's rent? "
      : "Was any deposit kept for damage or unpaid rent, or used as last month's rent? ") + "Kept or applied deposits count as rent.", "Add a Note for Derrick", { add: "Note for Derrick", item: "Deposits: " });

    // ---- Sam's loans to the Fund and the interest the Fund paid him ----
    var L = d.ownerLoans && !d.ownerLoans.error ? d.ownerLoans : null;
    out.samLoans = null;
    if (L) {
      var led = arr(L.ledger).filter(function (e) { return inYear(e.date, y); });
      var paid = led.filter(function (e) { return /^interest paid/i.test(e.entry); });
      out.samLoans = {
        principal: total(arr(L.loans).map(function (l) { return l.balance; })),
        newThisYear: arr(L.loans).filter(function (l) { return inYear(l.lent, y); }),
        interestPaid: r2(total(paid.map(function (e) { return e.amount; }))), paid: paid, url: L.url,
      };
      // By rate group ("7% loans", "8.75% loans"): principal, payments and interest paid this year.
      var names = []; paid.forEach(function (e) { if (names.indexOf(e.group) < 0) names.push(e.group); });
      arr(L.loans).forEach(function (l) { if (l.rate == null) return; var g = r2(l.rate * 100) + "% loans"; if (!names.some(function (n) { return Math.abs(parseFloat(n) - l.rate * 100) < 0.001; })) names.push(g); });
      out.samLoans.groups = names.map(function (g) {
        var rate = parseFloat(g), mine = paid.filter(function (e) { return e.group === g; });
        return { group: g, principal: r2(total(arr(L.loans).filter(function (l) { return l.rate != null && Math.abs(l.rate * 100 - rate) < 0.001; }).map(function (l) { return l.balance; }))),
          count: mine.length, paid: r2(total(mine.map(function (e) { return e.amount; }))) };
      });
      out.samLoans.paid.forEach(function (e) { e.confirm = !/confirmed with jack/i.test(e.note) && ((e.status && !/^confirmed$/i.test(e.status)) || /confirm with jack|ask jack/i.test(e.note)); });
      var unsure = paid.filter(function (e) { return e.confirm; });
      if (unsure.length) check(unsure.length + " interest payment" + (unsure.length > 1 ? "s" : "") + " to Sam in " + y + " still to confirm with Jack before the total (" + money(out.samLoans.interestPaid) + ") goes to Derrick.", "Owner Loans tab", { fix: "confirm", sheet: "Owner Loans" });
    }

    // ---- partner money, debt forgiven, 1099s, owner-paid costs ----
    out.items = items;
    out.pnlNotes = arr(d.pnlNotes);
    if (!itemsOf("Contribution").length && !itemsOf("Distribution").length && !noted(/contribut|distribut|put (money )?in|took (money )?out/i))
      check("Did Sam or Jack put money into the Fund or take any out in " + y + ", apart from Sam's loans? Add Contribution or Distribution items, or a Note for Derrick saying none.", "Added by hand", { add: "Note for Derrick", item: "No contributions or distributions in " + y });
    if (!itemsOf("Debt forgiven").length && !noted(/forgiv|cancel/i)) check("Did any lender forgive or cut what the Fund owed in " + y + "? Add a Debt forgiven item (Derrick reports it), or a Note saying none.", "Added by hand", { add: "Debt forgiven", item: "" });
    var limit = y >= 2026 ? "$2,000" : "$600"; // payments after Dec 31, 2025: $2,000 (Federal Register 2026-07519)
    if (!itemsOf("Contractor (1099)").length) check("Anyone paid " + limit + " or more for work in " + y + " (contractors, handymen)? List each with the total; 1099-NECs are due Jan 31. Lawyers: ask Derrick.", "Add Contractor (1099) items", { add: "Contractor (1099)", item: "" });
    PARTNERS.forEach(function (p) {
      if (!itemsOf("Owner-paid expense").some(function (i) { return words(i.who)[0] === p.name.toLowerCase(); }))
        need(p.name + "'s business costs paid personally (phone, Wi-Fi, computer, software, miles driven). Derrick asked for these in 2025.", "Add Owner-paid expense items", { add: "Owner-paid expense", item: "", who: p.name });
    });
    if (!d.preparer || d.preparer.error) check("Add Derrick under People with type Accountant so Email Derrick fills in his address.", "People", { fix: "person" });
    return out;
  }
  function blocks(d) { return arr(d.blocks); }
  function money(n) { var a = Math.abs(n || 0), s = "$" + a.toLocaleString("en-US", { maximumFractionDigits: 0 }); return n < 0 ? "−" + s : s; }
  function pctTxt(r) { return r == null ? "" : r2(r * 100) + "%"; }

  /** The organizer as rows for the "Tax package YEAR" sheet tab. heads are 1-based row numbers to bold. */
  function sheetRows(P, meta) {
    var rows = [], heads = [];
    var head = function (t) { rows.push([]); rows.push([t]); heads.push(rows.length); };
    var put = function (r) { rows.push(r); };
    var hdr = function (r) { rows.push(r); heads.push(rows.length); };
    rows.push(["The Fund Worldwide, LLC: " + P.year + " organizer for Derrick"]); heads.push(1);
    put(["P&L totals as entered (" + (meta && meta.pnl || "P&L") + "), built " + (meta && meta.at || "") + ". These are bookkeeping totals, not tax figures: Derrick decides treatment."]);
    put(["Partners: " + P.partners.map(function (p) { return p.name + " " + p.share * 100 + "%"; }).join(", ") + "."]);
    if (P.missing.length) { head("Still missing or to check (" + P.missing.length + ")"); P.missing.forEach(function (m) { put([(m.lvl === "need" ? "Needed: " : "Check: ") + m.text]); }); }
    var notes = P.items.filter(function (i) { return i.kind === "Note for Derrick"; });
    if (notes.length) { head("Notes for Derrick"); notes.forEach(function (i) { put([i.item, i.note || ""]); }); }
    head("Rentals: rent and costs by home (" + P.through + ")");
    hdr(["Home", "Rent"].concat(P.opsLabels, ["Deposits in (out)"]));
    P.homes.forEach(function (h) { put([h.name, r2(h.income)].concat(P.opsLabels.map(function (l) { return r2(h.ops[l] || 0); }), [r2(h.deposits)])); });
    hdr(["Total", r2(P.totals.income)].concat(P.opsLabels.map(function (l) { return r2(P.ops[l]); }), [r2(P.totals.deposits)]));
    put(["Loan payments are principal and interest together; the 1098s split them."]);
    if (P.biz.length) { head("General business detail (Gen Biz tab)"); P.biz.forEach(function (b) { put([b.name, b.amount]); }); }
    var capHomes = P.homes.filter(function (h) { return Object.keys(h.cap).length; });
    if (capHomes.length) {
      head("Rentals: Cap tab by home (as entered)");
      hdr(["Home"].concat(P.capLabels));
      capHomes.forEach(function (h) { put([h.name].concat(P.capLabels.map(function (l) { return r2(h.cap[l] || 0); }))); });
    }
    if (P.samInCap) put(["Cap tab loan payments under General Business (" + money(P.samInCap) + ") are the Fund's interest to Sam; they're listed once, under Loans from Sam."]);
    P.flips.forEach(function (h) {
      head("Flip: " + h.name + " (Derrick decides treatment)");
      Object.keys(h.ops).concat(Object.keys(h.cap)).forEach(function (l) { put([l, r2(h.ops[l] || h.cap[l] || 0)]); });
      if (h.income) put(["Rent", r2(h.income)]);
    });
    if (P.sales.length) { head("Sales (Owner Projects, marked Done)"); hdr(["Home", "Closed", "Sale price", "Selling costs", "Loan payoff"]); P.sales.forEach(function (s) { put([s.name, s.date, s.price || "", s.costs || "", s.payoff || ""]); }); }
    if (P.purchases.length) { head("Purchases"); hdr(["Home", "Acquired", "Price", "Cash at closing (Cap)", "First rent"]); P.purchases.forEach(function (p) { put([p.name, p.date, p.cost || "", r2(p.upfront || 0), p.firstRent]); }); }
    if (P.rehab.length) { head("Material and labor on homes we keep"); P.rehab.forEach(function (r) { put([r.name, r2(r.amount), r.placed ? "In service: " + r.placed : ""]); }); }
    head("Loans on the homes");
    hdr(["Home", "Lender", "Balance", "As of", "Rate", "Dec 31?"]);
    P.loans.forEach(function (l) { put([l.name, l.lender || "", l.balance == null ? "" : l.balance, l.asOf || "", pctTxt(l.rate), l.yearEnd ? "Yes" : "No: need Dec 31 statement"]); });
    if (P.debts.length) { head("Other debts (Owner Balance Sheet)"); hdr(["Item", "Balance", "As of", "Rate"]); P.debts.forEach(function (r) { put([r.item, r.amount, r.asOf || "", pctTxt(r.rate)]); }); }
    head("Cash and deposits");
    put(["Bank balance Dec 31", P.cash ? P.cash.amount : "Missing"]);
    if (P.depositsStart != null) { put(["Deposits held at the start of the year", P.depositsStart]); put(["Deposits taken in less given back (P&L)", r2(P.totals.deposits)]); put(["Deposits held at year end", P.depositsEnd]); }
    if (P.samLoans) {
      head("Loans from Sam (partner)");
      put(["Principal owed to Sam (Owner Loans, today)", r2(P.samLoans.principal)]);
      put(["Interest the Fund paid Sam in " + P.year, P.samLoans.interestPaid]);
      P.samLoans.groups.forEach(function (g) { put(["  " + g.group + ": " + g.count + " payment" + (g.count === 1 ? "" : "s") + " (principal " + money(g.principal) + ")", g.paid]); });
      P.samLoans.newThisYear.forEach(function (l) { put(["New loan " + l.lent, l.amount, pctTxt(l.rate)]); });
      P.samLoans.paid.forEach(function (e) { put([e.date + ", " + e.group, e.amount, e.confirm ? "Confirm with Jack" : e.status, e.note]); });
    }
    if (P.inputs.length) { head("Inputs"); hdr(["Item", "Owner", "Status", "Value", "Note", "Source"]); P.inputs.forEach(function (i) { put([i.item, i.who || "", i.status, i.value === "" ? "" : i.value, i.note || "", i.link || ""]); }); }
    var groups = {};
    P.items.forEach(function (i) { if (i.kind !== "Note for Derrick") (groups[i.kind] = groups[i.kind] || []).push(i); });
    Object.keys(groups).forEach(function (k) { head(k); groups[k].forEach(function (i) { put([i.item, i.amount == null ? "" : i.amount, i.date || "", i.who || "", i.link || "", i.note || ""]); }); });
    return { rows: rows, heads: heads };
  }

  /**
   * "Context for Derrick": the story behind the numbers, from what the page already loaded. Plain text lines, so the
   * same thing goes in the email and the copy box. Each group says what's known and names what isn't.
   */
  function context(P) {
    var L = [], y = P.year, m2 = function (n) { return "$" + (+n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var docFor = function (name, re) { return P.items.filter(function (i) { return i.kind === "Document" && same(i.item, name) && re.test(i.item + " " + i.note); })[0]; };
    var cite = function (d) { return d ? d.item + (d.link ? " (" + d.link + ")" : "") : "not added yet"; };
    P.purchases.forEach(function (p) {
      var h = p.hold || {}, notes = String(h.notes || "");
      // The loan at closing: "loan $..." in Notes, else the balance if it's dated the day it was bought.
      var lm = /loan[^$.]{0,30}\$([\d,]+(?:\.\d+)?)/i.exec(notes), loan = lm ? +lm[1].replace(/,/g, "") : h.balance != null && h.balanceAsOf === h.acquired ? h.balance : null;
      var fund = notes.replace(/\.\s+(?=[A-Z])/g, ".\u0001").split("\u0001").filter(function (x) { return /paid from|funded|line of credit|that line|transferred|wired|borrowed/i.test(x); });
      var placed = P.items.filter(function (i) { return i.kind === "Placed in service" && same(i.item, p.name); })[0];
      L.push("", "Purchase: " + p.name + (p.date ? ", closed " + p.date : ""));
      L.push("- Price: " + (p.cost ? m2(p.cost) : "not on Owner Properties"));
      L.push("- Loan: " + (loan != null ? m2(loan) + (h.lender ? " (" + h.lender + ")" : "") : "not recorded; see the closing statement"));
      L.push("- Cash in: " + (h.cashIn != null ? m2(h.cashIn) : p.upfront ? m2(p.upfront) + " (Cap tab, up-front capital)" : "not recorded"));
      L.push("- How the cash was funded: " + (fund.length ? fund.join(" ") : "not written down yet (Owner Properties, Notes)"));
      L.push("- Placed in service: " + (placed ? (placed.date ? MONTHS[+placed.date.slice(5, 7) - 1] + " " + placed.date.slice(0, 4) : placed.note || placed.item) : p.firstRent ? p.firstRent + " " + y + " (first rent on the P&L)" : "not recorded yet"));
      L.push("- Closing statement: " + cite(docFor(p.name, /purchase|bought|buy/i)));
    });
    var homesAll = P.homes.concat(P.flips);
    (P.salesTab.list.length ? [] : P.sales).forEach(function (s) {
      var h = homesAll.filter(function (x) { return same(x.name, s.name); })[0];
      var gain = h ? total(Object.keys(h.cap).filter(function (l) { return /gain|sale/i.test(l); }).map(function (l) { return h.cap[l]; })) : 0;
      L.push("", "Sale: " + s.name + ", closed " + s.date + " (" + (s.rental ? "a rental" : "a flip") + ")");
      L.push("- Price: " + m2(s.price));
      s.costList.forEach(function (c) { L.push("- " + c.label + ": " + m2(c.amount)); });
      L.push("- Loan payoff: " + m2(s.payoff));
      L.push("- Net to the Fund: " + m2(s.net));
      L.push("- " + (gain ? "The P&L's Capital Gains (sales) figure for this home (" + m2(gain) + ")" : "Any Capital Gains (sales) figure in the P&L for this home") + " is net cash to the Fund, not the gain.");
      L.push("- Closing statement: " + cite(docFor(s.name, /sale|sold|sell/i)));
    });
    if (P.samLoans) {
      var S = P.samLoans, open = S.paid.filter(function (e) { return e.confirm; });
      L.push("", "Interest the Fund paid Sam in " + y + ": " + m2(S.interestPaid));
      S.groups.filter(function (g) { return g.count; }).forEach(function (g) { L.push("- " + g.group + ": " + m2(g.paid) + " (" + g.count + " payment" + (g.count === 1 ? "" : "s") + ")"); });
      open.forEach(function (e) { L.push("- Open, to confirm with Jack: " + e.date + ", " + e.group + ", " + m2(e.amount) + (e.note ? " (" + e.note + ")" : "")); });
    }
    if (P.pnlNotes.length) {
      L.push("", "Notes on P&L cells");
      P.pnlNotes.forEach(function (n) { L.push("- " + n.cell + (n.home || n.month ? " (" + [n.home, n.month].filter(Boolean).join(", ") + ")" : "") + ": " + n.text); });
    }
    var notes = P.items.filter(function (i) { return i.kind === "Note for Derrick"; });
    if (notes.length) {
      L.push("", "Notes for Derrick");
      notes.forEach(function (i) { L.push("- " + i.item + (i.note ? " " + i.note : "")); });
    }
    return L.length ? ["Context for Derrick:"].concat(L) : [];
  }

  /** Inputs not in yet (Waiting): what "Still coming" lists. Received and N/A are done. */
  function inputsLeft(P) { return arr(P.inputs).filter(function (i) { return i.status !== "Received" && i.status !== "N/A"; }); }
  /** "Ready to send" once every Input is Received or N/A, else how many are still coming. */
  function inputStatus(P) {
    var n = inputsLeft(P).length, all = arr(P.inputs).length;
    return { ready: all > 0 && n === 0, left: n, text: !all ? "No inputs listed yet" : n ? n + " item" + (n === 1 ? "" : "s") + " still coming" : "Ready to send" };
  }
  function inputValue(i) {
    var v = i.value;
    return v === "" || v == null ? "" : typeof v === "number" ? "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(v);
  }

  /** "Sales and gains": the Sales tab line by line, with the sheet's own labels and figures. */
  function salesLines(P) {
    var S = P.salesTab, B = S.labels, L = [];
    if (!S.list.length) return L;
    L.push("Sales and gains (from the Sales tab; estimate — Derrick computes final):");
    if (S.note) L.push(S.note);
    var docFor = function (name) { return P.items.filter(function (i) { return i.kind === "Document" && same(i.item, name) && /sale|sold|sell/i.test(i.item + " " + i.note); })[0]; };
    S.list.forEach(function (s) {
      L.push("", s.name + (s.type ? ": " + s.type : ""));
      ["price", "realized", "basis", "gain", "recapture", "remaining", "share", "setAside"].forEach(function (k) { if (B[k] && s[k]) L.push("- " + B[k] + ": " + s[k]); });
      if (s.payoff || s.cash) L.push("- Cash back (not the gain): " + [B.payoff && s.payoff ? B.payoff + " " + s.payoff : "", B.cash && s.cash ? B.cash + " " + s.cash : ""].filter(Boolean).join("; "));
      var d = docFor(s.name);
      if (d) L.push("- Closing statement: " + d.item + (d.link ? " (" + d.link + ")" : ""));
    });
    if (S.open.length) { L.push("", "Open for Derrick (Sales tab):"); S.open.forEach(function (t) { L.push("- " + t); }); }
    return L;
  }

  /** P&L totals by section: the Ops tab (rentals), the Cap tab, General Business, and any flip on its own. */
  function totalsLines(P) {
    var L = ["P&L totals as entered (" + P.through + "):", "Ops tab, rentals:", "- Rent: " + money(P.totals.income)];
    P.opsLabels.forEach(function (l) { if (P.ops[l]) L.push("- " + l + ": " + money(P.ops[l])); });
    if (P.totals.deposits) L.push("- Deposits in (out): " + money(P.totals.deposits));
    var cap = P.capLabels.filter(function (l) { return P.cap[l]; });
    if (cap.length) { L.push("Cap tab, rentals:"); cap.forEach(function (l) { L.push("- " + l + ": " + money(P.cap[l])); }); }
    if (P.biz.length) { L.push("General Business:"); P.biz.forEach(function (b) { L.push("- " + b.name + ": " + money(b.amount)); }); }
    P.flips.forEach(function (h) {
      L.push("Flip, " + h.name + ":");
      Object.keys(h.ops).forEach(function (l) { if (h.ops[l]) L.push("- " + l + ": " + money(h.ops[l])); });
      Object.keys(h.cap).forEach(function (l) { if (h.cap[l]) L.push("- " + l + " (Cap): " + money(h.cap[l])); });
    });
    L.push("Loan payments are principal and interest together; the 1098s split them.");
    return L;
  }

  /**
   * The email to Derrick, built fresh from what the page loaded: every figure comes from a sheet cell (or adds cells
   * up); nothing is typed into this template. It only opens in Gmail; an owner reviews it and sends it.
   */
  function emailBody(P, links, signer) {
    var L = [], add = function (lines) { if (lines.length) { L.push(""); Array.prototype.push.apply(L, lines); } };
    L.push("Hi Derrick,", "", "Here is The Fund Worldwide, LLC's " + P.year + " package for the 1065 and our K-1s. The numbers are our P&L totals as entered; the treatment is your call.");
    if (links && links.sheet) L.push("", "Organizer (one tab, prints to PDF): " + links.sheet);
    if (links && links.pnl) L.push("Full " + P.year + " P&L: " + links.pnl);
    add(totalsLines(P));
    add(salesLines(P));
    add(context(P));
    var other = [];
    if (P.cash) other.push("- Bank balance Dec 31 (Owner Balances): " + money(P.cash.amount));
    P.items.filter(function (i) { return i.kind === "Debt forgiven"; }).forEach(function (i) { other.push("- Debt forgiven: " + i.item + (i.amount != null ? " (" + money(i.amount) + ")" : "") + (i.note ? ". " + i.note : "")); });
    if (other.length) add(["Also:"].concat(other));
    var done = arr(P.inputs).filter(function (i) { return i.status === "Received" || i.status === "N/A"; });
    if (done.length) add(["Inputs in:"].concat(done.map(function (i) {
      return "- " + i.item + ": " + (i.status === "N/A" ? "not applicable" : inputValue(i) || "received") + (i.note ? " (" + i.note + ")" : "") + (i.link ? " " + i.link : "");
    })));
    var left = inputsLeft(P);
    if (left.length) add(["Still coming:"].concat(left.map(function (i) { return "- " + i.item + (i.who ? " (" + i.who + ")" : "") + (i.note ? ": " + i.note : ""); })));
    L.push("", "Thanks,", signer || "Sam");
    return L.join("\n");
  }

  /**
   * The P&L's "Sales" tab (rows as displayed, from readSales_) → one entry per sale, picked by each row's label so
   * a moved row still lands. Values stay as the sheet shows them: these are estimates and Derrick computes the final.
   */
  function sales(raw) {
    var rows = (raw && raw.rows) || [];
    var head = rows[2] || [], cols = [];
    head.forEach(function (c, i) { if (i && String(c).trim() && !/source|note/i.test(c)) cols.push(i); });
    var find = function (re) { for (var r = 3; r < rows.length; r++) if (re.test(String(rows[r][0]).trim())) return rows[r]; return null; };
    var L = { type: /^type$/i, price: /^sale price/i, realized: /^amount realized/i, basis: /^adjusted basis/i, gain: /^gain on/i,
      recapture: /recapture/i, remaining: /^remaining gain/i, share: /50%.*share|share of/i, setAside: /^set aside/i, payoff: /payoff/i, cash: /^cash received/i, cashAlt: /^cash to/i };
    var got = {}; Object.keys(L).forEach(function (k) { got[k] = find(L[k]); });
    var open = [], at = -1;
    rows.forEach(function (r, i) { if (/^open for derrick/i.test(String(r[0]).trim())) at = i; });
    if (at >= 0) rows.slice(at + 1).forEach(function (r) { var t = String(r[1] || "").trim(); if (t) open.push(t); });
    var cell = function (k, i) { var r = got[k]; return r ? String(r[i] || "").trim() : ""; };
    var labels = {}; Object.keys(L).forEach(function (k) { if (got[k]) labels[k] = String(got[k][0]).trim(); });
    if (!labels.cash) labels.cash = labels.cashAlt;
    return {
      title: String((rows[0] || [])[0] || ""), note: String((rows[1] || [])[0] || ""), url: raw && raw.url || "", open: open, labels: labels,
      list: cols.map(function (i) {
        var o = { name: String(head[i]).trim() };
        Object.keys(L).forEach(function (k) { o[k] = cell(k, i); });
        if (!o.cash) o.cash = o.cashAlt;
        delete o.cashAlt;
        return o;
      }),
    };
  }

  var api = { sales: sales, inputStatus: inputStatus, inputsLeft: inputsLeft, build: build, sheetRows: sheetRows, emailBody: emailBody, context: context, key: key, same: same, yearEnd: yearEnd, PARTNERS: PARTNERS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FundTax = api;
})(this);
