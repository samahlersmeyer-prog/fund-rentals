/*
 * The Fund · year-end tax package for Derrick (1065 + K-1s). Pure functions, no DOM.
 * Loaded in the page as window.FundTax; tested in node (tests/tax.test.js).
 *
 * build(d) takes getTaxData's answer and returns the package: each home's year from the P&L (Ops, Cap, Gen Biz),
 * sales and purchases, loans, Sam's loans and the interest paid to him, deposits, hand-entered items, and the
 * "still missing" list. The missing list is the questions Derrick asked in 2024 and 2025, checked against our data.
 * It never guesses a number: anything it can't find goes on the list instead of into a total.
 */
(function (root) {
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var PARTNERS = [{ name: "Sam", share: 0.5 }, { name: "Jack", share: 0.5 }]; // as on the 2023–2025 K-1s

  function arr(x) { return Array.isArray(x) ? x : []; }
  function total(a) { return arr(a).reduce(function (t, x) { return t + (+x || 0); }, 0); }
  function r2(n) { return Math.round(n * 100) / 100; }
  // "5330 Bluffton" and "5330 Bluffton Road" are the same home; so are "3rd St." and "3rd St".
  function key(name) {
    return String(name || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/\b(road|rd|street|st|avenue|ave|drive|dr|court|ct|lane|ln)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
  }
  function inYear(ymd, y) { return /^\d{4}/.test(ymd || "") && +String(ymd).slice(0, 4) === y; }
  // A balance or statement counts as year-end if it's dated Dec 1 through Jan 31.
  function yearEnd(ymd, y) { var s = String(ymd || ""); return s >= y + "-12-01" && s <= (y + 1) + "-01-31"; }
  var KIND = {
    income: /rental income|^income$/i, deposit: /secur|deposit/i, loan: /loan/i,
    sale: /gain|sale/i, upfront: /up ?front|purchase|acquisition/i, rehab: /material|labor/i,
  };

  function build(d) {
    var y = +d.year, out = { year: y, missing: [], partners: PARTNERS };
    var need = function (text, where) { out.missing.push({ lvl: "need", text: text, where: where || "" }); };
    var check = function (text, where) { out.missing.push({ lvl: "check", text: text, where: where || "" }); };
    var blocks = arr(d.blocks);
    if (!d.pnl) need("There's no P&L for " + y + " in the portal's list of P&Ls.", "PNL_PAST in owner-dashboard/Code.gs");

    // ---- each home's year, by P&L section ----
    var homes = {}, order = [];
    var home = function (name) {
      var k = /general business/i.test(name) ? "gb" : key(name);
      if (!homes[k]) { homes[k] = { key: k, name: k === "gb" ? "General business" : name, ops: {}, cap: {}, income: 0, deposits: 0, months: MONTHS.map(function () { return 0; }) }; order.push(k); }
      return homes[k];
    };
    var opsLabels = [], capLabels = [], biz = [], ties = [];
    blocks.forEach(function (b) {
      if (b.biz) { arr(b.props).forEach(function (p) { var t = total(p.months); if (t) biz.push({ name: p.name, amount: r2(t) }); }); return; }
      var labels = b.cap ? capLabels : opsLabels, sum = 0;
      arr(b.props).forEach(function (p) {
        var t = total(p.months);
        sum += t;
        if (!t) return;
        var h = home(p.name);
        if (!b.cap && KIND.income.test(b.label)) { h.income += t; p.months.forEach(function (m, i) { h.months[i] += +m || 0; }); }
        else if (!b.cap && KIND.deposit.test(b.label)) h.deposits += t;
        else { var bag = b.cap ? h.cap : h.ops; bag[b.label] = (bag[b.label] || 0) + t; if (labels.indexOf(b.label) < 0) labels.push(b.label); }
      });
      if (b.totals && Math.abs(sum - total(b.months)) > 1) ties.push(b.tab + " · " + b.label + ": homes add to " + r2(sum) + " but the Totals column says " + r2(total(b.months)));
      arr(b.flags).forEach(function (f) { need(f.prop + ", " + f.month + ": the P&L says \"" + f.text + "\" where a number goes.", f.cell); });
    });
    out.homes = order.map(function (k) { return homes[k]; }).filter(function (h) { return h.income || h.deposits || Object.keys(h.ops).length || Object.keys(h.cap).length; });
    out.homes.forEach(function (h) {
      h.opsCost = total(Object.keys(h.ops).map(function (l) { return h.ops[l]; }));
      h.capCost = total(Object.keys(h.cap).filter(function (l) { return !KIND.sale.test(l); }).map(function (l) { return h.cap[l]; }));
      h.net = h.income - h.opsCost;
    });
    out.opsLabels = opsLabels; out.capLabels = capLabels; out.biz = biz;
    out.totals = {
      income: total(out.homes.map(function (h) { return h.income; })),
      deposits: total(out.homes.map(function (h) { return h.deposits; })),
      opsCost: total(out.homes.map(function (h) { return h.opsCost; })),
      capCost: total(out.homes.map(function (h) { return h.capCost; })),
    };
    out.totals.net = out.totals.income - out.totals.opsCost;
    out.ops = {}; opsLabels.forEach(function (l) { out.ops[l] = total(out.homes.map(function (h) { return h.ops[l] || 0; })); });
    out.cap = {}; capLabels.forEach(function (l) { out.cap[l] = total(out.homes.map(function (h) { return h.cap[l] || 0; })); });

    // Months entered: the last month with any rent. Derrick needs all twelve.
    var inc = MONTHS.map(function (_, i) { return total(out.homes.map(function (h) { return h.months[i]; })); });
    out.monthsIn = 0; inc.forEach(function (v, i) { if (v) out.monthsIn = i + 1; });
    if (d.pnl && out.monthsIn < 12) need("The P&L has rent through " + (out.monthsIn ? MONTHS[out.monthsIn - 1] : "no month yet") + ". Enter " + (out.monthsIn ? MONTHS[out.monthsIn] + "–Dec" : "the year") + " before sending.", "Ops tab");
    if (d.allocate && +d.allocate > 0) need(d.allocate + " amount" + (d.allocate > 1 ? "s are" : " is") + " still marked TO ALLOCATE (not split to a home yet).", "Money → To-dos");
    ties.forEach(function (t) { check(t, "P&L"); });

    // ---- sales, purchases, rehab ----
    var holdings = arr(d.holdings), byKey = {};
    holdings.forEach(function (h) { byKey[key(h.name)] = h; });
    out.sales = [];
    arr(d.projects).forEach(function (p) {
      if (!inYear(p.close, y)) return;
      out.sales.push({ name: p.name, date: p.close, price: p.price, costs: (p.agent || 0) + (p.concessions || 0) + (p.other || 0), payoff: p.payoff, invested: p.invested, from: "Owner Projects" });
    });
    var sold = function (name) { var k = key(name); return out.sales.some(function (s) { return key(s.name).indexOf(k) >= 0 || k.indexOf(key(s.name)) >= 0; }); };
    out.homes.forEach(function (h) {
      Object.keys(h.cap).forEach(function (l) { if (KIND.sale.test(l) && h.cap[l] && !sold(h.name)) out.sales.push({ name: h.name, price: h.cap[l], from: "Cap · " + l }); });
      // Rent that stops for good before the last month entered: the home was sold or emptied.
      var last = -1, first = -1;
      h.months.forEach(function (v, i) { if (v > 0) { last = i; if (first < 0) first = i; } });
      if (h.key !== "gb" && last >= 0 && out.monthsIn - 1 - last >= 2 && !sold(h.name)) need(h.name + ": rent stops after " + MONTHS[last] + " and no sale is recorded. If it sold: closing statement, sale price, date and loan payoff.", "Owner Projects");
      h.firstRent = first;
    });
    out.sales.forEach(function (s) { if (!hasDoc(s.name)) need("Closing statement for the " + s.name + " sale" + (s.date ? " (" + s.date + ")" : "") + ".", "Add it below as a Document"); });

    out.purchases = [];
    out.homes.forEach(function (h) {
      var up = total(Object.keys(h.cap).filter(function (l) { return KIND.upfront.test(l); }).map(function (l) { return h.cap[l]; }));
      var hold = byKey[h.key];
      if (up || (hold && inYear(hold.acquired, y))) out.purchases.push({ name: h.name, date: hold && hold.acquired || "", cost: hold && hold.cost, upfront: up, firstRent: h.firstRent >= 0 ? MONTHS[h.firstRent] : "" });
    });
    out.purchases.forEach(function (p) {
      if (!hasDoc(p.name)) need(p.name + " was bought in " + y + ": closing statement, purchase price, how it was paid for (loan, Sam's money, cash)" + (p.firstRent ? ", and the date it went into service (rent starts " + p.firstRent + ")" : "") + ".", "Add a Document and a Placed in service item");
    });

    out.rehab = [];
    out.homes.forEach(function (h) {
      var amt = total(Object.keys(h.cap).filter(function (l) { return KIND.rehab.test(l); }).map(function (l) { return h.cap[l]; }));
      if (!amt || h.key === "gb") return;
      var placed = items("Placed in service").filter(function (i) { return same(i.item, h.name); })[0];
      out.rehab.push({ name: h.name, amount: amt, placed: placed ? (placed.date || placed.note || "entered") : "" });
      var bought = out.purchases.some(function (p) { return p.name === h.name; }); // its purchase line already asks for the date
      if (!placed && !sold(h.name) && !bought) need(h.name + ": " + money(amt) + " of rehab. Was it still under construction on Dec 31, or what date did it go into service?", "Add a Placed in service item");
    });

    // ---- loans on the homes ----
    out.loans = holdings.filter(function (h) { return h.lender || h.balance; }).map(function (h) {
      return { name: h.name, lender: h.lender, balance: h.balance, asOf: h.balanceAsOf, rate: h.rate, yearEnd: yearEnd(h.balanceAsOf, y) };
    });
    var stale = out.loans.filter(function (l) { return !l.yearEnd && !sold(l.name); });
    if (stale.length) need("Dec 31 loan statements and Form 1098 (interest paid) for " + stale.length + " loan" + (stale.length > 1 ? "s" : "") + ": " + stale.map(function (l) { return l.name + (l.lender ? " (" + l.lender + ")" : ""); }).join(", ") + ". The P&L's loan payments are principal and interest together.", "Owner Properties · Balance + Balance as of");

    // ---- other debts and cash (Owner Balance Sheet, Owner Balances) ----
    out.debts = arr(d.balanceSheet).filter(function (r) { return (r.kind === "debt" || r.kind === "deposit") && r.amount != null; });
    var staleDebt = out.debts.filter(function (r) { return r.kind === "debt" && r.amount && !yearEnd(r.asOf, y); });
    if (staleDebt.length) need("Year-end balances for " + staleDebt.map(function (r) { return r.item; }).join(", ") + ".", "Owner Balance Sheet");
    var cash = arr(d.cash).filter(function (c) { return c.asOf >= y + "-12-24" && c.asOf <= (y + 1) + "-01-07"; }).sort(function (a, b) { return Math.abs(dayNum(a.asOf) - dayNum(y + "-12-31")) - Math.abs(dayNum(b.asOf) - dayNum(y + "-12-31")); })[0];
    out.cash = cash || null;
    if (!cash) need("Bank balance on Dec 31, " + y + " (Bippus checking).", "Money → Cash on hand");

    // ---- Sam's loans to the Fund and the interest the Fund paid him ----
    var L = d.ownerLoans && !d.ownerLoans.error ? d.ownerLoans : null;
    out.samLoans = null;
    if (L) {
      var led = arr(L.ledger).filter(function (e) { return inYear(e.date, y); });
      var paid = led.filter(function (e) { return /paid/i.test(e.entry); });
      out.samLoans = {
        loans: arr(L.loans), principal: total(arr(L.loans).map(function (l) { return l.balance; })),
        newThisYear: arr(L.loans).filter(function (l) { return inYear(l.lent, y); }),
        interestPaid: r2(total(paid.map(function (e) { return e.amount; }))), paid: paid, url: L.url,
      };
      var unsure = led.filter(function (e) { return (e.status && !/^confirmed$/i.test(e.status) && /paid/i.test(e.entry)) || /confirm with jack|ask jack/i.test(e.note); });
      if (unsure.length) check(unsure.length + " interest payment" + (unsure.length > 1 ? "s" : "") + " to Sam in " + y + " still to confirm with Jack before the total (" + money(out.samLoans.interestPaid) + ") goes to Derrick.", "Owner Loans tab");
    } else check("Couldn't read the Owner Loans tab, so Sam's loan balance and the interest paid to him aren't included.", "Owner Loans tab");

    // ---- deposits held for tenants ----
    var ten = arr(d.tenants);
    out.depositsHeld = total(ten.map(function (t) { return t.deposit; }));
    var noDep = ten.filter(function (t) { return !t.deposit; });
    if (ten.length && noDep.length) check("Deposit amount missing for " + noDep.length + " of " + ten.length + " tenants, so deposits held (" + money(out.depositsHeld) + ") is short.", "Owner Tenants · Deposit");

    // ---- hand-entered items ----
    out.items = arr(d.items);
    PARTNERS.forEach(function (p) {
      var mine = items("Owner-paid expense").filter(function (i) { return same(i.who, p.name); });
      if (!mine.length) need(p.name + "'s business costs paid personally (phone, Wi-Fi, computer, software, mileage). Derrick asked for these in 2025.", "Add Owner-paid expense items");
    });
    if (!items("Contractor (1099)").length) check("Anyone paid $600 or more for work (contractors, handymen, lawyers)? List each with the total for 1099s.", "Add Contractor (1099) items");
    if (!d.preparer || d.preparer.error) check("Add Derrick under People with type Accountant so Email Derrick fills in his address.", "Rentals → People");

    return out;

    function items(kind) { return out.items ? out.items.filter(function (i) { return i.kind === kind; }) : arr(d.items).filter(function (i) { return i.kind === kind; }); }
    function hasDoc(name) { return arr(d.items).some(function (i) { return i.kind === "Document" && same(i.item, name); }); }
  }

  function same(a, b) { var x = key(a), z = key(b); return !!x && !!z && (x.indexOf(z) >= 0 || z.indexOf(x) >= 0); }
  function dayNum(ymd) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ""); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : 0; }
  function money(n) { var a = Math.abs(n || 0), s = "$" + a.toLocaleString("en-US", { maximumFractionDigits: 0 }); return n < 0 ? "−" + s : s; }

  /** The package as rows for the "Tax package YEAR" sheet tab. heads are 1-based row numbers to bold. */
  function sheetRows(P, meta) {
    var rows = [], heads = [];
    var head = function (t) { rows.push([]); rows.push([t]); heads.push(rows.length); };
    var put = function (r) { rows.push(r); };
    rows.push(["The Fund Worldwide, LLC · " + P.year + " tax package"]); heads.push(1);
    put(["Built " + (meta && meta.at || "") + " from the " + (meta && meta.pnl || "P&L") + ". Partners: " + P.partners.map(function (p) { return p.name + " " + p.share * 100 + "%"; }).join(", ") + "."]);
    if (P.missing.length) {
      head("Still missing or to check (" + P.missing.length + ")");
      P.missing.forEach(function (m) { put([(m.lvl === "need" ? "Needed: " : "Check: ") + m.text]); });
    }
    head("Income and operating costs by home (" + (P.monthsIn < 12 ? "Jan–" + MONTHS[P.monthsIn - 1] + " entered" : "full year") + ")");
    var cols = ["Home", "Rent"].concat(P.opsLabels, ["Operating costs", "Net before depreciation", "Deposits taken"]);
    put(cols); heads.push(rows.length);
    P.homes.forEach(function (h) { put([h.name, r2(h.income)].concat(P.opsLabels.map(function (l) { return r2(h.ops[l] || 0); }), [r2(h.opsCost), r2(h.net), r2(h.deposits)])); });
    put(["Total", r2(P.totals.income)].concat(P.opsLabels.map(function (l) { return r2(P.ops[l]); }), [r2(P.totals.opsCost), r2(P.totals.net), r2(P.totals.deposits)])); heads.push(rows.length);
    put(["Loan payments are principal and interest together; the 1098s split them. Deposits are tenants' money, not income."]);
    if (P.biz.length) { head("General business detail (Gen Biz tab)"); P.biz.forEach(function (b) { put([b.name, b.amount]); }); }
    if (P.capLabels.length) {
      head("Capital (Cap tab): rehab, buying costs, sales");
      put(["Home"].concat(P.capLabels)); heads.push(rows.length);
      P.homes.filter(function (h) { return Object.keys(h.cap).length; }).forEach(function (h) { put([h.name].concat(P.capLabels.map(function (l) { return r2(h.cap[l] || 0); }))); });
      put(["Total"].concat(P.capLabels.map(function (l) { return r2(P.cap[l]); }))); heads.push(rows.length);
    }
    if (P.sales.length) { head("Sales"); put(["Home", "Date", "Sale price", "Selling costs", "Loan payoff", "Total invested", "From"]); heads.push(rows.length); P.sales.forEach(function (s) { put([s.name, s.date || "", s.price || "", s.costs || "", s.payoff || "", s.invested || "", s.from]); }); }
    if (P.purchases.length) { head("Purchases"); put(["Home", "Acquired", "Cost", "Up-front capital (Cap)", "First rent"]); heads.push(rows.length); P.purchases.forEach(function (p) { put([p.name, p.date, p.cost || "", r2(p.upfront || 0), p.firstRent]); }); }
    if (P.rehab.length) { head("Rehab (material and labor) and placed-in-service"); P.rehab.forEach(function (r) { put([r.name, r2(r.amount), r.placed ? "In service: " + r.placed : "Not entered"]); }); }
    head("Loans on the homes");
    put(["Home", "Lender", "Balance", "As of", "Rate", "Year-end?"]); heads.push(rows.length);
    P.loans.forEach(function (l) { put([l.name, l.lender || "", l.balance == null ? "" : l.balance, l.asOf || "", l.rate == null ? "" : r2(l.rate * 100) + "%", l.yearEnd ? "Yes" : "No: need Dec statement"]); });
    if (P.debts.length) { head("Other debts and deposits (Owner Balance Sheet)"); put(["Item", "Amount", "As of", "Rate"]); heads.push(rows.length); P.debts.forEach(function (r) { put([r.item, r.amount, r.asOf || "", r.rate == null ? "" : r2(r.rate * 100) + "%"]); }); }
    head("Cash and deposits");
    put(["Bank balance at year end", P.cash ? P.cash.amount : "Missing", P.cash ? "as of " + P.cash.asOf : ""]);
    put(["Security deposits held (Owner Tenants)", r2(P.depositsHeld)]);
    if (P.samLoans) {
      head("Loans from Sam (partner) and interest paid to him");
      put(["Principal owed to Sam", r2(P.samLoans.principal)]);
      put(["Interest the Fund paid Sam in " + P.year, P.samLoans.interestPaid]);
      P.samLoans.newThisYear.forEach(function (l) { put(["New loan " + l.lent, l.amount, (l.rate == null ? "" : r2(l.rate * 100) + "%")]); });
      P.samLoans.paid.forEach(function (e) { put(["  " + e.date + " · " + e.group, e.amount, e.status, e.note]); });
    }
    var groups = {};
    P.items.forEach(function (i) { (groups[i.kind] = groups[i.kind] || []).push(i); });
    Object.keys(groups).forEach(function (k) {
      head(k);
      groups[k].forEach(function (i) { put([i.item, i.amount == null ? "" : i.amount, i.date || "", i.who || "", i.link || "", i.note || ""]); });
    });
    return { rows: rows, heads: heads };
  }

  /** A short plain-text email body for Derrick (an owner reviews it in their mail app before sending). */
  function emailBody(P, links) {
    var L = [];
    L.push("Hi Derrick,", "", "Here is The Fund Worldwide, LLC's " + P.year + " package for the 1065 and our K-1s.");
    if (links && links.sheet) L.push("", "Package (one tab, prints to PDF): " + links.sheet);
    if (links && links.pnl) L.push("Full " + P.year + " P&L: " + links.pnl);
    L.push("", "Highlights:");
    L.push("- Rent: " + money(P.totals.income) + "; operating costs " + money(P.totals.opsCost) + " (loan payments are principal + interest)");
    if (P.totals.capCost) L.push("- Capital (rehab, buying costs): " + money(P.totals.capCost));
    P.sales.forEach(function (s) { L.push("- Sold " + s.name + (s.date ? " on " + s.date : "") + (s.price ? " for " + money(s.price) : "")); });
    P.purchases.forEach(function (p) { L.push("- Bought " + p.name + (p.date ? " on " + p.date : "")); });
    if (P.samLoans) L.push("- Loans from Sam: " + money(P.samLoans.principal) + " owed at year end; " + money(P.samLoans.interestPaid) + " interest paid to him in " + P.year);
    if (P.cash) L.push("- Bank balance " + P.cash.asOf + ": " + money(P.cash.amount));
    var open = P.missing.filter(function (m) { return m.lvl === "need"; });
    if (open.length) { L.push("", "Still coming:"); open.forEach(function (m) { L.push("- " + m.text); }); }
    L.push("", "Thanks,", "Sam");
    return L.join("\n");
  }

  var api = { build: build, sheetRows: sheetRows, emailBody: emailBody, key: key, PARTNERS: PARTNERS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FundTax = api;
})(this);
