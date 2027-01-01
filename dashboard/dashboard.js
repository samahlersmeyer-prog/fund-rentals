/* The Fund Worldwide · Owner dashboard (runs on GitHub Pages; data comes from the Apps Script API in owner-dashboard/). */
(function () {
  var MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  var FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var $ = function (id) { return document.getElementById(id); };
  // Messages show as a small toast at the bottom instead of a popup that blocks the page.
  function toast(msg) {
    var t = document.createElement("div");
    t.className = "toast"; t.setAttribute("role", "status");
    t.textContent = String(msg == null ? "" : msg);
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add("show"); });
    setTimeout(function () { t.classList.remove("show"); setTimeout(function () { t.remove(); }, 300); }, Math.min(9000, 3000 + String(msg).length * 40));
  }
  window.alert = toast;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]; }); };
  var money = function (n, cents) { var a = Math.abs(n), s = "$" + a.toLocaleString("en-US", { maximumFractionDigits: cents ? 2 : 0 }); return n < 0 ? "−" + s : s; };
  var short = function (n) { var a = Math.abs(n), s = a >= 1e6 ? "$" + (a / 1e6).toFixed(2) + "M" : a >= 1000 ? "$" + (a / 1000).toFixed(a >= 10000 ? 0 : 1) + "k" : "$" + Math.round(a); return n < 0 ? "−" + s : s; };
  var pct = function (n) { return isFinite(n) ? Math.round(n * 100) + "%" : "—"; };
  var sum = function (a, upto) { var t = 0; for (var i = 0; i <= upto; i++) t += a[i] || 0; return t; };
  var parseDate = function (s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  var fmtDate = function (d) { return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
  // Repair visits and showings carry a time, "2026-12-04T14:00", for the Rentals calendar. Older visits are free text.
  var isWhen = function (v) { return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v || "")); };
  var fmtTime = function (v) { return new Date(v).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(" ", "").toLowerCase(); };
  var fmtWhen = function (v) { return isWhen(v) ? new Date(v).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + ", " + fmtTime(v) : String(v || ""); };

  // Find a row by label, forgiving of small wording differences in the sheet.
  function row(section, re) {
    if (!section) return null;
    for (var k in section) if (re.test(k)) return section[k].months;
    return null;
  }

  // P&L view: "actual" (taxes in the months they're paid) or "run" (spread evenly). Remembered on this device.
  var plMode = "actual", LAST = null;
  try { plMode = localStorage.getItem("plMode") || plMode; } catch (e) {}
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-plmode]");
    if (!b || !LAST) return;
    plMode = b.getAttribute("data-plmode");
    try { localStorage.setItem("plMode", plMode); } catch (x) {}
    var y = window.scrollY; render(LAST); window.scrollTo(0, y);
  });

  // Money view switches: rent "actual" or "full" (today's rents all year); value "today" (comps/indexed) or "appraisal".
  var fview = { rent: "actual", value: "today" };
  try { Object.assign(fview, JSON.parse(localStorage.getItem("finView")) || {}); } catch (e) {}
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-fview]");
    if (!b || !LAST) return;
    var kv = b.getAttribute("data-fview").split(":");
    fview[kv[0]] = kv[1];
    try { localStorage.setItem("finView", JSON.stringify(fview)); } catch (x) {}
    var y = window.scrollY; render(LAST); window.scrollTo(0, y);
  });

  // Which tab is showing; kept across refreshes (e.g. after adding a to-do).
  // Opens on Today; a refresh (e.g. after adding a to-do) stays on whatever tab was showing.
  var tab = "today";
  try { tab = sessionStorage.getItem("ownerTab") || tab; } catch (e) {}
  // Four tabs: Today, Rentals, Deals, Money. Older names (bookmarks, buttons) land on the tab that now holds them.
  var rentalsSub = "rent";
  var LEADS_ALL = false;
  try { rentalsSub = sessionStorage.getItem("rentalsSub") || rentalsSub; } catch (e) {}
  function showSub(id) {
    rentalsSub = id;
    try { sessionStorage.setItem("rentalsSub", id); } catch (e) {}
    document.querySelectorAll(".sub-view").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== id; });
    document.querySelectorAll("[data-sub]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-sub") === id)); });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-sub]");
    if (b) showSub(b.getAttribute("data-sub"));
  });
  var dealsSub = "wholesale";
  try { dealsSub = sessionStorage.getItem("dealsSub") || dealsSub; } catch (e) {}
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-dsub]");
    if (!b) return;
    dealsSub = b.getAttribute("data-dsub");
    try { sessionStorage.setItem("dealsSub", dealsSub); } catch (x) {}
    document.querySelectorAll(".dsub-view").forEach(function (v) { v.hidden = v.getAttribute("data-dview") !== dealsSub; });
    document.querySelectorAll("[data-dsub]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-dsub") === dealsSub)); });
    if (dealsSub === "market") openMarket();
  });
  // Money is four views (Overview, P&L, Debt & cash, Utilities). The view and each view's scroll spot are kept for the session.
  var MSUBS = [["overview", "Overview"], ["pnl", "P&amp;L"], ["debt", "Debt &amp; cash"], ["utilities", "Utilities"]];
  var moneySub = "overview", mScroll = {}, billAddOpen = false, plLeft = null, FOLDS = {};
  try { moneySub = sessionStorage.getItem("moneySub") || moneySub; mScroll = JSON.parse(sessionStorage.getItem("moneyScroll")) || {}; FOLDS = JSON.parse(sessionStorage.getItem("moneyFolds")) || {}; } catch (e) {}
  var mPending = null; // a spot the page was too short to reach yet (Year over year still loading)
  ["wheel", "touchstart", "keydown"].forEach(function (ev) { window.addEventListener(ev, function () { mPending = null; }, { passive: true }); });
  function saveMScroll() {
    if (tab !== "money" || !LAST || mPending != null) return;
    mScroll[moneySub] = Math.round(window.scrollY);
    try { sessionStorage.setItem("moneyScroll", JSON.stringify(mScroll)); } catch (e) {}
  }
  // Back to where you left this view; a view not seen yet opens at its top, just under the sub-nav.
  function restoreMScroll() {
    var p = document.querySelector('[data-panel="money"]');
    if (!p || p.hidden) return;
    mPending = null;
    var want = mScroll[moneySub];
    if (want != null) { window.scrollTo(0, want); if (window.scrollY < want - 1) mPending = want; return; }
    var nav = document.querySelector(".tabs"), off = nav && window.innerWidth > 760 ? nav.offsetHeight : 0;
    var top = p.getBoundingClientRect().top + window.scrollY - off;
    if (window.scrollY > top) window.scrollTo(0, top);
  }
  function showMoneySub(id, keepScroll) {
    if (!MSUBS.some(function (m) { return m[0] === id; })) id = "overview";
    if (!keepScroll) saveMScroll();
    moneySub = id;
    try { sessionStorage.setItem("moneySub", id); } catch (e) {}
    [].forEach.call(document.querySelectorAll(".msub-view"), function (v) { v.hidden = v.getAttribute("data-mview") !== id; });
    [].forEach.call(document.querySelectorAll("[data-msub]"), function (b) { var on = b.getAttribute("data-msub") === id; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    plInit();
    if (!keepScroll) restoreMScroll();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-msub]");
    if (b) showMoneySub(b.getAttribute("data-msub"));
  });
  // Arrow keys move between the Money views, like any tab list.
  document.addEventListener("keydown", function (e) {
    var b = e.target.closest && e.target.closest("[data-msub]");
    if (!b || ["ArrowLeft", "ArrowRight", "Home", "End"].indexOf(e.key) < 0) return;
    var ids = MSUBS.map(function (m) { return m[0]; }), i = ids.indexOf(b.getAttribute("data-msub"));
    i = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (i + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length;
    e.preventDefault();
    showMoneySub(ids[i]);
    var nb = document.querySelector('[data-msub="' + ids[i] + '"]'); if (nb) nb.focus();
  });
  var mScrollT = 0;
  window.addEventListener("scroll", function () { clearTimeout(mScrollT); mScrollT = setTimeout(saveMScroll, 120); }, { passive: true });
  // P&L table: opens on the latest month (or where you last slid it), and fades its edges while more months hide past them.
  function plEdge(w) {
    var box = w && w.parentNode; if (!box || !box.classList.contains("tbl-edge")) return;
    box.classList.toggle("more-r", w.scrollLeft + w.clientWidth < w.scrollWidth - 1);
    box.classList.toggle("more-l", w.scrollLeft > 1);
  }
  function plInit() {
    var w = document.querySelector(".o-pl .tbl-wrap");
    if (!w || !w.clientWidth) return;
    var c = w.querySelector("th[data-cur]");
    if (plLeft != null) w.scrollLeft = plLeft;
    else if (c) {
      // The latest month sits at the right edge; in December YTD comes along when both fit beside the labels.
      var y = c.parentNode.lastElementChild, room = w.clientWidth - 40 - c.parentNode.firstElementChild.offsetWidth;
      var end = c.nextElementSibling === y && y.offsetLeft + y.offsetWidth - c.offsetLeft <= room ? y : c;
      w.scrollLeft = Math.max(0, end.offsetLeft + end.offsetWidth + 40 - w.clientWidth);
    }
    plEdge(w);
  }
  document.addEventListener("scroll", function (e) {
    var w = e.target;
    if (!w.classList || !w.classList.contains("tbl-wrap")) return;
    if (w.closest(".o-pl") && w.clientWidth) plLeft = w.scrollLeft;
    plEdge(w);
  }, true);
  window.addEventListener("resize", function () { plInit(); });
  // Pay-down order and Year over year fold to one line; open or closed stays put across refreshes.
  document.addEventListener("toggle", function (e) {
    var f = e.target && e.target.getAttribute && e.target.getAttribute("data-fold");
    if (!f) return;
    FOLDS[f] = e.target.open;
    try { sessionStorage.setItem("moneyFolds", JSON.stringify(FOLDS)); } catch (x) {}
  }, true);
  var TAB_MOVED = { overview: "money", pnl: "money", expenses: "money", tenants: "rentals", people: "rentals", texts: "rentals", todos: "today" };
  function showTab(id) {
    id = TAB_MOVED[id] || id;
    if (tab === "money" && id !== "money") saveMScroll();
    tab = id;
    try { sessionStorage.setItem("ownerTab", id); } catch (e) {}
    [].forEach.call(document.querySelectorAll(".tabs [data-tab]"), function (b) { b.setAttribute("aria-selected", b.getAttribute("data-tab") === id); });
    [].forEach.call(document.querySelectorAll("[data-panel]"), function (p) { p.hidden = p.getAttribute("data-panel") !== id; });
    var nav = document.querySelector(".tabs");
    if (nav && nav.getBoundingClientRect().top <= 0) window.scrollTo(0, nav.offsetTop);
    if (id === "deals" && dealsSub === "market") openMarket();
    if (id === "money") { loadHist(); plInit(); restoreMScroll(); }
    if (id === "growth") loadHealth();
    if (id === "taxes") loadTax(TAX.data ? TAX.year : 0); // fresh from the sheets every time the tab opens
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".tabs [data-tab]");
    if (b) showTab(b.getAttribute("data-tab"));
  });

  // One line at the top of each tab saying what it's for, until that person taps Got it (remembered on this device).
  var TAB_HINT = {
    today: "Everything that needs someone this week. Red at the top first; if it's not yours, Sam has it.",
    rentals: "Tenants and houses: who paid (Rent), every unit and lease (Homes), tenant texts, applicants and the calendar.",
    deals: "Houses we might buy. Look at starred deals and anything marked Works or Close; the pill shows the most we should pay.",
    money: "How the Fund is doing. Overview has the health numbers; the other views are the details behind them.",
    growth: "The long-term plan and where we stand. Connections is Sam's check that the systems are running.",
    taxes: "The year-end package for Derrick. Only needed in January and February.",
  };
  function hintOff(id) { try { return localStorage.getItem("fundHintOff_" + id) === "1"; } catch (e) { return false; } }
  function tabHint(id) {
    return TAB_HINT[id] && !hintOff(id) ? '<p class="tab-hint"><span>' + TAB_HINT[id] + '</span><button type="button" data-hint-off="' + id + '">Got it</button></p>' : "";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-hint-off]"); if (!b) return;
    try { localStorage.setItem("fundHintOff_" + b.getAttribute("data-hint-off"), "1"); } catch (err) { /* hint just comes back next time */ }
    b.parentNode.remove();
  });
  function render(d) {
    LAST = d;
    if (d.sheet && d.sheet.url) { var a = $("sheetLink"); a.href = d.sheet.url; a.hidden = false; }
    if (d.records && d.records.url) { var rl = $("recordsLink"); if (rl) { rl.href = d.records.url; rl.hidden = false; } }
    var S = d.summary || {};
    var ops = S.Operations || S[Object.keys(S)[0]];
    var cap = S.Capital;
    var zero = MONTHS.map(function () { return 0; });
    var income = row(ops, /rental income/i) || zero;
    var loans = row(ops, /loan/i) || zero;
    var expenses = row(ops, /^expenses$/i) || zero;
    var utilities = row(ops, /utilit/i) || zero;
    var insurance = row(ops, /insurance/i) || zero;
    var taxes = row(ops, /tax/i) || zero;
    var totalOut = row(ops, /total/i) || MONTHS.map(function (_, i) { return loans[i] + expenses[i] + utilities[i] + insurance[i] + taxes[i]; });
    var profit = row(ops, /profit/i) || MONTHS.map(function (_, i) { return income[i] - totalOut[i]; });
    var capTotal = row(cap, /^total$/i) || zero;

    var last = -1; income.forEach(function (v, i) { if (v > 0) last = i; });
    // The month we're in isn't closed: it shows as a "(partial)" column but stays out of YTD, averages, margin and
    // run rate until it ends. Its numbers come from the Ops tab's homes (d.partial), entered so far.
    // shortcut: in January nothing is closed, so the KPIs fall back to the no-income view below; fine for one month.
    var PM = d.partial && typeof d.partial.month === "number" ? d.partial : null, pm = PM ? PM.month : -1;
    if (pm >= 0 && last >= pm) last = pm - 1;
    var noIncome = last < 0; // a new year's P&L before January's rent is in: show everything else, not a blank page
    if (noIncome) last = 0;

    var ytdIn = sum(income, last), ytdOut = sum(totalOut, last), ytdProfit = sum(profit, last);
    var ytdLoans = sum(loans, last);
    var ytdOpCosts = sum(expenses, last) + sum(utilities, last) + sum(insurance, last) + sum(taxes, last);
    var noi = ytdIn - ytdOpCosts, dscr = ytdLoans ? noi / ytdLoans : Infinity;
    var margin = ytdIn ? ytdProfit / ytdIn : 0;
    var ytdCap = sum(capTotal, last);
    var n = last + 1, avgProfit = ytdProfit / n;

    // Portfolio (from the site's listings)
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var units = (d.portfolio && d.portfolio.units) || [];
    var leased = units.filter(function (u) { return u.status === "leased"; });
    var open = units.filter(function (u) { return u.status !== "leased"; });
    var m2m = units.filter(function (u) { return u.leaseEnds === "month-to-month"; });
    var horizon = new Date(today.getTime() + (d.leaseWindowDays || 120) * 864e5);
    var ending = units.map(function (u) { return { u: u, end: parseDate(u.leaseEnds) }; })
      .filter(function (x) { return x.end && x.end <= horizon; })
      .sort(function (a, b) { return a.end - b.end; });
    var noDate = units.filter(function (u) { return u.status === "leased" && !u.leaseEnds; });

    // Plain-language notes, all straight from the numbers.
    var notes = [];
    MONTHS.forEach(function (m, i) {
      if (i > last || profit[i] >= 0) return;
      var parts = [["property tax", taxes[i]], ["insurance", insurance[i]], ["expenses", expenses[i]], ["loan payments", loans[i]], ["utilities", utilities[i]]].sort(function (a, b) { return b[1] - a[1]; });
      notes.push(["neg", FULL[i] + " lost " + money(profit[i]) + ", mostly from " + parts[0][0] + " (" + money(parts[0][1]) + ")."]);
    });
    notes.push(["pos", "Profit has averaged " + money(avgProfit) + " a month this year, about " + money(avgProfit * 12) + " a year at that pace (that includes the big bills like property tax)."]);
    var lagging = [["Utilities", utilities], ["Insurance", insurance], ["Expenses", expenses]].map(function (x) {
      var lastHit = -1; for (var i = 0; i <= last; i++) if (x[1][i] > 0) lastHit = i;
      return [x[0], lastHit];
    }).filter(function (x) { return x[1] >= 0 && x[1] < last && x[0] !== "Expenses"; });
    if (lagging.length) notes.push(["mid", lagging.map(function (x) { return x[0] + " were last entered for " + FULL[x[1]]; }).join("; ") + ". Later months may look better than they'll end up once those are caught up."]);
    if (m2m.length) notes.push(["mid", m2m.length + " of " + units.length + " units are month-to-month."]);
    if (ending.length) notes.push(["mid", ending.length + " lease" + (ending.length > 1 ? "s end" : " ends") + " in the next " + (d.leaseWindowDays || 120) + " days."]);
    if (noDate.length) notes.push(["mid", noDate.length + " leased unit" + (noDate.length > 1 ? "s have" : " has") + " no lease end date on the site: " + noDate.map(function (u) { return u.name; }).join(", ") + "."]);
    if (ytdCap) notes.push(["", money(ytdCap) + " in capital spending this year (renovations), tracked separately from operations."]);

    // ----- Forecast: actuals through the last entered month, the rest of the year at the recent pace -----
    var avg3 = function (a) { var xs = a.slice(Math.max(0, last - 2), last + 1); return xs.reduce(function (p, c) { return p + c; }, 0) / xs.length; };
    var springTax = 0; for (var ti = 0; ti < 6; ti++) springTax += taxes[ti] || 0;
    var fallTaxIn = 0; for (var tj = 6; tj < 12; tj++) fallTaxIn += taxes[tj] || 0;
    var left = 11 - last;
    var mIncome = avg3(income), mLoans = loans[last], mIns = insurance[last] || avg3(insurance);
    var mUtil = avg3(utilities), mExp = avg3(expenses);
    var mCost = mLoans + mIns + mUtil + mExp;
    // Fall installment: the spring bill minus homes that are sold (not on the rentals site any more).
    var soldTax = 0, soldNames = [];
    (function () {
      var P = d.properties; if (!P || !P.names || !P.net) return;
      P.names.forEach(function (n, i) {
        if (/general business/i.test(n)) return;
        var w = n.replace(/^\d+\s+/, "").split(/\s+/)[0].replace(/\.$/, "").toLowerCase();
        var owned = units.some(function (u) { return u.address.toLowerCase().split(/\s+/).indexOf(w) >= 0; });
        var tax = (P.profit ? P.profit[i] || 0 : 0) - (P.net[i] || 0);
        if (!owned && tax > 0) { soldTax += tax; soldNames.push(n); }
      });
    })();
    // Taxes already entered for months after the last month with rent (e.g. the real fall bill in November) count as known.
    var futureTax = 0; for (var tf = last + 1; tf < 12; tf++) futureTax += taxes[tf] || 0;
    var fallTaxActual = futureTax > 0;
    var fallTax = fallTaxActual ? futureTax : (springTax && !fallTaxIn && last < 10 ? Math.max(0, springTax - soldTax) : 0);
    var fcIn = mIncome * left, fcCost = mCost * left + fallTax;
    var yrIn = ytdIn + fcIn, yrCost = ytdOut + fcCost;
    var ownedSpring = Math.max(0, springTax - soldTax);
    var paceProfit = (mIncome - mCost) * 12 - ownedSpring - (fallTax || ownedSpring);


    // ----- Things to work on: common landlord rules of thumb, applied to these numbers -----

    function cashKpi() {
      var bs = d.balances || [], b = bs[bs.length - 1];
      var months = b && mCost ? b.amount / mCost : 0;
      var cls = months >= 3 ? "pos" : months >= 1.5 ? "mid" : "neg";
      var age = b ? Math.round((today - parseDate(b.asOf)) / 864e5) : 0;
      var hint = b ? '<span class="pill ' + cls + '">' + months.toFixed(1) + " months</span> of costs · as of " + fmtDate(parseDate(b.asOf)) + (age > 14 ? ' <span style="color:var(--neg)">(update)</span>' : "") : "No balance entered yet";
      return '<div class="kpi"><div class="l">Cash on hand</div><div class="v">' + (b ? money(b.amount) : "—") + '</div><div class="h">' + hint +
        '</div><form class="cash-form" id="cashForm"><input type="text" inputmode="decimal" id="cashAmt" placeholder="New balance" aria-label="Checking balance"><button type="submit">Update</button></form></div>';
    }

    function propertyCard() {
      var P = d.properties;
      if (!P || !P.names || !P.income) return "";
      var addr = function (name) {
        var num = (/^(\d+)\s/.exec(name) || [])[1];
        var word = name.replace(/^\d+\s+/, "").split(/\s+/)[0].replace(/\.$/, "").toLowerCase();
        var hit = units.filter(function (u) { return num ? u.address.indexOf(num + " ") === 0 : u.address.toLowerCase().split(/\s+/).indexOf(word) >= 0; })[0];
        return hit ? hit.address.replace(/ Road$/, " Rd") : name;
      };
      var rows = [], shared = null;
      P.names.forEach(function (n, i) {
        var inc = P.income[i] || 0, cost = P.costs ? P.costs[i] || 0 : 0, prof = P.profit ? P.profit[i] || 0 : inc - cost, net = P.net ? P.net[i] || 0 : prof;
        // "Operating Expenses" on the sheet is loan payments plus everything else; split them apart.
        var loan = P.loans ? P.loans[i] || 0 : 0, other = cost - loan;
        var tax = P.taxes ? P.taxes[i] || 0 : prof - net;
        if (/general business/i.test(n)) { shared = { inc: inc, loan: loan, other: other, tax: tax }; return; }
        if (!inc && !cost && !net) return;
        var a = addr(n); rows.push({ name: n, addr: a, inc: inc, loan: loan, other: other, tax: tax, net: net, sold: a === n });
      });
      rows.sort(function (a, b) { return b.net - a.net; });
      var tot = rows.reduce(function (t, r) { t.inc += r.inc; t.loan += r.loan; t.other += r.other; t.tax += r.tax; t.net += r.net; return t; }, { inc: 0, loan: 0, other: 0, tax: 0, net: 0 });
      var sharedNet = shared ? shared.inc - shared.loan - shared.other - shared.tax : 0;
      if (shared) { tot.inc += shared.inc; tot.loan += shared.loan; tot.other += shared.other; tot.tax += shared.tax; tot.net += sharedNet; }
      var line = function (label, sub, r, net, cls) {
        var m = r.inc && !r.noMargin ? net / r.inc : null;
        return '<tr class="' + (cls || "") + '"><td>' + label + (sub ? '<br><span style="color:var(--muted);font-size:12px;font-weight:400">' + sub + "</span>" : "") + "</td><td>" + money(r.inc) + "</td><td>" + money(r.loan) + "</td><td>" + money(r.other) + "</td><td>" + money(r.tax) + '</td><td class="' + (net < 0 ? "neg" : "pos") + '">' + money(net) + "</td><td>" + (m == null ? "—" : pct(m)) + "</td></tr>";
      };
      return '<section class="card o-prop"><h2>By property</h2><p class="sub">Year to date, from the Ops tab. Loans are that home\'s loan payments; other costs are its utilities and repairs. Property tax is its own column. Insurance and parked costs sit in the shared row until they\'re split.</p>' +
        '<div class="tbl-wrap"><table><thead><tr><th></th><th>Income</th><th>Loans</th><th>Other costs</th><th>Prop. tax</th><th>Net</th><th>Margin</th></tr></thead><tbody>' +
        rows.map(function (r) { return line(esc(r.addr), r.sold ? "Sold" : "", r, r.net); }).join("") +
        (shared ? line("Shared costs", "Insurance, parked costs, judgments", { inc: shared.inc, loan: shared.loan, other: shared.other, tax: shared.tax, noMargin: true }, sharedNet, "indent") : "") +
        line("Total", "", tot, tot.net, "pl") +
        "</tbody></table></div></section>";
    }

    var dsCls = dscr >= 1.25 ? "pos" : dscr >= 1 ? "mid" : "neg";
    var marCls = margin >= .15 ? "pos" : margin >= 0 ? "mid" : "neg";

    var html = noIncome ? '<p class="err">No rental income in this year\'s P&amp;L yet, so the money numbers below are zeros. Tenants, rent, to-dos and deals still work.</p>' : "";
    var R = d.rent || { units: [] };
    var rentLate = (R.units || []).filter(function (x) { return x.status === "Late" || x.status === "Partial"; }).length;
    var rentPaid = (R.units || []).filter(function (x) { return x.status === "Paid"; }).length;
    var bsx = d.balances || [], cashNow = bsx.length ? bsx[bsx.length - 1].amount : null;
    // A slim strip, so the first screen is the work (Today), not the numbers. The full numbers are on Money.
    html += '<div class="band slim"><div class="band-in"><div class="strip">' +
      '<span><small>Rent ' + (R.thisMonth ? MONTHS[+R.thisMonth.slice(5) - 1] : "") + "</small><b>" + rentPaid + "/" + (R.units || []).length + " paid</b>" + (rentLate ? ' <i class="late">' + rentLate + " late</i>" : "") + "</span>" +
      "<span><small>Profit YTD</small><b>" + short(ytdProfit) + "</b></span>" +
      "<span><small>Cash</small><b>" + (cashNow == null ? "—" : short(cashNow)) + "</b></span>" +
      '<button type="button" class="refresh" data-refresh aria-label="Refresh">' + REFRESH_IC + "</button></div>";

    var openTodoCount = (d.todos || []).filter(function (t) { return !t.done; }).length;
    DEALS = d.deals || { list: [], rehab: [], statuses: [] };
    DEALS.me = firstName((((d.portfolio && d.portfolio.owners) || []).filter(function (o) { return String(o.email).toLowerCase() === String(d.user || "").toLowerCase(); })[0] || {}).name);
    var dealsNeedingLook = (DEALS.list || []).filter(function (x) { return x.status === "New" || x.status === "Bid in"; }).length;
    COMPS = d.comps || { list: [] };
    // Sales the server marked as wrong (bulk or typo prices) stay out of every ARV here too.
    COMPS.flagged = (COMPS.list || []).filter(function (c) { return c.flag; });
    COMPS.list = (COMPS.list || []).filter(function (c) { return !c.flag; });
    var TODAY = todayItems(d, units, today);
    var nowCount = TODAY.filter(function (x) { return x.lvl === 0; }).length;
    var billsWaiting = ((d.utilities && d.utilities.bills) || []).filter(function (b) { return !b.status; }).length;
    PEOPLE.d = d; PEOPLE.units = units;
    var dueNow = (d.contacts || []).filter(function (c) { return c.followUp && c.followUp <= todayYmd() && c.stage !== "Lost"; });
    var newLeads = zillowLeads(d).filter(function (c) { return c.stage === "New"; }).length;
    var tenantBadge = (d.tenantInbox || []).filter(function (m) { return m.status !== "Handled"; }).length + rentLate + newLeads;
    var dealBadge = dealsNeedingLook + dueNow.filter(function (c) { return c.type !== "Prospect"; }).length;
    tab = TAB_MOVED[tab] || tab;
    var TABS = [["today", "Today", nowCount], ["rentals", "Rentals", tenantBadge], ["deals", "Deals", dealBadge], ["money", "Money", billsWaiting], ["growth", "Growth", d.codeVersion === SERVER_VERSION ? 0 : "!"], ["taxes", "Taxes", 0]];
    if (!TABS.some(function (t) { return t[0] === tab; })) tab = "today";
    var kpiHtml = '<section class="kpis">' +
      kpi("Rental income this year", money(ytdIn), money(ytdIn / n) + " a month on average") +
      kpi("Profit this year", money(ytdProfit), '<span class="pill ' + marCls + '">' + pct(margin) + " margin</span> after loan payments") +
      kpi("Debt coverage", isFinite(dscr) ? dscr.toFixed(2) + "×" : "—", '<span class="pill ' + dsCls + '">' + (dscr >= 1.25 ? "Healthy" : dscr >= 1 ? "Thin" : "Short") + "</span> NOI ÷ loan payments") +
      kpi("Occupancy", units.length ? leased.length + " of " + units.length : "—", units.length ? pct(leased.length / units.length) + " leased, " + open.length + " open or opening" : "Couldn't load listings") +
      cashKpi() +
      "</section>";
    html += "</div></div>";
    var TAB_IC = {
      today: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
      rentals: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 4l9 7M5 10v10h14V10"/></svg>',
      deals: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6"/></svg>',
      money: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
      growth: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>',
      taxes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/></svg>',
    };
    html += '<nav class="tabs" role="tablist"><div class="tabs-in">' + TABS.map(function (t) {
      return '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '">' + TAB_IC[t[0]] + "<span>" + t[1] + "</span>" + (t[2] ? ' <span class="badge">' + t[2] + "</span>" : "") + "</button>";
    }).join("") + '</div></nav><div class="wrap">';
    var panel = function (id) { return '<div class="panel" role="tabpanel" data-panel="' + id + '"' + (id === tab ? "" : " hidden") + ">" + tabHint(id); };

    // ----- Today: rent that's late, everything that needs someone, and the shared to-do list -----
    html += panel("today") + rentCard(d, true) + todayCard(d, TODAY) + "</div>";

    // ----- Rentals: rent this month, the tenant inbox, every home, leases and vacancies, text settings -----
    // Rentals is split into three short views (Rent / Homes / Messages) so it never scrolls forever.
    var waitingMsgs = (d.tenantInbox || []).filter(function (m) { return m.status !== "Handled"; }).length;
    var subBtn = function (id, label, n) { return '<button type="button" data-sub="' + id + '" aria-pressed="' + (rentalsSub === id) + '">' + label + (n ? ' <span class="badge">' + n + "</span>" : "") + "</button>"; };
    html += panel("rentals");
    html += '<div class="subnav seg" role="group" aria-label="Rentals view">' + subBtn("rent", "Rent", rentLate) + subBtn("homes", "Homes") + subBtn("msgs", "Messages", waitingMsgs) + subBtn("leads", "Leads", newLeads) + subBtn("cal", "Calendar", calToday(d)) + "</div>";
    html += '<div class="sub-view" data-view="cal"' + (rentalsSub === "cal" ? "" : " hidden") + ">" + calendarCard(d) + "</div>";
    html += '<div class="sub-view" data-view="leads"' + (rentalsSub === "leads" ? "" : " hidden") + ">" + leadsCard(d) + "</div>";
    html += '<div class="sub-view" data-view="rent"' + (rentalsSub === "rent" ? "" : " hidden") + ">" + rentCard(d, false) + "</div>";
    html += '<div class="sub-view" data-view="msgs"' + (rentalsSub === "msgs" ? "" : " hidden") + ">" + '<section class="card ib" id="liveMsgs"></section>' + inboxCard(d) + tenantHubCard(d);
    html += '<details class="card auto-box" id="autoBox"' + (autoOpen ? " open" : "") + '><summary><h2>Automatic texts</h2><span class="m">Rent reminders, renewal texts and auto-replies on the tenant line</span></summary><div id="textsBox">' + textsHtml() + "</div></details></div>";
    html += '<div class="sub-view" data-view="homes"' + (rentalsSub === "homes" ? "" : " hidden") + ">" + rentalsCard(d, units, today);
    html += '<details class="card lv-fold"><summary><h2>Leases &amp; vacancies</h2><span class="m">' + ending.length + " ending in " + (d.leaseWindowDays || 120) + " days · " + m2m.length + " month-to-month · " + (open.length ? open.length + " open" : "nothing open") + '</span></summary><div class="grid2 even"><div>';
    html += '<section class="o-leases"><h2>Leases coming up</h2><p class="sub">Ending in the next ' + (d.leaseWindowDays || 120) + " days. Lease dates come from the <b>Lease end</b> column in Owner Tenants.</p>" +
      (ending.length ? '<div class="units">' + ending.map(function (x) {
        var days = Math.round((x.end - today) / 864e5);
        var cls = days < 0 ? "neg" : days <= 60 ? "neg" : "mid";
        return '<div class="unit"><span><b>' + esc(x.u.name) + '</b><br><span class="m">Ends ' + fmtDate(x.end) + (x.u.status !== "leased" ? " · listed" : "") + '</span></span><span class="r"><span class="pill ' + cls + '">' + (days < 0 ? Math.abs(days) + " days ago" : days + " days") + "</span></span></div>";
      }).join("") + "</div>" : '<p class="empty">No leases end in that window.</p>') +
      (m2m.length ? '<p class="sub" style="margin:16px 0 8px">Month-to-month (' + m2m.length + ")</p><div class=\"chips\">" + m2m.map(function (u) { return '<span class="chip">' + esc(u.name) + "</span>"; }).join("") + "</div>" : "") +
      (d.portfolio && d.portfolio.error ? '<p class="err" style="margin-top:12px">Couldn\'t load the listings: ' + esc(d.portfolio.error) + "</p>" : "") +
      "</section>";
    html += "</div><div>";
    html += '<section class="o-vac"><h2>Vacancies</h2><p class="sub">Units marked available on the site.</p>' +
      (open.length ? '<div class="units">' + open.map(function (u) {
        var dt = parseDate(u.availableDate);
        return '<div class="unit"><span><b>' + esc(u.name) + '</b><br><span class="m">' + esc(u.address) + " · " + (u.beds === 0 ? "Studio" : u.beds + " bd") + '</span></span><span class="r">' + (dt && dt > today ? "Opens " + fmtDate(dt) : "Available now") + (u.askingRent ? '<br><span class="m">' + money(u.askingRent) + "/mo</span>" : "") + "</span></div>";
      }).join("") + "</div>" : '<p class="empty">Everything is leased.</p>') + "</section>";
    html += "</div></div></details></div>";
    html += "</div>";

    // ----- Deals -----
    // Wholesaler leads and listed homes are kept apart; comps serve both.
    var dBtn = function (id, label) { return '<button type="button" data-dsub="' + id + '" aria-pressed="' + (dealsSub === id) + '">' + label + "</button>"; };
    var dView = function (id, inner) { return '<div class="dsub-view" data-dview="' + id + '"' + (dealsSub === id ? "" : " hidden") + ">" + inner + "</div>"; };
    html += panel("deals") + '<div class="subnav seg" role="group" aria-label="Deals view">' + dBtn("wholesale", "Wholesale") + dBtn("market", "On market") + dBtn("comps", "Comps") + "</div>" +
      dView("wholesale", leadCard() + pipelineCard() + dealPeopleCard(d)) + dView("market", marketCard()) + dView("comps", compsCard()) + "</div>";

    // ----- Money: the numbers, bills, P&L, each home, work in progress -----
    html += panel("money") + '<div class="subnav seg msubnav" role="tablist" aria-label="Money view">' + MSUBS.map(function (m) {
      var on = moneySub === m[0];
      return '<button type="button" role="tab" id="mtab-' + m[0] + '" aria-controls="mview-' + m[0] + '" data-msub="' + m[0] + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '">' + m[1] + (m[0] === "utilities" && billsWaiting ? ' <span class="badge">' + billsWaiting + "</span>" : "") + "</button>";
    }).join("") + "</div>";
    var mView = function (id, inner) { return '<div class="msub-view" role="tabpanel" id="mview-' + id + '" aria-labelledby="mtab-' + id + '" data-mview="' + id + '"' + (moneySub === id ? "" : " hidden") + ">" + inner + "</div>"; };
    var mOver = '<section class="card kpi-card"><div class="today-head"><div><h2>Portfolio health</h2><p class="sub">Numbers through ' + FULL[last] + ", refreshed " + new Date(d.generatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + ".</p></div></div>" + kpiHtml + "</section>";
    var taxYr = sum(taxes, 11) > springTax ? sum(taxes, 11) : springTax * 2;
    var doors = units.length;
    var FIN = finData(d, last + 1, mCost + taxYr / 12, doors);
    var mChart = '<section class="card o-chart"><h2>Month by month</h2><p class="sub">Rental income vs. everything going out (loans, taxes, insurance, utilities, expenses).</p>' +
      '<div class="legend"><span><i style="background:var(--bar-in)"></i>Income</span><span><i style="background:var(--bar-out)"></i>Going out</span><span><i style="background:var(--pos)"></i>Profit</span></div>' +
      '<div id="chart">' + chart(income, totalOut, profit, last) + "</div></section>";
    mOver += '<section class="card o-notes"><h2>Worth knowing</h2><p class="sub">Pulled straight from the numbers.</p><ul class="notes">' +
      notes.slice(0, 3).map(function (x) { return '<li><span class="dot ' + x[0] + '"></span><span>' + esc(x[1]) + "</span></li>"; }).join("") + "</ul></section>";
    // P&L table
    var otherCosts = MONTHS.map(function (_, i) { return insurance[i] + utilities[i] + expenses[i]; });
    // Run rate: the year's property tax spread evenly over 12 months instead of landing in May and November.
    // Uses both installments once the fall bill is entered; until then, twice the spring bill.
    var taxAll = sum(taxes, 11), fallIn = 0; for (var fi = 6; fi < 12; fi++) fallIn += taxes[fi] || 0;
    var taxYear = fallIn > 0 ? taxAll : springTax * 2, taxMonth = taxYear / 12;
    var run = plMode === "run";
    var plTax = run ? MONTHS.map(function () { return taxMonth; }) : taxes;
    var plOut = run ? MONTHS.map(function (_, i) { return totalOut[i] - taxes[i] + taxMonth; }) : totalOut;
    var plProfit = MONTHS.map(function (_, i) { return income[i] - plOut[i]; });
    if (!run) plProfit = profit;
    var plMargin = sum(income, last) ? sum(plProfit, last) / sum(income, last) : 0;
    var lines = [["Rental income", income, "sum"], ["Loan payments", loans, "cost"], [run ? "Property tax (spread)" : "Property tax", plTax, "cost"], ["Everything else", otherCosts, "cost"], ["Insurance", insurance, "sub"], ["Utilities", utilities, "sub"], ["Repairs &amp; expenses", expenses, "sub"], ["Total going out", plOut, "sum"], ["Profit / loss", plProfit, "pl"]];
    // The partial month shows what's entered so far, as is (no tax spreading): same order as the lines above.
    var pOther = PM ? PM.insurance + PM.utilities + PM.expenses : 0, pOut = PM ? PM.loans + PM.taxes + pOther : 0;
    var partVals = PM ? [PM.income, PM.loans, PM.taxes, pOther, PM.insurance, PM.utilities, PM.expenses, pOut, PM.income - pOut] : [];
    // Projected: the month to its end (F.projectMonth, tested in tests/finance.test.js). Shown only, never saved.
    var still = [], projVals = [];
    if (PM) {
      var RN = d.rent || {}, names = {};
      var leases = RN.thisMonth && +RN.thisMonth.slice(5) - 1 === pm ? RN.units || [] : [];
      (d.tenants || []).forEach(function (t) { if (t.unitId && t.name) (names[t.unitId] = names[t.unitId] || []).push(t.name); });
      still = leases.filter(function (x) { return x.due - x.paid >= 1; })
        .map(function (x) { return { tenant: (names[x.unitId] || []).join(" & "), unit: x.unit, amount: Math.round((x.due - x.paid) * 100) / 100 }; });
      var avg3 = function (a) { var t = 0, n = 0; for (var k = Math.max(0, last - 2); k <= last; k++) { t += a[k] || 0; n++; } return n ? t / n : 0; };
      projVals = F.projectMonth(PM, leases, { loans: loans[last], insurance: insurance[last], utilities: avg3(utilities), expenses: avg3(expenses) });
      // The check: no projected line (profit aside) under what's in so far.
      partVals.slice(0, 8).forEach(function (v, i) { if (projVals[i] < v - 0.005) console.error("P&L projected " + lines[i][0] + " is under actual so far", projVals[i], v); });
      // Run rate: both open-month columns carry the spread property tax like every closed month; totals follow.
      if (run) [partVals, projVals].forEach(function (V) { V[2] = taxMonth; V[7] = V[1] + V[2] + V[3]; V[8] = V[0] - V[7]; });
    }
    var mPl = '<section class="card o-pl"><div class="today-head"><div><h2>Profit &amp; loss</h2></div>' +
      '<span class="seg" role="group" aria-label="How property tax is shown"><button type="button" data-plmode="actual" aria-pressed="' + !run + '">Actual</button><button type="button" data-plmode="run" aria-pressed="' + run + '">Run rate</button></span></div>' +
      '<p class="sub">' + (run
        ? "Run rate: this year's property tax (" + money(taxYear) + (fallIn > 0 ? ", both installments" : ", estimated as twice the spring bill") + ") spread evenly at " + money(taxMonth) + " a month, so every month shows what it really costs to hold the portfolio. Everything else is actual."
        : "Operations, from the Monthly Summaries tab. Costs are split into loan payments, property tax, and everything else. Months not entered yet are greyed out. Switch to Run rate to spread property tax across the year.") +
        (pm >= 0 ? " " + MONTHS[pm] + " is still open: <b>actual so far</b> is what's on the Ops tab; <b>projected</b> is rent in so far (the Ops tab or the rent log, whichever is ahead) plus the rent still expected (below), loans and insurance at last month's amounts if not posted yet, and utilities and repairs at the 3-month average. Both stay out of YTD, margin, averages and run rate, and turn into one normal column when the month ends." : "") +
      '</p><div class="tbl-edge"><div class="tbl-wrap"><table><thead><tr><th></th>' +
      MONTHS.map(function (m, i) { return i === pm ? '<th class="sofar" title="On the Ops tab so far; not in YTD until the month ends">' + m + ' (actual so far)</th><th class="partial" data-cur title="Actual so far plus what\'s still expected; never saved to the sheet">' + m + " (projected)</th>" : '<th class="' + (i > last ? "muted" : "") + '"' + (i === last && pm < 0 ? " data-cur" : "") + ">" + m + "</th>"; }).join("") + "<th>YTD</th></tr></thead><tbody>" +
      lines.map(function (L, li) {
        var cls = { cost: "indent cost", sub: "indent subline", pl: "pl" }[L[2]] || "sum";
        return '<tr class="' + cls + '"><td>' + L[0] + "</td>" + L[1].map(function (v, i) {
          if (i === pm) return '<td class="sofar">' + money(partVals[li]) + '</td><td class="partial">' + money(projVals[li]) + "</td>";
          var c = i > last ? "muted" : L[2] === "pl" ? (v < 0 ? "neg" : "pos") : "";
          return '<td class="' + c + '">' + (i > last ? "—" : money(v)) + "</td>";
        }).join("") + '<td class="' + (L[2] === "pl" ? (sum(L[1], last) < 0 ? "neg" : "pos") : "") + '">' + money(sum(L[1], last)) + "</td></tr>";
      }).join("") +
      '<tr class="indent"><td>Margin</td>' + MONTHS.map(function (_, i) { return i === pm ? '<td class="sofar">—</td><td class="partial">' + (projVals[0] ? pct(projVals[8] / projVals[0]) : "—") + "</td>" : '<td class="' + (i > last ? "muted" : "") + '">' + (i > last || !income[i] ? "—" : pct(plProfit[i] / income[i])) + "</td>"; }).join("") + "<td>" + pct(plMargin) + "</td></tr>" +
      "</tbody></table></div></div>" +
      (!PM ? "" : '<div class="h3">Still expected in ' + FULL[pm] + "</div>" + (still.length
        ? '<div class="tbl-wrap"><table class="still"><thead><tr><th>Tenant</th><th>Property</th><th>Amount</th></tr></thead><tbody>' +
          still.map(function (x) { return "<tr><td>" + esc(x.tenant || "—") + "</td><td>" + esc(x.unit) + "</td><td>" + money(x.amount) + "</td></tr>"; }).join("") +
          '<tr class="sum"><td>Total</td><td></td><td>' + money(still.reduce(function (t, x) { return t + x.amount; }, 0)) + "</td></tr></tbody></table></div>"
        : '<p class="empty">Every lease is paid up for ' + FULL[pm] + ".</p>")) + "</section>";
    html += mView("overview", mOver + todoCard(d) + projectsCard(d)) + mView("pnl", mPl + mChart + propertyCard() + histCard()) +
      mView("debt", money3(FIN)) + mView("utilities", expensesPanel(d)) + "</div>";

    html += panel("growth") + growthCards(d, FIN, units) + "</div>";
    html += panel("taxes") + taxCard() + "</div>";
    html += '<footer>Numbers, tenants, lease dates and rent payments come from the P&amp;L sheet in Drive (Innago payment emails are filed there on their own). Vacancies come from the rentals site. Fix either one at its source and refresh this page.</footer></div>';
    var wasOpen = [].map.call(document.querySelectorAll("details.rent[open]"), function (x) { return x.getAttribute("data-unit"); });
    var dealsOpen = [].map.call(document.querySelectorAll("details.deal[open]"), function (x) { return x.getAttribute("data-deal"); });
    if (openDeal) { dealsOpen.push(openDeal); openDeal = ""; }
    $("app").innerHTML = html;
    scDraw(); // the scenario chart sizes itself to the page, so it draws once it is on screen
    if (window.FundLive) window.FundLive.data(d); // Messages: live conversations from the business line
    wasOpen.forEach(function (id) { var x = document.querySelector('details.rent[data-unit="' + id + '"]'); if (x) x.open = true; });
    dealsOpen.forEach(function (id) { var x = document.querySelector('details.deal[data-deal="' + id + '"]'); if (x) x.open = true; });
    plInit();
    applyRentFilter();
    applyDealFilter();
    applyTodayFilter();
    // Keep searches applied, and keep an open profile window current after a save.
    [["thSearch", PEOPLE.tq], ["ppSearch", PEOPLE.q]].forEach(function (x) { var el = $(x[0]); if (el && x[1]) el.dispatchEvent(new Event("input", { bubbles: true })); });
    if (PEOPLE.reopen && PEOPLE.key) { PEOPLE.reopen = false; openPerson(PEOPLE.key); } else refreshPerson();
    // A lead handed over by the iPhone Shortcut (?lead=…) gets read as soon as the page is up.
    if (leadDraft && leadDraft.auto) { leadDraft.auto = false; readLead(); }
  }

  // ---------- Rent: who has paid this month ----------
  // Innago payment emails are filed in the P&L's "Owner Rent" tab on their own (every morning, or "Check Innago").
  // Venmo, checks and cash: "Mark paid". On Today only late or partial rent shows; Rentals has the full list.
  var RENT_PILL = { Paid: "pos", Partial: "mid", Late: "neg", Due: "plain" };
  var rentView = "this";
  function rentCard(d, compact) {
    var R = d.rent || {};
    if (R.error) return compact ? "" : '<section class="card rentc"><h2>Rent</h2><p class="err">Couldn\'t read the Owner Rent tab: ' + esc(R.error) + "</p></section>";
    var list = (rentView === "last" && !compact ? R.last : R.units) || [];
    var mKey = rentView === "last" && !compact ? R.lastMonth : R.thisMonth;
    if (!mKey) return "";
    var mName = FULL[+mKey.slice(5) - 1];
    var order = { Late: 0, Partial: 1, Due: 2, Paid: 3 };
    list = list.slice().sort(function (a, b) { return order[a.status] - order[b.status] || a.unit.localeCompare(b.unit); });
    var n = function (st) { return list.filter(function (x) { return x.status === st; }).length; };
    var owed = list.reduce(function (t, x) { return t + Math.max(0, x.due - x.paid); }, 0);
    var got = list.reduce(function (t, x) { return t + Math.min(x.paid, x.due); }, 0);
    if (compact) {
      var bad = list.filter(function (x) { return x.status === "Late" || x.status === "Partial"; }), paid = list.filter(function (x) { return x.status === "Paid"; });
      if (!bad.length && !paid.length) return "";
      return '<section class="card rentc compact"><div class="today-head"><div><h2>Rent · ' + mName + '</h2><p class="sub">' + (bad.length ? "<b>" + bad.length + "</b> late or short, " + money(owed) + " still out" + planCount(bad) : "Nobody is late or short") + ".</p></div>" +
        '<button type="button" class="act" data-goto="rentals" data-focus=".rentc.full">All rent</button></div>' + bad.map(rentRow).join("") +
        (paid.length ? '<details class="paid-fold"><summary><span class="pill pos">Paid</span> ' + paid.length + " paid · " + money(paid.reduce(function (t, x) { return t + x.paid; }, 0)) + '<span class="m"> Show</span></summary>' + paid.map(rentRow).join("") + "</details>" : "") + "</section>";
    }
    var h = '<section class="card rentc full"><div class="today-head"><div><h2>Rent · ' + mName + "</h2>" +
      '<p class="sub"><b>' + n("Paid") + " of " + list.length + "</b> paid · " + money(got) + " in" + (owed ? ", " + money(owed) + " out" : "") + (n("Late") ? ' · <b class="late">' + n("Late") + " late</b>" : "") + (n("Partial") ? " · " + n("Partial") + " short" : "") +
      ". Late counts from " + (R.graceDays || 3) + " days after the due day.</p></div>" +
      '<span class="seg" role="group" aria-label="Which month"><button type="button" data-rentview="this" aria-pressed="' + (rentView !== "last") + '">' + MONTHS[+R.thisMonth.slice(5) - 1] + '</button><button type="button" data-rentview="last" aria-pressed="' + (rentView === "last") + '">' + MONTHS[+R.lastMonth.slice(5) - 1] + "</button></span></div>";
    var due = list.filter(function (x) { return x.status !== "Paid"; }), paidRows = list.filter(function (x) { return x.status === "Paid"; });
    h += !list.length ? "" : (due.length ? due.map(rentRow).join("") : '<p class="empty">Everyone has paid. 🎉</p>') +
      (paidRows.length ? '<details class="paid-fold"><summary><span class="pill pos">Paid</span> ' + paidRows.length + " home" + (paidRows.length === 1 ? "" : "s") + " · " + money(paidRows.reduce(function (t, x) { return t + x.paid; }, 0)) + '<span class="m"> Show</span></summary>' + paidRows.map(rentRow).join("") + "</details>" : "");
    h += list.length ? "" : '<p class="empty">Add each tenant\'s rent in the <b>Owner Tenants</b> tab (Records sheet) and the month shows here.</p>';
    if ((R.unmatched || []).length) h += '<p class="sub" style="margin:12px 0 4px"><b>Couldn\'t match to a tenant</b> (check the name in Owner Tenants):</p>' + R.unmatched.map(function (x) { return '<div class="rrow other"><span>' + esc(x.tenant) + ' <span class="m">' + money(x.amount) + " · " + esc(x.paidOn) + "</span></span></div>"; }).join("");
    if ((R.other || []).length) h += '<details style="margin-top:10px"><summary class="linkbtn">Other Innago payments, like utility bill-backs (' + R.other.length + ")</summary>" + R.other.map(function (x) { return '<div class="rrow other"><span>' + esc(x.unit || "") + ' <span class="m">' + esc(x.tenant) + " · " + money(x.amount) + " · " + esc(x.paidOn) + "</span></span></div>"; }).join("") + "</details>";
    h += '<div class="acts" style="margin-top:12px"><button type="button" class="act" data-rent-scan>Check Innago now</button>' + (R.scanned ? '<span class="m" style="align-self:center">Last checked ' + new Date(R.scanned).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "</span>" : "") + "</div>";
    return h + "</section>";
  }
  // Late rent follow-ups: who said they'd pay when (Owner Rent Follow-ups tab), plus their last text on the business line.
  var dayFmt = function (s) { var d = parseDate(s); return d ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : ""; };
  var todayKey = function () { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };
  function planCount(bad) {
    var broke = bad.filter(function (x) { return (x.plans || []).some(function (p) { return p.promised && p.promised < todayKey(); }); }).length;
    var none = bad.filter(function (x) { return !(x.plans || []).length; }).length;
    return (none ? " · <b>" + none + "</b> with no word yet" : "") + (broke ? ' · <b class="late">' + broke + " missed their date</b>" : "");
  }
  function unitTenants(id) { return ((LAST && LAST.tenants) || []).filter(function (t) { return t.unitId === id && !(/^\d/.test(t.leaseEnd || "") && t.leaseEnd < todayKey()); }); }
  function planLines(x) {
    if (x.status === "Paid" || x.status === "Due") return "";
    var plans = x.plans || [], today = todayKey();
    var h = plans.length ? plans.map(function (p) {
      var missed = p.promised && p.promised < today;
      return '<span class="plan' + (missed ? " missed" : "") + '">' + (p.tenant ? "<b>" + esc(p.tenant.split(" ")[0]) + "</b> " : "") +
        (p.promised ? (missed ? "said by " : "paying by ") + "<b>" + dayFmt(p.promised) + "</b>" : "no date yet") + (p.amount ? " · " + money(p.amount) : "") +
        (missed ? ' <b class="late">· date passed</b>' : "") + (p.note ? '<span class="pn">' + esc(p.note) + "</span>" : "") +
        '<span class="pn m">' + esc([p.by, p.updated ? dayFmt(p.updated) : ""].filter(Boolean).join(" · ")) + "</span></span>";
    }).join("") : '<span class="plan none">No word yet on when they\'ll pay</span>';
    h += '<button type="button" class="linkbtn plan-edit" data-rent-plan="' + esc(x.unitId) + '" data-month="' + (x.dueDate || "").slice(0, 7) + '">' + (plans.length ? "Update" : "Add what they said") + "</button>";
    var phones = unitTenants(x.unitId).map(function (t) { var k = String(t.phone || "").replace(/\D/g, "").slice(-10); return k.length === 10 ? k : ""; }).filter(Boolean);
    return h + (phones.length ? '<span class="m lasttext" data-lm-last="' + phones.join(",") + '"></span>' : "");
  }
  function rentRow(x) {
    var pays = (x.payments || []).map(function (p) { return money(p.amount) + " " + esc(p.method || "") + (p.paidOn ? " " + esc(fmtDate(parseDate(p.paidOn)).replace(/, \d{4}$/, "")) : ""); }).join(", ");
    var month = (x.dueDate || "").slice(0, 7);
    return '<div class="rrow" data-rent-unit="' + esc(x.unitId) + '"><span><b>' + esc(x.unit) + '</b><span class="m">' +
      money(x.paid) + " of " + money(x.due) + (pays ? " · " + pays : "") + "</span>" + planLines(x) + "</span>" +
      '<span class="r"><span class="pill ' + RENT_PILL[x.status] + '">' + x.status + "</span>" +
      (x.status !== "Paid" ? '<button type="button" class="act" data-rent-mark="' + esc(x.unitId) + '" data-month="' + month + '" data-left="' + Math.max(0, Math.round((x.due - x.paid) * 100) / 100) + '" data-name="' + esc(x.unit) + '">Mark paid</button>' : "") +
 "</span></div>";
  }
  function rentDialog(btn) {
    var dl = $("rentDlg");
    if (!dl) { dl = document.createElement("dialog"); dl.id = "rentDlg"; dl.className = "pdlg"; document.body.appendChild(dl); }
    var m = btn.getAttribute("data-month");
    dl.innerHTML = '<form method="dialog" class="rent-form" id="rentForm" data-unit="' + esc(btn.getAttribute("data-rent-mark")) + '" data-month="' + esc(m) + '">' +
      "<h2>Mark rent paid</h2><p class=\"sub\">" + esc(btn.getAttribute("data-name")) + " · " + FULL[+m.slice(5) - 1] + " " + m.slice(0, 4) + "</p>" +
      '<label>Amount<input name="amount" inputmode="decimal" value="' + esc(btn.getAttribute("data-left")) + '" required></label>' +
      '<label>How they paid<select name="method"><option>Venmo</option><option>Check</option><option>Cash</option><option>Zelle</option><option>Innago</option><option>Other</option></select></label>' +
      '<label>Date paid<input name="paidOn" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></label>' +
      '<label>Note (optional)<input name="note" maxlength="200" placeholder="e.g. paid Sam\'s Venmo"></label>' +
      '<div class="acts"><button type="submit" class="act primary" value="save">Save</button><button type="button" class="act" data-close-dlg>Cancel</button></div></form>';
    dl.showModal();
  }
  function planDialog(btn) {
    var id = btn.getAttribute("data-rent-plan"), m = btn.getAttribute("data-month");
    var R = (LAST && LAST.rent) || {}, x = (R.units || []).concat(R.last || []).filter(function (u) { return u.unitId === id && (u.dueDate || "").slice(0, 7) === m; })[0] || {};
    var ts = unitTenants(id), p = (x.plans || [])[0] || {};
    var dl = $("planDlg");
    if (!dl) { dl = document.createElement("dialog"); dl.id = "planDlg"; dl.className = "pdlg"; document.body.appendChild(dl); }
    dl.innerHTML = '<form method="dialog" class="rent-form" id="planForm" data-unit="' + esc(id) + '" data-month="' + esc(m) + '">' +
      "<h2>Where's the rent?</h2><p class=\"sub\">" + esc(x.unit || id) + " · " + FULL[+m.slice(5) - 1] + " · " + money(Math.max(0, (x.due || 0) - (x.paid || 0))) + " still out</p>" +
      '<label>Who<select name="tenant">' + (ts.length > 1 ? '<option value="">Whole home</option>' : "") + ts.map(function (t) { return "<option" + (t.name === p.tenant ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("") + "</select></label>" +
      '<label>Says they\'ll pay by<input name="promised" type="date" value="' + esc(p.promised || "") + '"></label>' +
      '<label>Amount coming (optional)<input name="amount" inputmode="decimal" value="' + esc(p.amount || "") + '"></label>' +
      '<label>What they said<textarea name="note" maxlength="300" rows="3" placeholder="e.g. Paying the rest Friday by Venmo">' + esc(p.note || "") + "</textarea></label>" +
      '<p class="m">Clear the date and the note to take it off.</p>' +
      '<div class="acts"><button type="submit" class="act primary" value="save">Save</button><button type="button" class="act" data-close-dlg>Cancel</button></div></form>';
    dl.showModal();
  }
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    var pl = t.closest("[data-rent-plan]");
    if (pl) { planDialog(pl); return; }
    var v = t.closest("[data-rentview]");
    if (v) { rentView = v.getAttribute("data-rentview"); if (LAST) { var y = window.scrollY; render(LAST); window.scrollTo(0, y); } return; }
    var mk = t.closest("[data-rent-mark]");
    if (mk) { rentDialog(mk); return; }
    if (t.closest("[data-close-dlg]")) { var dd = t.closest("dialog"); if (dd) dd.close(); return; }
    var la = t.closest("[data-leads-all]");
    if (la) { LEADS_ALL = la.getAttribute("data-leads-all") === "1"; if (LAST) { var y2 = window.scrollY; render(LAST); window.scrollTo(0, y2); } return; }
    var zs = t.closest("[data-zillow-scan]");
    if (zs) {
      zs.disabled = true; zs.textContent = "Checking…";
      FundAPI.run.withSuccessHandler(function (r) { toast(r.message || "Done."); load(); })
        .withFailureHandler(function (err) { zs.disabled = false; zs.textContent = "Check Zillow now"; toast(errText(err)); }).scanZillowNow();
      return;
    }
    var sc = t.closest("[data-rent-scan]");
    if (sc) {
      sc.disabled = true; sc.textContent = "Checking…";
      FundAPI.run.withSuccessHandler(function (r) { toast(r.added ? r.added + " new payment" + (r.added === 1 ? "" : "s") + " filed." : "Nothing new from Innago."); load(); })
        .withFailureHandler(function (err) { sc.disabled = false; sc.textContent = "Check Innago now"; toast(errText(err)); }).scanRentNow();
    }
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "planForm") return;
    e.preventDefault();
    var f = e.target, fd = new FormData(f);
    var x = { unitId: f.getAttribute("data-unit"), month: f.getAttribute("data-month"), tenant: fd.get("tenant"), promised: fd.get("promised"), amount: fd.get("amount"), note: fd.get("note") };
    var R = (LAST && LAST.rent) || {};
    (R.units || []).concat(R.last || []).forEach(function (u) {
      if (u.unitId !== x.unitId || (u.dueDate || "").slice(0, 7) !== x.month) return;
      u.plans = (u.plans || []).filter(function (p) { return (p.tenant || "").toLowerCase() !== String(x.tenant || "").toLowerCase(); });
      if (x.promised || x.note) u.plans.push({ tenant: x.tenant, promised: x.promised, amount: +x.amount || 0, note: x.note, updated: todayKey(), by: (LAST.team || {}).me || "" });
    });
    $("planDlg").close();
    if (LAST) { var y = window.scrollY; render(LAST); window.scrollTo(0, y); }
    FundAPI.run.withSuccessHandler(function () { toast("Saved."); })
      .withFailureHandler(function (err) { toast("Didn't save: " + errText(err)); load(); })
      .saveRentPlan(x);
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "rentForm") return;
    e.preventDefault();
    var f = e.target, fd = new FormData(f), btn = f.querySelector("[type=submit]");
    btn.disabled = true; btn.textContent = "Saving…";
    FundAPI.run.withSuccessHandler(function () { $("rentDlg").close(); toast("Marked paid."); load(); })
      .withFailureHandler(function (err) { btn.disabled = false; btn.textContent = "Save"; toast(errText(err)); })
      .markRentPaid({ unitId: f.getAttribute("data-unit"), month: f.getAttribute("data-month"), amount: fd.get("amount"), method: fd.get("method"), paidOn: fd.get("paidOn"), note: fd.get("note") });
  });

  // ---------- Rentals & tenants ----------
  var rentFilter = "all";
  var IC = {
    text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4"/></svg>',
  };
  var digits = function (p) { var x = String(p || "").replace(/\D/g, ""); if (x.length === 10) x = "1" + x; return x ? "+" + x : ""; };
  var isIOS = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  function smsHref(phones, body) {
    var list = phones.filter(Boolean);
    if (!list.length) return "";
    var b = body ? encodeURIComponent(body) : "";
    if (isIOS) return "sms:/open?addresses=" + list.join(",") + (b ? "&body=" + b : "");
    return "sms:" + list.join(",") + (b ? "?body=" + b : "");
  }
  function mailHref(to, cc, subject, body) {
    var q = [];
    if (cc.length) q.push("cc=" + encodeURIComponent(cc.join(",")));
    if (subject) q.push("subject=" + encodeURIComponent(subject));
    if (body) q.push("body=" + encodeURIComponent(body));
    return "mailto:" + to.map(encodeURIComponent).join(",") + (q.length ? "?" + q.join("&") : "");
  }
  var firstName = function (s) { return String(s || "").trim().split(/\s+/)[0]; };
  var joinNames = function (xs) { return xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]; };

  function rentalsCard(d, units, today) {
    var me = String(d.user || "").toLowerCase();
    var owners = (d.portfolio && d.portfolio.owners) || [];
    var meOwner = owners.filter(function (o) { return String(o.email).toLowerCase() === me; })[0];
    var others = owners.filter(function (o) { return o !== meOwner; });
    var myName = meOwner ? firstName(meOwner.name) : firstName(me.split("@")[0]);
    var ownerPhones = others.map(function (o) { return digits(o.phone); });
    var ownerEmails = others.map(function (o) { return o.email; }).filter(Boolean);
    var team = joinNames(owners.map(function (o) { return firstName(o.name); }));

    var tenantsBy = {}, notesBy = {};
    (d.tenants || []).forEach(function (t) { (tenantsBy[t.unitId] = tenantsBy[t.unitId] || []).push(t); });
    (d.rentalNotes || []).forEach(function (n) { (notesBy[n.unitId] = notesBy[n.unitId] || []).push(n); });

    var openCount = 0, progCount = 0, missing = 0;
    var cards = units.map(function (u) {
      var ts = tenantsBy[u.id] || [];
      var ns = notesBy[u.id] || [];
      var active = ns.filter(function (n) { return n.status === "Open" || n.status === "Scheduled"; })
        .sort(function (a, b) { return (a.status === "Scheduled" ? 0 : 1) - (b.status === "Scheduled" ? 0 : 1) || (a.added < b.added ? -1 : 1); });
      var past = ns.filter(function (n) { return n.status === "Done" || n.status === "Log"; }).sort(function (a, b) { return a.row < b.row ? 1 : -1; });
      var nOpen = active.filter(function (n) { return n.status === "Open"; }).length, nProg = active.length - nOpen;
      openCount += nOpen; progCount += nProg;
      if (u.status === "leased" && !ts.length) missing++;
      var lastNudge = past.filter(function (n) { return n.status === "Log" && /rent/i.test(n.text); })[0];

      var names = ts.map(function (t) { return t.name; }).filter(Boolean);
      var firsts = names.map(firstName);
      var tPhones = ts.map(function (t) { return digits(t.phone); }).filter(Boolean);
      var tEmails = ts.map(function (t) { return t.email; }).filter(Boolean);
      var lease = ts.map(function (t) { return t.lease; }).filter(Boolean)[0];
      var rent = ts.reduce(function (m, t) { return m + (t.rent || 0); }, 0); // whole home, roommates' shares added up
      var dueDay = (ts[0] && ts[0].dueDay) || 1;

      // Rent nudge wording: this month's due date, "is due" or "was due".
      var due = new Date(today.getFullYear(), today.getMonth(), dueDay);
      var dueTxt = (due < today ? "was due " : "is due ") + due.toLocaleDateString("en-US", { month: "long", day: "numeric" });
      var greet = "Hi " + (firsts.length ? joinNames(firsts) : "there") + ", ";
      var nudge = greet + "it's " + myName + " with The Fund (" + team + " are both on this so we're all on the same page). Friendly reminder that rent" + (rent ? " of " + money(rent) : "") + " for " + u.address + " " + dueTxt + ". If you've already paid, thank you, and please ignore this!";
      var intro = greet + "it's " + myName + ". I've included " + joinNames(others.map(function (o) { return firstName(o.name); })) + " so we're all on the same thread.";

      var groupSms = tPhones.length ? smsHref(tPhones.concat(ownerPhones), intro) : "";
      var nudgeSms = tPhones.length ? smsHref(tPhones.concat(ownerPhones), nudge) : "";
      var groupMail = tEmails.length ? mailHref(tEmails, ownerEmails, u.address, greet + "\n\n\n— " + myName + " (The Fund Worldwide)") : "";
      var nudgeMail = tEmails.length ? mailHref(tEmails, ownerEmails, "Rent reminder · " + u.address, nudge + "\n\n— " + myName) : "";

      var endTxt = u.leaseEnds === "month-to-month" ? "Month-to-month" : u.leaseEnds ? "Lease ends " + fmtDate(parseDate(u.leaseEnds)) : u.status === "leased" ? "No lease end date" : "";
      var statusPill = u.status !== "leased" ? '<span class="pill mid">Vacant</span>' : "";

      var s = '<details class="rent" data-unit="' + esc(u.id) + '" data-open="' + (active.length ? 1 : 0) + '" data-missing="' + (u.status === "leased" && !ts.length ? 1 : 0) + '">';
      s += '<summary><span><b>' + esc(u.address) + '</b> <span class="m">' + esc(u.name.indexOf("·") > 0 ? u.name.split("·")[1].trim() : "") + "</span><br>" +
        '<span class="m">' + (names.length ? esc(names.join(" & ")) : u.status === "leased" ? '<i>Tenant not entered</i>' : "No tenant") + (endTxt ? " · " + esc(endTxt) : "") + "</span></span>" +
        '<span class="pills">' + statusPill +
        (nProg ? '<span class="pill prog">' + nProg + " scheduled</span>" : "") +
        (nOpen ? '<span class="pill mid">' + nOpen + " to do</span>" : "") + "</span></summary>";

      s += '<div class="rent-body">';
      if (ts.length) {
        s += ts.map(function (t) {
          var p = digits(t.phone);
          return '<div class="tenant"><b>' + esc(t.name || "Tenant") + "</b>" + (t.rent ? ' <span class="m">· ' + money(t.rent) + (ts.length > 1 ? " share" : "/mo") + ", due the " + ordinal(t.dueDay) + "</span>" : "") +
            '<div class="c">' + [t.phone ? '<a href="tel:' + p + '">' + esc(t.phone) + "</a>" : "", t.email ? '<a href="mailto:' + esc(t.email) + '">' + esc(t.email) + "</a>" : ""].filter(Boolean).join(" · ") + "</div>" +
            (t.notes ? '<div class="c">' + esc(t.notes) + "</div>" : "") +
            ((t.leaseStart || t.leaseEnd || t.deposit) ? '<div class="c">' + [t.leaseStart ? "Lease from " + fmtDate(parseDate(t.leaseStart)) : "", t.leaseEnd === "month-to-month" ? "month-to-month" : t.leaseEnd ? "to " + fmtDate(parseDate(t.leaseEnd)) : "", t.deposit ? "Deposit " + money(t.deposit) + (t.depositAt ? " (" + esc(t.depositAt) + ")" : "") : ""].filter(Boolean).join(" · ") + "</div>" : "") + "</div>";
        }).join("");
        s += '<div class="acts">' +
          (groupSms ? '<a class="act primary" href="' + esc(groupSms) + '">' + IC.text + "Group text</a>" : "") +
          (groupMail ? '<a class="act" href="' + esc(groupMail) + '">' + IC.mail + "Email</a>" : "") +
          (nudgeSms || nudgeMail ? '<a class="act warn" data-nudge="' + esc(u.id) + '" data-name="' + esc(u.name) + '" data-via="' + (nudgeSms ? "text" : "email") + '" href="' + esc(nudgeSms || nudgeMail) + '">' + IC.bell + "Rent nudge</a>" : "") +
          (lease ? '<a class="act" href="' + esc(lease) + '" target="_blank" rel="noopener">' + IC.doc + "Lease</a>" : '<span class="m" style="align-self:center">No lease linked</span>') +
          "</div>";
        if (lastNudge) s += '<p class="m" style="margin:8px 0 0">Last rent nudge: ' + fmtDate(parseDate(lastNudge.added)) + " by " + esc(lastNudge.by) + "</p>";
        if (!tPhones.length && !tEmails.length) s += '<p class="m" style="margin:8px 0 0">Add a phone or email in the Owner Tenants tab to message them.</p>';
      } else if (u.status === "leased") {
        s += '<p class="m" style="margin:12px 0 0">Add the tenant\'s name, phone, email and lease link to this unit\'s row in the <b>Owner Tenants</b> tab (Records sheet).</p>';
      }

      s += '<div class="h3">Notes &amp; repairs</div>';
      s += active.length ? active.map(noteRow).join("") : '<p class="empty" style="font-size:13.5px">Nothing open.</p>';
      s += '<form class="note-add" data-unit="' + esc(u.id) + '" data-name="' + esc(u.name) + '"><input type="text" maxlength="500" placeholder="Add a note or repair…" aria-label="New note for ' + esc(u.address) + '"><button type="submit">Add</button></form>';
      if (past.length) s += '<details style="margin-top:8px"><summary class="linkbtn">Done &amp; history (' + past.length + ")</summary>" + past.map(noteRow).join("") + "</details>";
      s += "</div></details>";
      return s;
    }).join("");

    return '<section class="card o-rentals"><h2>Rentals &amp; tenants</h2><p class="sub">Who\'s in each home, and what\'s open there. Texts and emails include ' + esc(team || "both owners") + " so no conversation is one-on-one. Tenant details live in the P&amp;L's <b>Owner Tenants</b> tab; notes in <b>Owner Rental Notes</b>.</p>" +
      '<div class="rent-tools" role="group" aria-label="Filter rentals">' +
      '<button type="button" data-filter="all" aria-pressed="' + (rentFilter === "all") + '">All ' + units.length + "</button>" +
      '<button type="button" data-filter="open" aria-pressed="' + (rentFilter === "open") + '">Open items ' + (openCount + progCount) + "</button>" +
      (missing ? '<button type="button" data-filter="missing" aria-pressed="' + (rentFilter === "missing") + '">Tenant not entered ' + missing + "</button>" : "") +
      '<button type="button" data-filter="expand" aria-pressed="false">Expand all</button>' +
      "</div><div class=\"rentals\">" + cards + "</div></section>";
  }

  function noteRow(n) {
    if (n.status === "Log") return '<div class="rnote log"><span>' + esc(n.text) + '<span class="m">' + [n.by, n.added ? fmtDate(parseDate(n.added)) : ""].filter(Boolean).map(esc).join(" · ") + "</span></span></div>";
    var cls = n.status === "Open" ? "s-open" : n.status === "Scheduled" ? "s-prog" : "";
    var h = repairBits(LAST || {}, n), u = ((LAST && LAST.portfolio && LAST.portfolio.units) || []).filter(function (x) { return x.id === n.unitId; })[0];
    return '<div class="rnote"><span>' + esc(n.text) + '<span class="m">' + [n.by ? "Added by " + esc(n.by) : "", n.added ? fmtDate(parseDate(n.added)) : "", n.status === "Done" && n.updated ? "done " + esc(n.updated) : ""].filter(Boolean).join(" · ") + "</span>" +
      (h.sub.length ? '<span class="m">' + h.sub.join(" · ") + "</span>" : "") +
      (n.status !== "Done" && h.acts(u ? u.address : n.unitId) ? '<span class="acts" style="margin-top:6px">' + h.acts(u ? u.address : n.unitId) + "</span>" : "") + "</span>" +
      '<span class="rn-side"><select class="' + cls + '" data-note-row="' + n.row + '" aria-label="Status">' + ["Open", "Scheduled", "Done"].map(function (st) { return "<option" + (st === n.status ? " selected" : "") + ">" + st + "</option>"; }).join("") + "</select>" +
      (n.status !== "Done" ? '<input type="datetime-local" class="rn-when" data-visit-row="' + n.row + '" data-status="' + esc(n.status) + '" value="' + (isWhen(n.visit) ? esc(n.visit) : "") + '" aria-label="When it\'s scheduled" title="When it\'s scheduled (shows on the Rentals calendar)">' : "") + "</span></div>";
  }
  /**
   * Joe (the repair helper) on a repair: where it stands with him, the job details, and what an owner can do next:
   * send it to him, OK a job over his limit, or find a pro (our contractors, then Thumbtack) once he passes or goes quiet.
   */
  function repairBits(d, n) {
    var H = d.repairHelp, out = { sub: [], wait: false, needsPro: false, needsOk: false, acts: function () { return ""; } };
    if (!H || n.status === "Log") return out;
    var age = n.added ? Math.round((Date.now() - (parseDate(n.added) || new Date())) / 864e5) : 0;
    var who = esc(H.name);
    out.needsOk = n.helper === "Needs OK";
    out.wait = n.helper === "Asked" && age < 1;
    out.needsPro = n.helper === "Passed" || (n.helper === "Asked" && age >= 1);
    out.sub = [
      n.helper === "Asked" ? (age >= 1 ? '<b class="late">' + who + " hasn't answered</b>" : "Sent to " + who) :
        n.helper === "Taking it" ? who + " has it" : out.needsOk ? '<b class="late">' + who + " needs your OK</b>" : n.helper === "Passed" ? '<b class="late">' + who + " passed</b>" : "",
      n.trade ? esc(n.trade) : "", n.pro ? "Pro: " + esc(n.pro) : "", n.visit ? "Visit: " + esc(fmtWhen(n.visit)) : "", n.cost ? "Cost " + money(n.cost) : "", n.details ? esc(n.details) : "",
    ].filter(Boolean);
    out.acts = function (address) {
      var a = "";
      if (!n.helper || n.helper === "Passed") a += '<button type="button" class="act" data-helper="' + n.row + '" data-choice="ask">' + (n.helper ? "Ask " + who + " again" : "Send to " + who) + "</button>";
      if (out.needsOk) a += '<button type="button" class="act primary" data-approve="' + n.row + '">OK ' + (n.cost ? money(n.cost) : "it") + "</button>";
      if (H.phone && (n.helper === "Asked" || out.needsOk)) a += '<a class="act" href="' + esc(smsHref([digits(H.phone)], "Hi " + H.name + ", " + (out.needsOk ? "OK on the " + money(n.cost) + " job at " + address + "." : "new repair at " + address + ": " + n.text + ". Can you take it? " + H.page))) + '">' + IC.text + "Text " + who + "</a>";
      if (out.needsPro || !n.helper) {
        var pros = ((d.contacts || []).filter(function (c) { return c.type === "Contractor" && c.phone; }));
        a += '<details class="findpro"><summary class="act">Find a pro</summary><div class="findpro-list">' +
          pros.map(function (c) { return '<span><b>' + esc(c.name) + "</b>" + (c.tags ? ' <span class="m">' + esc(c.tags) + "</span>" : "") + ' <a href="tel:' + esc(digits(c.phone)) + '">Call</a> <a href="' + esc(smsHref([digits(c.phone)], "Hi " + firstName(c.name) + ", it's " + ((d.team && d.team.me) || "") + " with The Fund. Got a repair at " + address + ": " + n.text + ". Can you take a look?")) + '">Text</a></span>'; }).join("") +
          (pros.length ? "" : '<span class="m">No contractors saved yet. Add them in People with type Contractor.</span>') +
          '<a href="https://www.thumbtack.com/in/fort-wayne/' + esc((H.trades || {})[n.trade] || "handyman") + '" target="_blank" rel="noopener">' + esc(n.trade && n.trade !== "Other" ? n.trade : "Handyman") + " pros on Thumbtack ↗</a></div></details>";
      }
      return a;
    };
    return out;
  }
  function ordinal(n) { var s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function applyRentFilter() {
    [].forEach.call(document.querySelectorAll("details.rent"), function (x) {
      x.hidden = rentFilter === "open" ? x.getAttribute("data-open") !== "1" : rentFilter === "missing" ? x.getAttribute("data-missing") !== "1" : false;
    });
  }
  document.addEventListener("click", function (e) {
    var f = e.target.closest && e.target.closest(".rent-tools button");
    if (f) {
      var k = f.getAttribute("data-filter");
      if (k === "expand") {
        var all = document.querySelectorAll("details.rent:not([hidden])"), anyClosed = [].some.call(all, function (x) { return !x.open; });
        [].forEach.call(all, function (x) { x.open = anyClosed; });
        f.textContent = anyClosed ? "Collapse all" : "Expand all";
        return;
      }
      rentFilter = k;
      [].forEach.call(document.querySelectorAll(".rent-tools button[data-filter]:not([data-filter=expand])"), function (b) { b.setAttribute("aria-pressed", String(b === f)); });
      applyRentFilter();
      return;
    }
    // Rent nudge: let the text/email open, and record it on the rental so both owners see it went out.
    var nb = e.target.closest && e.target.closest("a[data-nudge]");
    if (nb) FundAPI.run.withSuccessHandler(load).addRentalNote(nb.getAttribute("data-nudge"), nb.getAttribute("data-name"), "Rent nudge sent by " + nb.getAttribute("data-via"), "Log");
  });

  // ---------- Deals (flip leads from wholesalers) ----------
  var DEALS = { list: [], rehab: [], statuses: [] };
  var openDeal = "";        // a deal to open after the next refresh (the one just saved)
  var leadDraft = null;     // what's typed in the New lead form, kept across refreshes
  var dealFilter = "active";
  var dealSort = "best";    // "best" = furthest under your max offer first; "new" = newest first
  // [field, label, kind]: "n" = dollars or a count, "y" = a year (no comma), "p" = a percent, "wide" = full-width text
  var LEAD_FIELDS = [["address", "Address", "wide"], ["from", "From (wholesaler)"], ["asking", "Asking", "n"], ["arv", "ARV", "n"], ["sqft", "Sq ft", "n"], ["bedsBaths", "Beds/Baths"], ["yearBuilt", "Year built", "y"], ["assessed", "Assessed value", "n"], ["photoLink", "Listing / photos link", "wide"]];
  var DEAL_PILL = { "New": "mid", "Sent to GC": "prog", "Bid in": "pos", "Offer made": "prog", "Under contract": "pos", "Passed": "plain", "Closed": "plain" };
  var dealDone = function (st) { return st === "Passed" || st === "Closed"; };
  var errText = function (err) { return (err && err.message) || String(err); };

  // "$85,000", "85k" and "1.2m" all work. Returns "" when it isn't a number.
  function numIn(v, exact) {
    var m = /^(-?\d*\.?\d+)(k|m)?$/.exec(String(v == null ? "" : v).replace(/[$,%\s]/g, "").toLowerCase());
    if (!m) return "";
    var n = parseFloat(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
    return exact ? n : Math.round(n);
  }
  function fld(key, label, val, kind) {
    var num = kind === "n" || kind === "p" || kind === "y";
    var shown = val == null ? "" : typeof val !== "number" ? val : kind === "y" ? String(val) : val.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return '<label class="' + (kind === "wide" ? "wide" : "") + '" data-for="' + key + '">' + esc(label) +
      '<input type="text" data-f="' + key + '"' + (num ? ' data-n="' + kind + '" inputmode="decimal"' : "") + ' value="' + esc(shown) + '" autocomplete="off"></label>';
  }

  // The lead handed over by the iPhone Shortcut's "review first" option.
  (function () {
    var q = new URLSearchParams(location.search), text = (q.get("lead") || "").trim();
    if (text) { try { history.replaceState(null, "", location.pathname); } catch (e) {} }
    if (text) { leadDraft = { lead: text, open: true, auto: true }; tab = "deals"; }
  })();

  function leadCard() {
    var L = leadDraft || {};
    return '<details class="card lead-card" id="leadCard"' + (L.open ? " open" : "") + '><summary><h2>New lead</h2><span class="act primary">' + (L.open ? "Close" : "+ Add a lead") + "</span></summary>" +
      '<p class="sub">Paste the wholesaler\'s text, tap <b>Read it</b>, check the numbers, then save.' + (DEALS.intake ? " Leads sent from the iPhone Shortcut land in the pipeline below on their own." : "") + "</p>" +
      '<textarea data-f="lead" rows="5" maxlength="5000" placeholder="Paste the lead text here…" aria-label="Lead text">' + esc(L.lead || "") + "</textarea>" +
      '<div class="save-bar"><button type="button" class="act primary" data-lead="read"' + (L.busy ? " disabled" : "") + ">" + (L.busy === "read" ? "Reading…" : "Read it") + '</button><span class="m">' + esc(L.msg || "") + "</span></div>" +
      '<div class="fields">' + LEAD_FIELDS.map(function (f) { return fld(f[0], f[1], L[f[0]], f[2]); }).join("") + "</div>" +
      '<div class="save-bar"><button type="button" class="act primary" data-lead="save"' + (L.busy ? " disabled" : "") + ">" + (L.busy === "save" ? "Saving…" : L.dupOk ? "Save anyway" : "Save lead") + "</button>" +
      '<button type="button" class="act" data-lead="clear"' + (L.busy ? " disabled" : "") + '>Clear</button><span class="m">' + esc(L.saveMsg || "") + "</span></div></details>";
  }
  function drawLead() { var el = $("leadCard"); if (el) el.outerHTML = leadCard(); }

  function readLead() {
    var L = leadDraft = leadDraft || { open: true };
    var text = String(L.lead || "").trim();
    L.saveMsg = "";
    if (!text) { L.msg = "Paste the text first."; drawLead(); return; }
    L.busy = "read"; L.msg = ""; drawLead();
    FundAPI.run.withSuccessHandler(function (p) {
      p = p || {};
      L.busy = "";
      var found = LEAD_FIELDS.filter(function (f) { if (p[f[0]] == null || p[f[0]] === "") return false; L[f[0]] = p[f[0]]; return true; }).length;
      L.repairs = p.repairs || null;
      L.msg = (found ? (p.via === "claude" ? "Read by Claude." : "Read with the built-in rules.") + " Check the numbers before saving." : "Couldn't pick anything out of that. Type in what you know below.") +
        (p.repairs ? " Their repair estimate (" + money(p.repairs) + ") goes in the notes." : "") + (p.warning ? " " + p.warning : "");
      if (leadDraft === L) drawLead();
    }).withFailureHandler(function (err) {
      L.busy = ""; L.msg = "Couldn't read it: " + errText(err);
      if (leadDraft === L) drawLead();
    }).parseLeadText(text);
  }

  function saveLead() {
    var L = leadDraft = leadDraft || { open: true };
    var d = { lead: String(L.lead || "").trim() }, bad = "";
    LEAD_FIELDS.forEach(function (f) {
      var v = L[f[0]];
      if (v == null || String(v).trim() === "") return;
      if (f[2] !== "n" && f[2] !== "y") { d[f[0]] = String(v).trim(); return; }
      var n = typeof v === "number" ? v : numIn(v);
      if (n === "") bad = bad || f[1]; else d[f[0]] = n;
    });
    L.saveMsg = "";
    if (bad) L.saveMsg = "Check the number in " + bad + ".";
    else if (!d.lead && !d.address) L.saveMsg = "Paste the lead text or type an address first.";
    else if (!L.dupOk) {
      // Wholesalers re-send the same house. Match on house number + street name among open deals.
      var norm = function (a) { return String(a || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).join(" "); };
      var want = norm(d.address);
      var dup = want.split(" ").length === 2 && (DEALS.list || []).filter(function (x) { return !dealDone(x.status) && norm(x.address) === want; })[0];
      if (dup) { L.dupOk = true; L.saveMsg = "You already have " + (dup.address || dup.id) + " (" + dup.status + "). Tap Save anyway to add it again."; }
    }
    if (L.saveMsg) { drawLead(); return; }
    if (L.repairs) d.notes = "Wholesaler says repairs ≈ " + money(L.repairs);
    L.busy = "save"; drawLead();
    FundAPI.run.withSuccessHandler(function (id) {
      if (leadDraft === L) leadDraft = null;
      openDeal = id; dealFilter = "active";
      load();
    }).withFailureHandler(function (err) {
      L.busy = ""; L.saveMsg = "Couldn't save: " + errText(err);
      if (leadDraft === L) drawLead();
    }).addDeal(d);
  }

  // The flip math. Hold & close is a percent of ARV (holding costs, closing both ways, agent on the sale).
  //   Target profit: max offer = ARV − rehab − hold & close − the profit you want
  //   70% rule:      max offer = 70% of ARV − rehab
  function dealMath(d) {
    var n = function (x) { return typeof x === "number" && isFinite(x) ? x : 0; };
    var rehab = (DEALS.rehab || []).reduce(function (t, r) { return t + n(d[r[0]]); }, 0) +
      (d.extraLines || []).reduce(function (t, x) { return t + n(x.value); }, 0);
    var arv = n(d.arv), asking = n(d.asking);
    // No real rehab numbers yet? Use the quick estimate: square feet × the Light / Medium / Heavy rate.
    var level = (DEALS.rates || {})[d.rehabLevel] ? d.rehabLevel : "Medium", rate = (DEALS.rates || {})[level] || 0, est = false;
    if (!rehab && n(d.sqft) && rate) { rehab = Math.round(n(d.sqft) * rate); est = true; }
    var holdPct = d.holdPct == null ? 10 : n(d.holdPct);
    var target = d.targetProfit == null ? 30000 : n(d.targetProfit);
    var is70 = d.method === "70";
    var hold = arv * holdPct / 100;
    var max = arv ? Math.round(is70 ? arv * 0.7 - rehab : arv - rehab - hold - target) : null;
    var profit = arv && asking ? Math.round(arv - asking - rehab - hold) : null;
    var M = { arv: arv, asking: asking, rehab: rehab, holdPct: holdPct, hold: hold, target: target, is70: is70, max: max, profit: profit, cls: "mid", est: est, level: level, rate: rate, word: "" };
    var hit = is70 ? "" : " At that price you clear your " + money(target) + " target.";
    if (!arv) M.verdict = "Add the ARV to see the math.";
    else if (!rehab) M.verdict = "No rehab numbers or square footage yet. Before rehab the most you could pay is " + money(max) + "; every rehab dollar comes straight off that.";
    else if (max <= 0) { M.cls = "neg"; M.word = "Pass"; M.verdict = "Pass: doesn't work at any price with these numbers."; }
    else if (!asking) M.verdict = "Worth it at " + money(max) + " or less. Add the asking price to compare.";
    else if (asking <= max) { M.cls = "pos"; M.word = "Works"; M.verdict = "Works at asking: " + money(max - asking) + " under your max offer of " + money(max) + "."; }
    else if (asking <= max * 1.1) { M.word = "Close"; M.verdict = "Close: offer " + money(max) + " or less, " + money(asking - max) + " (" + pct((asking - max) / asking) + ") under asking." + hit; }
    else { M.cls = "neg"; M.word = "Too high"; M.verdict = "Too high: offer " + money(max) + " or less, " + money(asking - max) + " (" + pct((asking - max) / asking) + ") under asking." + hit; }
    M.ready = !!(arv && rehab);
    // How far under (+) or over (−) your max offer the asking price is. Used to sort the pipeline.
    M.spread = M.ready && asking ? max - asking : null;
    if (M.ready && est) M.verdict += " Rehab is a quick estimate (" + level.toLowerCase() + ", $" + rate + "/sq ft) and the ARV is the wholesaler's until you check comps.";
    return M;
  }
  // Which ARV the math runs on, per deal: "deal" (the deal's own), "appr" (likely appraisal) or "safe" (appraisal-safe). View only, never saved.
  var arvView = {};
  // Which tab is showing in each open deal. View only.
  var dealTab = {};
  var ARV_VIEWS = [["deal", "Deal ARV"], ["appr", "Likely appraisal"], ["safe", "Appraisal-safe"]];
  // What-if offer typed into a deal's math, per deal. View only, never saved.
  var offerTry = {};
  // The math on the ARV picked for this view. Returns null when the view needs an appraiser check that isn't there.
  function mathFor(d, view) {
    var P = view && view !== "deal" ? appraiserCheck(d) : null;
    if (view && view !== "deal" && !P) return null;
    var base = P ? dealMath(d) : null;
    var M = dealMath(P ? Object.assign({}, d, { arv: view === "safe" ? P.safe : P.est }) : d);
    return { M: M, P: P, base: base };
  }
  // Every dollar of a flip bought at one price: what you pay, what's in it, what it sells for, what's left.
  function atPrice(M, price) {
    var allIn = price + M.rehab + M.hold, profit = Math.round(M.arv - allIn);
    return { pay: money(price), allIn: money(allIn), profit: (profit < 0 ? "−" : "+") + money(Math.abs(profit)), cls: profit < 0 ? "neg" : "pos", ret: allIn > 0 ? pct(profit / allIn) : "—" };
  }
  function tryCells(M, raw) {
    var n = numIn(raw || "");
    return n === "" || !(n > 0) ? null : atPrice(M, n);
  }
  function mathHtml(d, view) {
    var F = mathFor(d, view);
    if (!F) return '<p class="m" style="margin:8px 0 0">No appraiser check yet for this house (it needs the square footage and sold comps within a mile), so there\'s no appraised value to run.</p>';
    var M = F.M, P = F.P, base = F.base, t = "";
    if (M.arv && M.ready) {
      var cols = [];
      if (M.asking) cols.push({ h: "At asking", c: atPrice(M, M.asking) });
      if (M.max > 0) cols.push({ h: "At your max", c: atPrice(M, M.max), max: true });
      var tv = offerTry[d.id] || (d.offer ? money(d.offer) : ""), T = tryCells(M, tv);
      var cell = function (c, k, extra) { return "<td" + (extra || "") + ">" + (c ? c[k] : "—") + "</td>"; };
      var row = function (label, k, cls) {
        return '<tr class="' + (cls || "") + '"><td>' + label + "</td>" + cols.map(function (o) { return cell(o.c, k, k === "profit" ? ' class="' + o.c.cls + '"' : ""); }).join("") +
          '<td data-tc="' + k + '"' + (k === "profit" && T ? ' class="' + T.cls + '"' : "") + ">" + (T ? T[k] : "—") + "</td></tr>";
      };
      var same = function (v) { return cols.map(function () { return "<td>" + v + "</td>"; }).join("") + "<td>" + v + "</td>"; };
      t = '<div class="math offers"><table><thead><tr><th></th>' + cols.map(function (o) { return "<th" + (o.max ? ' class="hl"' : "") + ">" + o.h + "</th>"; }).join("") +
        '<th><label class="try"><span>Try an offer</span><input type="text" class="try-offer" inputmode="decimal" autocomplete="off" placeholder="$" value="' + esc(tv) + '" aria-label="Try an offer"></label></th></tr></thead><tbody>' +
        row("You pay", "pay") +
        '<tr><td>' + (M.est ? "Rehab (estimate)" : "Rehab") + "</td>" + same("+" + money(M.rehab)) + "</tr>" +
        '<tr><td>Hold/close ' + M.holdPct + "%</td>" + same("+" + money(M.hold)) + "</tr>" +
        row("All-in", "allIn", "sum") +
        '<tr><td>Sells for' + (P ? (view === "safe" ? " (appraisal-safe)" : " (likely appraisal)") : " (ARV)") + "</td>" + same(money(M.arv)) + "</tr>" +
        row("Profit", "profit", "pl") +
        row("Return on all-in", "ret") +
        "</tbody></table></div>";
      // How the max offer was figured, in one line.
      t += '<p class="m how">' + (M.is70
        ? "Max offer = 70% of " + money(M.arv) + " ARV (" + money(M.arv * 0.7) + ") − " + money(M.rehab) + " rehab = <b>" + money(M.max) + "</b>."
        : "Max offer = " + money(M.arv) + " ARV − " + money(M.rehab) + " rehab − " + money(M.hold) + " hold &amp; close − " + money(M.target) + " target profit = <b>" + money(M.max) + "</b>. Pay that and you clear your " + money(M.target) + ".") + "</p>";
    } else if (M.arv) {
      t = '<p class="m" style="margin:8px 0 0">Max offer before rehab: ' + money(M.max) + ".</p>";
    }
    var cmp = "";
    if (P && base && base.arv) {
      var dd = function (n) { return (n > 0 ? "+" : n < 0 ? "−" : "") + money(Math.abs(n)); };
      cmp = '<p class="m" style="margin:8px 0 0">Vs the deal ARV of ' + money(base.arv) + ": ARV " + dd(M.arv - base.arv) + ", max offer " + dd(M.max - base.max) +
        (M.profit != null && base.profit != null ? ", profit at asking " + dd(M.profit - base.profit) : "") + "." +
        (P.odds != null ? " The deal ARV has a " + Math.round(P.odds * 100) + "% chance of appraising (" + P.level + ")." : "") + "</p>";
    }
    return '<div class="verdict ' + M.cls + '">' + esc(M.verdict) + "</div>" + t + cmp + brrrrHtml(d, view);
  }
  // Keep it as a rental and pull our cash back out: buy, rehab, then refinance at 75% of what the bank appraises.
  // The refi goes off the appraisal-safe value (the bank's appraiser decides), else the deal ARV. Costs follow CONFIG.RENTAL / FLIP.
  var NOCASH = { LTV: 0.75, REFI_COST: 0.02, HOLD_MONTHS: 6 };
  function rentGuess(d) {
    var beds = bedsBathsOf(d.bedsBaths).beds; if (!LAST || !beds) return null;
    var skip = (((MARKET.data || {}).rental) || {}).SKIP_UNITS || ["third-st-1", "third-st-2", "archer-1", "archer-2"], rent = {};
    (LAST.tenants || []).forEach(function (t) { if (t.unitId) rent[t.unitId] = (rent[t.unitId] || 0) + (t.rent || 0); });
    var xs = ((LAST.portfolio || {}).units || []).filter(function (u) { return rent[u.id] && u.beds === beds && skip.indexOf(u.id) < 0; })
      .map(function (u) { return rent[u.id]; }).sort(function (a, b) { return a - b; });
    return xs.length ? { rent: Math.round(quant(xs, 0.5) / 25) * 25, n: xs.length, beds: beds } : null;
  }
  function noCash(d, view) {
    var M = dealMath(d), P = appraiserCheck(d), md = MARKET.data || {};
    var R = Object.assign({ RATE: 0.07, YEARS: 20, TAX_RATE: 0.0225, INSURANCE: 100, CAPEX: 0.05, RESERVES: 0.30 }, md.rental || {});
    var F = Object.assign({ BUY_CLOSING: 0.03, UTILITIES: 150 }, md.flip || {});
    // Refi on the value picked above the math (Deal ARV / Likely appraisal / Appraisal-safe).
    var value = P && view === "appr" ? P.est : P && view !== "deal" ? P.safe : M.arv;
    if (!value || !M.rehab) return null;
    var loan = Math.round(value * NOCASH.LTV), refi = Math.round(loan * NOCASH.REFI_COST);
    var taxMo = (d.assessed || M.asking || M.arv) * R.TAX_RATE / 12, holdPer = NOCASH.HOLD_MONTHS * (R.INSURANCE + F.UTILITIES + taxMo);
    // Price where everything we put in (price, closing, rehab, holding, refi costs) equals the new loan.
    var max = Math.floor((loan - M.rehab - holdPer - refi) / (1 + F.BUY_CLOSING) / 500) * 500;
    var G = rentGuess(d), pi = pmt(loan, R.RATE, R.YEARS);
    var at = function (price) {
      var allIn = Math.round(price * (1 + F.BUY_CLOSING) + M.rehab + holdPer + refi), left = allIn - loan, o = { price: price, allIn: allIn, left: left };
      if (G) o.cf = Math.round(G.rent - taxMo - R.INSURANCE - G.rent * (R.RESERVES + R.CAPEX) - pi);
      return o;
    };
    return { value: value, basis: P && view === "appr" ? "likely appraisal" : P && view !== "deal" ? "appraisal-safe value" : "deal ARV", loan: loan, refi: refi, max: max, pi: Math.round(pi), G: G, R: R, ask: M.asking ? at(M.asking) : null, top: max > 0 ? at(max) : null, rehab: M.rehab, est: M.est, taxMo: Math.round(taxMo) };
  }
  // Property tax follows the county's assessed value. Without one we stand in the asking price and say so.
  function taxNote(assessed) { return assessed ? "on " + money(assessed) + " assessed" : "not checked: add the assessed value"; }
  function brrrrHtml(d, view) {
    var N = noCash(d, view);
    if (!N) return "";
    var left = function (o) { return o.left <= 0 ? '<span class="pos">' + money(-o.left) + " back</span>" : '<span class="neg">' + money(o.left) + " stuck</span>"; };
    var cf = function (o) { return o.cf == null ? "—" : '<span class="' + (o.cf < 0 ? "neg" : "") + '">' + (o.cf < 0 ? "−" : "") + money(Math.abs(o.cf)) + "/mo</span>"; };
    var cols = [N.ask && ["At asking", N.ask], N.top && ["No cash left in", N.top]].filter(Boolean);
    var row = function (l, f) { return "<tr><td>" + l + "</td>" + cols.map(function (c) { return "<td>" + f(c[1]) + "</td>"; }).join("") + "</tr>"; };
    var word = !N.top ? "No price leaves our cash out: rehab and costs are more than the refi loan."
      : !N.ask ? "Pay " + money(N.max) + " or less and the refi hands back everything we put in."
      : N.ask.left <= 0 ? "Works at asking: the refi gives back all our cash" + (N.ask.left < 0 ? " plus " + money(-N.ask.left) : "") + "."
      : "At asking, " + money(N.ask.left) + " stays in the house after the refi. Offer " + money(N.max) + " or less to get it all back.";
    return '<div class="h3" style="margin-top:14px"><span>Keep it as a rental, no cash left in</span></div>' +
      '<div class="verdict ' + (!N.top ? "neg" : N.ask && N.ask.left > 0 ? "mid" : "pos") + '">' + esc(word) + "</div>" +
      (cols.length ? '<div class="math"><table><thead><tr><th></th>' + cols.map(function (c) { return "<th>" + c[0] + "</th>"; }).join("") + "</tr></thead><tbody>" +
        row("You pay", function (o) { return money(o.price); }) +
        row("All-in", function (o) { return money(o.allIn); }) +
        row("Refi loan", function () { return money(N.loan); }) +
        row("Our cash", left) +
        row("Cash flow after refi", cf) + "</tbody></table></div>" : "") +
      '<p class="m how">Refi at ' + Math.round(NOCASH.LTV * 100) + "% of " + money(N.value) + " (" + N.basis + "; switch above to run another value)" +
      ". All-in = price + " + Math.round(((MARKET.data || {}).flip || {}).BUY_CLOSING * 100 || 3) + "% closing + " + money(N.rehab) + " rehab" + (N.est ? " (estimate)" : "") + " + " + NOCASH.HOLD_MONTHS + " months of tax, insurance and utilities + " + money(N.refi) + " refi costs. " +
      (N.G ? "Cash flow uses " + money(N.G.rent) + "/mo rent (middle of our " + N.G.n + " " + N.G.beds + "-bed rentals), less " + money(N.taxMo) + "/mo tax (" + taxNote(d.assessed) + "), insurance, " + Math.round((N.R.RESERVES + N.R.CAPEX) * 100) + "% for repairs, vacancy and replacements, and the " + money(N.pi) + "/mo loan (" + (N.R.RATE * 100).toFixed(1).replace(/\.0$/, "") + "%, " + N.R.YEARS + " years)."
        : "Add beds/baths to estimate rent and cash flow.") + "</p>";
  }
  // The bottom line, pinned above the tabs so it's there whatever you're looking at.
  function toplineHtml(d, view) {
    var F = mathFor(d, view) || mathFor(d, "deal"), M = F.M;
    var tile = function (l, v, cls) { return '<div class="' + (cls || "") + '"><span class="l">' + l + "</span><b>" + v + "</b></div>"; };
    if (!M.ready) return tile("Max offer", M.arv ? money(M.max) + " before rehab" : "Needs ARV") + tile("Asking", M.asking ? money(M.asking) : "—");
    var atAsk = M.asking ? atPrice(M, M.asking) : null;
    return tile("Offer up to", M.max > 0 ? money(M.max) : "No price works", M.cls) +
      tile("Asking", M.asking ? money(M.asking) : "—") +
      tile("Gap", M.asking && M.max > 0 ? (M.asking > M.max ? money(M.asking - M.max) + " over" : money(M.max - M.asking) + " under") : "—", M.cls) +
      tile("Profit at asking", atAsk ? atAsk.profit : "—", atAsk ? atAsk.cls : "");
  }
  function refreshMath(card) {
    var d = collectDealFull(card), view = arvView[card.getAttribute("data-deal")] || "deal";
    var mb = card.querySelector("[data-math]"); if (mb) mb.innerHTML = mathHtml(d, view);
    var tb = card.querySelector("[data-topline]"); if (tb) tb.innerHTML = toplineHtml(d, view);
  }

  // The text to the GC: short on purpose.
  function gcText(d, link) {
    var addr = String(d.address || "").trim();
    return "Hey " + (DEALS.gcName || "there") + ", new house" + (addr ? ": " + addr : "") + "\n\n" +
      "Photos, comps and the bid sheet are all on this link. Put your numbers in and hit Send bid at the bottom:\n" + link + "\n\n" +
      "Same link works if you want to change them later. Thanks!";
  }
  function gcLink(d) {
    if (!DEALS.bidUrl || !d.key) return "";
    return DEALS.bidUrl + (DEALS.bidUrl.indexOf("?") < 0 ? "?" : "&") + "bid=" + encodeURIComponent(d.id) + "&k=" + encodeURIComponent(d.key);
  }
  // The quick version that goes out first: a few photos and three taps, no bid.
  function deskText(d, link) {
    var st = String(d.address || "").split(",")[0].trim();
    return "Hey " + (DEALS.gcName || "there") + ", got a possible flip" + (st ? " at " + st : "") + ". No need to drive out yet, can you look at the pics and tell me if it's worth a walk? Takes a minute: " + link;
  }
  function sendBox(title, body, link) {
    var gc = digits(DEALS.gcPhone);
    var sms = gc ? smsHref([gc], body) : (isIOS ? "sms:&body=" : "sms:?body=") + encodeURIComponent(body);
    return '<div class="h3"><span>' + title + '</span></div>' +
      '<p class="lead-raw" style="margin:0">' + esc(body) + "</p>" +
      '<div class="gclink"><input type="text" readonly value="' + esc(link) + '" aria-label="' + title + ' link"><button type="button" class="act" data-gc-copy>Copy</button>' +
      '<a class="act" data-gc-preview href="' + esc(link + "&preview=1") + '" target="_blank" rel="noopener">Preview his page</a>' +
      '<a class="act primary" data-gc-text href="' + esc(sms) + '">' + IC.text + "Text " + esc(DEALS.gcName || "GC") + "</a></div>";
  }
  function extraRow(p) {
    return '<div class="line" data-xrow><input type="text" class="x-label" placeholder="Category" maxlength="60" value="' + esc(p.label || "") + '" aria-label="Category">' +
      '<span class="money"><span>$</span><input type="text" class="x-val" inputmode="decimal" autocomplete="off" value="' + (p.value == null ? "" : esc(Number(p.value).toLocaleString("en-US"))) + '" aria-label="Amount"></span>' +
      '<button type="button" class="act" data-x-rm aria-label="Remove line">×</button></div>';
  }

  // Sold comps on Zillow: same zip, same bedrooms, square footage within 20%, sold in the last 6 months.
  // Zillow only lands on the right area when the link has the city, state and zip, so without all three
  // this falls back to looking the address up.
  function compsLink(d) {
    var addr = String(d.address || "").trim();
    if (!addr) return null;
    var m = /,\s*([A-Za-z][A-Za-z .'-]*?),?\s+([A-Za-z]{2})\.?\s+(\d{5})(?:-\d{4})?\s*$/.exec(addr);
    if (!m) return { href: "https://www.zillow.com/homes/" + encodeURIComponent(addr.replace(/[,#]/g, " ").replace(/\s+/g, "-")) + "_rb/", label: "Look up on Zillow", exact: false };
    var f = { rs: { value: true }, fsba: { value: false }, fsbo: { value: false }, nc: { value: false }, cmsn: { value: false }, auc: { value: false }, fore: { value: false }, doz: { value: "6m" } };
    var bb = /^(\d+)\s*\/\s*(\d+(?:\.\d)?)$/.exec(String(d.bedsBaths || "").trim());
    if (bb) { f.beds = { min: +bb[1], max: +bb[1] }; f.baths = { min: Math.floor(+bb[2]) || 1 }; }
    if (typeof d.sqft === "number" && d.sqft > 0) f.sqft = { min: Math.floor(d.sqft * 0.8 / 50) * 50, max: Math.ceil(d.sqft * 1.2 / 50) * 50 };
    var slug = (m[1].trim() + " " + m[2] + " " + m[3]).toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return { href: "https://www.zillow.com/" + slug + "/sold/?searchQueryState=" + encodeURIComponent(JSON.stringify({ filterState: f, isListVisible: true })), label: "Sold comps", exact: true, zip: m[3] };
  }

  function dealCard(d) {
    var M = dealMath(d), link = gcLink(d), C = compCheck(d), P = appraiserCheck(d);
    var arvHigh = C.n && C.diff != null && C.diff > 0.1;
    var added = parseDate(String(d.added || "").slice(0, 10));
    var comps = compsLink(d);
    var s = '<details class="deal' + (d.star ? " starred" : "") + '" data-deal="' + esc(d.id) + '" data-status="' + esc(d.status) + '" data-spread="' + (M.spread == null ? "" : M.spread) + '"' + (d.star ? ' data-star="1"' : "") + ">";
    s += '<summary><span><button type="button" class="mk-star" data-deal-star aria-pressed="' + !!d.star + '" aria-label="' + (d.star ? "Unstar" : "Star") + " " + esc(String(d.address || "deal").split(",")[0]) + '">' + (d.star ? "★" : "☆") + "</button><b>" + esc(d.address || "No address yet") + '</b><br><span class="m">' +
      [d.from, d.asking != null ? "Asking " + money(d.asking) : "", d.arv != null ? "ARV " + money(d.arv) : "", d.yearBuilt ? "Built " + d.yearBuilt : "", added ? "Added " + fmtDate(added) : ""].filter(Boolean).map(esc).join(" · ") + "</span></span>" +
      '<span class="pills"><span class="pill ' + (DEAL_PILL[d.status] || "plain") + '">' + esc(d.status) + "</span>" +
      (M.ready && !dealDone(d.status) ? '<span class="pill ' + M.cls + '">' + (M.word ? M.word + " · " : "") + (M.max > 0 ? "max " + short(M.max) : "no price works") + (M.est ? " est." : "") + "</span>" : "") +
      (arvHigh && !dealDone(d.status) ? '<span class="pill neg">ARV ' + pct(C.diff) + " over comps</span>" : "") +
      (P && P.level === "Low" && !dealDone(d.status) ? '<span class="pill neg">Appraisal risk</span>' : "") + "</span></summary>";

    var av = arvView[d.id] || "deal";
    var dtab = dealTab[d.id] || (M.ready ? "math" : "house");
    var tabs = [["math", "Numbers"], ["house", "House & comps"], ["rehab", "Rehab"], ["gc", link ? "Send to " + (DEALS.gcName || "GC") : "GC bid"], ["notes", "Notes"]];
    var panel = function (k) { return '<div class="deal-panel" data-dpanel="' + k + '"' + (k === dtab ? "" : " hidden") + ">"; };
    s += '<div class="deal-body">';
    s += '<div class="topline" data-topline>' + toplineHtml(d, av) + "</div>";
    s += '<div class="deal-tabs" role="tablist">' + tabs.map(function (x) {
      return '<button type="button" role="tab" data-deal-tab="' + x[0] + '" aria-selected="' + (x[0] === dtab) + '">' + esc(x[1]) + "</button>"; }).join("") + "</div>";

    // ---- Numbers ----
    s += panel("math");
    s += '<div class="h3"><span>Offer math</span><span class="seg" role="group" aria-label="How to figure the max offer">' +
      '<button type="button" data-method="profit" aria-pressed="' + (d.method !== "70") + '">Target profit</button>' +
      '<button type="button" data-method="70" aria-pressed="' + (d.method === "70") + '">70% rule</button></span></div>';
    s += '<div class="fields">' + fld("holdPct", "Hold & close %", d.holdPct == null ? 10 : d.holdPct, "p") + fld("targetProfit", "Target profit", d.targetProfit == null ? 30000 : d.targetProfit, "n").replace("<label ", d.method === "70" ? "<label hidden " : "<label ") + fld("offer", "Our offer", d.offer, "n") + "</div>";
    s += '<div class="save-bar" style="margin:0 0 4px"><span class="seg" role="group" aria-label="ARV the math runs on">' + ARV_VIEWS.map(function (o) {
      return '<button type="button" data-arv-view="' + o[0] + '" aria-pressed="' + (o[0] === av) + '">' + o[1] + "</button>"; }).join("") +
      '</span><span class="m">Run the math on the deal\'s ARV or on what an appraiser would likely say. To use your own number, change the ARV on House &amp; comps and pick Deal ARV.</span></div>';
    s += "<div data-math>" + mathHtml(d, av) + "</div>";
    s += "</div>";

    // ---- House & comps ----
    s += panel("house");
    s += '<div class="h3"><span>The house</span><span class="acts" style="margin:0">' +
      (comps ? '<a class="act" href="' + esc(comps.href) + '" target="_blank" rel="noopener">' + comps.label + "</a>" : "") +
      (d.photoLink ? '<a class="act" href="' + esc(d.photoLink) + '" target="_blank" rel="noopener">Listing &amp; photos</a>' : "") + "</span></div>";
    var dc = dealContacts(d.address);
    s += '<p class="deal-people">' + (dc.length ? "<span class=\"m\">People:</span> " + dc.map(function (c) { return '<button type="button" class="chip" data-person="' + esc(c.key) + '">' + esc(c.name) + " · " + esc(c.type) + "</button>"; }).join(" ") + " " : "") +
      '<button type="button" class="linkbtn" data-person-new="' + (d.from ? "Wholesaler" : "Agent") + '" data-property="' + esc(String(d.address || "").split(",")[0]) + '"' + (d.from && !dc.length ? ' data-name="' + esc(d.from) + '"' : "") + ">" + (dc.length ? "Add someone" : "Add the people on this deal") + "</button></p>";
    if (comps) s += '<p class="m" style="margin:6px 0 0">' + (comps.exact ? "Sold comps opens Zillow: sold in " + esc(comps.zip) + " in the last 6 months, same bedrooms, similar size. Check the heading says " + esc(comps.zip) + ", then put your own ARV below."
      : "Add the city, state and zip to the address (like <i>1422 Oakland St, Fort Wayne, IN 46808</i>) to get a filtered sold-comps search.") + "</p>";
    s += '<div class="fields"><label>Status<select data-deal-status aria-label="Status">' + (DEALS.statuses || []).map(function (st) { return "<option" + (st === d.status ? " selected" : "") + ">" + esc(st) + "</option>"; }).join("") + "</select></label>" +
      LEAD_FIELDS.map(function (f) { return fld(f[0], f[1], d[f[0]], f[2]); }).join("") + "</div>";
    s += "<div data-comps>" + compHtml(d) + "</div>";
    if (d.lead) s += '<details style="margin-top:10px"><summary class="linkbtn">Wholesaler\'s original text</summary><p class="lead-raw">' + esc(d.lead) + "</p></details>";
    s += "</div>";

    // ---- Rehab ----
    s += panel("rehab");

    s += '<div class="h3"><span>Rehab</span><span class="m">' + (d.bidUpdated ? "GC bid in " + esc(d.bidUpdated) : "No GC bid yet") + "</span></div>";
    var rates = DEALS.rates || {}, lvls = Object.keys(rates);
    if (lvls.length) s += '<div class="save-bar" style="margin:0 0 4px"><span class="seg" role="group" aria-label="Quick rehab estimate">' + lvls.map(function (L) {
      return '<button type="button" data-level="' + esc(L) + '" aria-pressed="' + (L === M.level) + '">' + esc(L) + " $" + rates[L] + "</button>"; }).join("") +
      '</span><span class="m">Quick estimate per sq ft, used until the lines below have numbers.</span></div>';
    s += '<div class="fields rehab">' + (DEALS.rehab || []).map(function (r) { return fld(r[0], r[1], d[r[0]], "n"); }).join("") + "</div>";
    if (d.gcNotes) s += '<p class="lead-raw"><b>GC notes:</b> ' + esc(d.gcNotes) + "</p>";
    if ((d.bidItems || []).length) s += '<p class="lead-raw"><b>How he priced it:</b>\n' + d.bidItems.map(function (x) {
      return esc(x.item) + (x.qty != null && x.price != null ? ": " + x.qty.toLocaleString("en-US") + " × $" + x.price.toLocaleString("en-US") + " = $" + Math.round(x.qty * x.price).toLocaleString("en-US") : ""); }).join("\n") + "</p>";

    // Extra lines beyond the standard ones. The GC sees and can change these on the bid link.
    s += '<div class="prefill-lines">' + (d.extraLines || []).map(extraRow).join("") + "</div>";
    s += '<div class="save-bar" style="margin-top:6px"><select data-x-add aria-label="Add a rehab line"><option value="">+ Add a line…</option>' +
      (DEALS.rehabExtra || []).map(function (c) { return "<option>" + c + "</option>"; }).join("") + '<option value="__other__">Other…</option></select>' +
      '<span class="m">On the phone with your GC? Type what he says, save, and the link shows it to him.</span></div>';
    s += "</div>";

    // ---- GC bid link ----
    s += panel("gc");

    if (link) {
      var dlink = link + "&desk=1";
      if (d.deskAt) s += '<div class="h3"><span>His quick answers</span><span class="m">' + esc(d.deskAt) + '</span></div><p class="lead-raw" style="margin:0">' + esc(d.deskReview) + "</p>";
      s += sendBox("Desk review: worth a walk?", deskText(d, dlink), dlink) +
        '<details style="margin-top:10px"><summary class="linkbtn">Photos and question on the desk review</summary>' +
        '<label class="m" style="display:block;margin-top:8px">Photos, one per line: image link | caption. Add | 51,31 to zoom in on a spot (percent across, percent down).<textarea data-f="deskPhotos" rows="4" maxlength="2000">' + esc(d.deskPhotos) + "</textarea></label>" +
        '<label class="m" style="display:block;margin-top:8px">One thing to ask about: question | answer | answer | answer<textarea data-f="deskAsk" rows="2" maxlength="300" placeholder="Does the ceiling stain look old or active? | Looks old | Looks active | Can\'t tell">' + esc(d.deskAsk) + "</textarea></label></details>" +
        sendBox("Full bid: after he walks it", gcText(d, link), link) +
        '<p class="m" style="margin:6px 0 0">Both pages run on <b>Our offer</b> from the Numbers tab, or the asking price if that\'s blank. He sees the deal but not your notes. Unsaved changes get saved when you preview or text.</p>';
    } else {
      s += '<p class="m" style="margin:6px 0 0">To get a bid link for your GC, finish the Deals setup in the README (the second deployment and <b>BID_URL</b>). Until then, type the rehab numbers in here.</p>';
    }

    s += "</div>";

    // ---- Notes ----
    s += panel("notes");
    s += '<textarea data-f="notes" rows="4" maxlength="2000" aria-label="Notes" placeholder="Your notes on this deal (David doesn\'t see these)">' + esc(d.notes) + "</textarea>";
    s += "</div>";

    s += '<div class="save-bar"><button type="button" class="act primary" data-deal-save disabled>Save</button><span class="m" data-deal-msg></span></div>';
    s += "</div></details>";
    return s;
  }

  function pipelineCard() {
    var list = DEALS.list || [];
    var count = function (fn) { return list.filter(function (x) { return fn(x.status); }).length; };
    var h = '<section class="card"><h2>Deal pipeline</h2><p class="sub">Flip leads with a first read on each: <b>Works</b>, <b>Close</b> or <b>Too high</b>, and the most it\'s worth paying. Open one to check comps, send it to your GC, or move it along. Saved in the <b>Owner Deals</b> tab.</p>';
    if (DEALS.error) h += '<p class="err" style="margin-bottom:12px">Couldn\'t open the deals sheet: ' + esc(DEALS.error) + "</p>";
    if (!list.length) return h + '<p class="empty">No deals yet. Add the first one above.</p></section>';
    var btn = function (k, label, n) { return '<button type="button" data-deal-filter="' + k + '" aria-pressed="' + (dealFilter === k) + '">' + label + " " + n + "</button>"; };
    h += '<div class="deal-tools" role="group" aria-label="Filter deals">' +
      btn("active", "Active", count(function (s) { return !dealDone(s); })) +
      btn("look", "Needs a look", count(function (s) { return s === "New" || s === "Bid in"; })) +
      btn("done", "Passed &amp; closed", count(dealDone)) +
      btn("all", "All", list.length) +
      '<button type="button" data-deal-sort aria-pressed="false" style="margin-left:auto"></button></div>';
    return h + '<div class="deals">' + list.map(dealCard).join("") + '</div><p class="empty" id="dealEmpty" hidden>Nothing in this group.</p></section>';
  }

  function applyDealFilter() {
    var shown = 0;
    [].forEach.call(document.querySelectorAll("details.deal"), function (x) {
      var st = x.getAttribute("data-status");
      var show = dealFilter === "all" || (dealFilter === "done" ? dealDone(st) : dealFilter === "look" ? st === "New" || st === "Bid in" : !dealDone(st));
      x.hidden = !show; if (show) shown++;
    });
    [].forEach.call(document.querySelectorAll("[data-deal-filter]"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-deal-filter") === dealFilter)); });
    var empty = $("dealEmpty"); if (empty) empty.hidden = shown > 0;
    // Order: best deal first (asking furthest under your max offer; deals without enough numbers go last), or newest first.
    var box = document.querySelector(".deals"), sb = document.querySelector("[data-deal-sort]");
    if (sb) sb.textContent = dealSort === "best" ? "Sorted: best deal first" : "Sorted: newest first";
    if (box) {
      var order = {}; (DEALS.list || []).forEach(function (x, i) { order[x.id] = i; });
      [].slice.call(box.children).sort(function (a, b) {
        if (!a.hasAttribute("data-star") !== !b.hasAttribute("data-star")) return a.hasAttribute("data-star") ? -1 : 1; // starred deals stay on top
        if (dealSort === "best") {
          var sa = a.getAttribute("data-spread"), sb2 = b.getAttribute("data-spread");
          if ((sa === "") !== (sb2 === "")) return sa === "" ? 1 : -1;
          if (sa !== "" && +sa !== +sb2) return +sb2 - +sa;
        }
        return order[a.getAttribute("data-deal")] - order[b.getAttribute("data-deal")];
      }).forEach(function (el) { box.appendChild(el); });
    }
  }

  // What's in a deal card's form right now. Numbers that are blank come back as null.
  function collectDeal(card) {
    var v = {}, bad = "";
    [].forEach.call(card.querySelectorAll("[data-f]"), function (el) {
      var k = el.getAttribute("data-f"), kind = el.getAttribute("data-n");
      if (!kind) { v[k] = el.value.trim(); return; }
      var n = numIn(el.value, kind === "p");
      if (n === "" && el.value.trim()) bad = bad || el.parentNode.firstChild.textContent;
      v[k] = n === "" ? null : n;
    });
    var on = card.querySelector("[data-method][aria-pressed=true]"), lv = card.querySelector("[data-level][aria-pressed=true]");
    v.method = on ? on.getAttribute("data-method") : "profit";
    if (lv) v.rehabLevel = lv.getAttribute("data-level");
    v.status = card.querySelector("[data-deal-status]").value;
    v.extraLines = [];
    [].forEach.call(card.querySelectorAll("[data-xrow]"), function (row) {
      var label = row.querySelector(".x-label").value.trim(), raw = row.querySelector(".x-val").value, n = numIn(raw);
      if (n === "" && raw.trim()) bad = bad || (label || "an added line");
      if (label) v.extraLines.push({ label: label, value: n === "" ? null : n });
    });
    return { vals: v, bad: bad };
  }
  function dealDirty(card) {
    var btn = card.querySelector("[data-deal-save]"); if (btn) btn.disabled = false;
    card.querySelector("[data-deal-msg]").textContent = "";
    refreshMath(card);
    var cb = card.querySelector("[data-comps]"); if (cb) cb.innerHTML = compHtml(collectDealFull(card));
  }
  // The appraiser check, saved with the deal so the GC's page shows the same three ARV scenarios.
  // Skipped until Code.gs has the columns (then every deal comes back with an apprEst key).
  function apprSnap(d, orig) {
    if (!("apprEst" in orig)) return {};
    var P = appraiserCheck(d);
    return P ? { apprEst: P.est, apprSafe: P.safe, apprOdds: P.odds == null ? null : Math.round(P.odds * 100) } : { apprEst: null, apprSafe: null, apprOdds: null };
  }
  function apprStale(card) {
    var id = card.getAttribute("data-deal"), orig = (DEALS.list || []).filter(function (x) { return x.id === id; })[0] || {};
    var s = apprSnap(collectDealFull(card), orig);
    return Object.keys(s).some(function (k) { return (s[k] == null ? "" : String(s[k])) !== (orig[k] == null ? "" : String(orig[k])); });
  }
  // Saves only what changed, so a bid the GC sent in the meantime isn't overwritten by an old copy of this page.
  function saveDeal(card, extra, after) {
    var id = card.getAttribute("data-deal");
    var orig = (DEALS.list || []).filter(function (x) { return x.id === id; })[0] || {};
    var c = collectDeal(card), msg = card.querySelector("[data-deal-msg]"), btn = card.querySelector("[data-deal-save]");
    if (c.bad) { msg.textContent = "Check the number in " + c.bad + "."; return; }
    Object.assign(c.vals, apprSnap(Object.assign({}, orig, c.vals), orig));
    var k, changes = {}, any = false;
    for (k in extra || {}) c.vals[k] = extra[k];
    var same = function (a, b) { return (a == null ? "" : String(a)) === (b == null ? "" : String(b)); };
    for (k in c.vals) {
      var was = orig[k];
      if (k === "method" && !was) was = "profit";
      if (k === "rehabLevel" && !was) was = "Medium";
      if (k === "extraLines") {
        var ser = function (a) { return JSON.stringify((a || []).map(function (x) { return [x.label, x.value == null ? null : +x.value]; })); };
        if (ser(was) !== ser(c.vals[k])) { changes[k] = c.vals[k]; any = true; }
        continue;
      }
      if (!same(was, c.vals[k])) { changes[k] = c.vals[k] == null ? "" : c.vals[k]; any = true; }
    }
    if (!any) { msg.textContent = "Nothing to save."; btn.disabled = true; if (after) after(); return; }
    btn.disabled = true; btn.textContent = "Saving…"; msg.textContent = "";
    FundAPI.run.withSuccessHandler(function () { if (after) after(); pulseAfter('details.deal[data-deal="' + CSS.escape(String(id)) + '"]'); load(); }).withFailureHandler(function (err) {
      btn.disabled = false; btn.textContent = "Save"; msg.textContent = "Couldn't save: " + errText(err);
    }).updateDeal(id, changes);
  }

  document.addEventListener("input", function (e) {
    var el = e.target;

    if (el.classList && el.classList.contains("try-offer")) {
      var tc = el.closest("details.deal"), tid = tc.getAttribute("data-deal");
      offerTry[tid] = el.value;
      var F = mathFor(collectDealFull(tc), arvView[tid] || "deal"), T = F && tryCells(F.M, el.value);
      [].forEach.call(tc.querySelectorAll("[data-tc]"), function (td) {
        var k = td.getAttribute("data-tc");
        td.textContent = T ? T[k] : "—";
        if (k === "profit") td.className = T ? T.cls : "";
      });
      return;
    }

    if (el.classList && (el.classList.contains("x-label") || el.classList.contains("x-val"))) {
      var xc = el.closest("details.deal"); if (xc) dealDirty(xc);
      return;
    }

    if (!el.hasAttribute("data-f")) return;
    if (el.closest("#leadCard")) {
      leadDraft = leadDraft || { open: true };
      leadDraft[el.getAttribute("data-f")] = el.value;
      leadDraft.dupOk = false;
      return;
    }
    var card = el.closest("details.deal"); if (card) dealDirty(card);
  });
  document.addEventListener("change", function (e) {
    var xa = e.target.closest && e.target.closest("[data-x-add]");
    if (xa) {
      var label = xa.value, xcard = xa.closest("details.deal");
      xa.value = "";
      if (label === "__other__") label = (window.prompt("Name for the new line:") || "").trim();
      if (!label) return;
      var box = xcard.querySelector(".prefill-lines");
      box.insertAdjacentHTML("beforeend", extraRow({ label: label, value: null }));
      box.lastElementChild.querySelector(".x-val").focus();
      dealDirty(xcard);
      return;
    }
    var sel = e.target.closest && e.target.closest("[data-deal-status]");
    if (sel) saveDeal(sel.closest("details.deal"));
  });
  // <details> toggle events don't bubble, so listen on the way down.
  document.addEventListener("toggle", function (e) {
    if (e.target.id !== "leadCard") return;
    leadDraft = leadDraft || {};
    leadDraft.open = e.target.open;
    e.target.querySelector("summary .act").textContent = e.target.open ? "Close" : "+ Add a lead";
  }, true);
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    var lb = t.closest("[data-lead]");
    if (lb) {
      var what = lb.getAttribute("data-lead");
      if (what === "read") readLead(); else if (what === "save") saveLead(); else { leadDraft = { open: true }; drawLead(); }
      return;
    }
    var fb = t.closest("[data-deal-filter]");
    if (fb) { dealFilter = fb.getAttribute("data-deal-filter"); applyDealFilter(); return; }
    if (t.closest("[data-deal-sort]")) { dealSort = dealSort === "best" ? "new" : "best"; applyDealFilter(); return; }
    var card = t.closest("details.deal"); if (!card) return;
    if (t.closest("[data-deal-star]")) {
      e.preventDefault(); // don't open or close the card
      var sd = (DEALS.list || []).filter(function (x) { return x.id === card.getAttribute("data-deal"); })[0]; if (!sd) return;
      var setStar = function (on) {
        sd.star = on; card.classList.toggle("starred", on); card.toggleAttribute("data-star", on);
        var b = card.querySelector("[data-deal-star]"); b.setAttribute("aria-pressed", String(on)); b.textContent = on ? "★" : "☆";
        applyDealFilter();
      };
      setStar(!sd.star);
      FundAPI.run.withSuccessHandler(function () {}).withFailureHandler(function (err) { setStar(!sd.star); toast(errText(err)); }).updateDeal(sd.id, { star: sd.star });
      return;
    }
    var mb = t.closest(".seg [data-method]");
    if (mb) {
      [].forEach.call(mb.parentNode.children, function (b) { b.setAttribute("aria-pressed", String(b === mb)); });
      card.querySelector('[data-for="targetProfit"]').hidden = mb.getAttribute("data-method") === "70";
      dealDirty(card);
      return;
    }
    var avb = t.closest(".seg [data-arv-view]");
    if (avb) {
      [].forEach.call(avb.parentNode.children, function (b) { b.setAttribute("aria-pressed", String(b === avb)); });
      arvView[card.getAttribute("data-deal")] = avb.getAttribute("data-arv-view");
      refreshMath(card);
      return;
    }
    var tb = t.closest("[data-deal-tab]");
    if (tb) {
      var k = tb.getAttribute("data-deal-tab");
      dealTab[card.getAttribute("data-deal")] = k;
      [].forEach.call(card.querySelectorAll("[data-deal-tab]"), function (b) { b.setAttribute("aria-selected", String(b === tb)); });
      [].forEach.call(card.querySelectorAll("[data-dpanel]"), function (p) { p.hidden = p.getAttribute("data-dpanel") !== k; });
      return;
    }
    var lb2 = t.closest(".seg [data-level]");
    if (lb2) {
      [].forEach.call(lb2.parentNode.children, function (b) { b.setAttribute("aria-pressed", String(b === lb2)); });
      dealDirty(card);
      return;
    }
    if (t.closest("[data-deal-save]")) { saveDeal(card); return; }
    if (t.closest("[data-x-rm]")) { t.closest("[data-xrow]").remove(); dealDirty(card); return; }

    var cp = t.closest("[data-gc-copy]");
    if (cp) {
      var inp = cp.parentNode.querySelector("input"), ok = false;
      inp.focus(); inp.select(); inp.setSelectionRange(0, inp.value.length);
      try { ok = document.execCommand("copy"); } catch (x) {}
      if (!ok && navigator.clipboard) navigator.clipboard.writeText(inp.value).catch(function () {});
      cp.textContent = "Copied"; setTimeout(function () { cp.textContent = "Copy"; }, 1500);
      return;
    }
    // Texting the GC: let Messages open, and move a new lead to "Sent to GC".
    var pv = t.closest("[data-gc-preview]");
    if (pv) {
      if (card.querySelector("[data-deal-save]").disabled && !apprStale(card)) return; // nothing unsaved: the link opens as usual
      e.preventDefault();
      var w = window.open("about:blank", "_blank"), url = pv.href;
      saveDeal(card, null, function () { if (w) w.location.href = url; else window.open(url, "_blank"); });
      return;
    }
    // Unsaved rehab lines get saved too, so the GC sees them when he opens the link.
    if (t.closest("[data-gc-text]")) {
      if (card.querySelector("[data-deal-status]").value === "New") saveDeal(card, { status: "Sent to GC" });
      else if (!card.querySelector("[data-deal-save]").disabled || apprStale(card)) saveDeal(card);
    }
  });

  function todoCard(d) {
    var alloc = d.allocate || [], todos = d.todos || [];
    var openTodos = todos.filter(function (t) { return !t.done; }), doneTodos = todos.filter(function (t) { return t.done; });
    var h = '<section class="card o-todo"><h2>To-dos &amp; splits</h2><p class="sub">Open to-dos also show on Today. Saved in the P&amp;L\'s "Owner To-dos" tab.</p>';
    if (alloc.length) {
      h += '<div class="h3">To allocate (' + money(alloc.reduce(function (t, a) { return t + a.amount; }, 0)) + ")</div>" +
        alloc.map(allocCard).join("") +
        '<p class="sub" style="margin:4px 0 0">Pick a house and tap Move: it comes out of General Business and goes into that house\'s column for the same month in the P&amp;L, with a note on both cells. "Keep in General Business" marks it split without moving it. Once nothing\'s left, it drops off this list.</p>';
    }
    h += '<div class="h3">Tasks</div>';
    h += openTodos.length ? openTodos.map(todoRow).join("") : '<p class="empty">Nothing open.</p>';
    h += '<form class="todo-add" id="todoForm"><input type="text" id="todoText" placeholder="Add a to-do…" maxlength="300" aria-label="New to-do">' +
      '<select id="todoWho" aria-label="For"><option value="">Anyone</option>' + teamInfo(d).names.map(function (n) { return "<option>" + esc(n) + "</option>"; }).join("") + "</select>" +
      '<input type="date" id="todoDue" aria-label="Due date"><button type="submit">Add</button></form>';
    if (doneTodos.length) h += '<details style="margin-top:10px"><summary class="linkbtn">Done (' + doneTodos.length + ")</summary>" + doneTodos.map(todoRow).join("") + "</details>";
    return h + "</section>";
  }
  // One TO ALLOCATE cell: its line items, each with a house picker, plus a box for any other amount.
  function allocCard(a) {
    var key = a.cell;
    var houses = function (sel) {
      return '<select data-alloc-col aria-label="House"><option value="">House…</option>' + (a.columns || []).map(function (c) { return "<option" + (c === sel ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") +
        '<option value="__keep">Keep in General Business</option><option value="__off">Billed back / not a P&amp;L cost</option></select>';
    };
    var open = allocOpen === key;
    var h = '<details class="alloc" data-cell="' + esc(key) + '"' + (open ? " open" : "") + '><summary><span><b>' + esc(a.section.replace(/^Operating /, "").replace("Utilties", "Utilities")) + " · " + esc(a.month) + '</b><br><span class="m" style="color:var(--muted);font-size:12.5px">' + esc(a.column) + " · " + esc(a.cell) + "</span></span><span>" + money(a.amount, true) + " left</span></summary>";
    var items = a.items || [];
    if (items.length) {
      h += '<div class="alloc-items">' + items.map(function (it) {
        if (it.done) return '<div class="ai done"><span>' + esc(it.label) + '</span><span class="m">' + money(it.amount, true) + " → " + esc(it.done) + "</span></div>";
        return '<div class="ai" data-item="' + it.i + '"><span>' + esc(it.label) + ' <b>' + money(it.amount, true) + "</b></span>" + houses("") + '<button type="button" class="act primary" data-alloc-move>Move</button></div>';
      }).join("") + "</div>";
    } else if (a.detail) h += "<p>" + esc(a.detail) + "</p>";
    h += '<div class="ai other" data-item="-1"><span class="money"><span>$</span><input type="text" inputmode="decimal" data-alloc-amt placeholder="Other amount" aria-label="Amount"></span>' + houses("") + '<button type="button" class="act" data-alloc-move>Move</button></div>';
    if ((a.moved || []).length) h += '<p class="m" style="margin:8px 0 0">' + a.moved.map(esc).join("<br>") + "</p>";
    return h + "</details>";
  }
  var allocOpen = "";
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-alloc-move]");
    if (!b) return;
    var row = b.closest(".ai"), card = b.closest("details.alloc");
    var col = row.querySelector("[data-alloc-col]").value, item = +row.getAttribute("data-item");
    var amt = item < 0 ? numIn(row.querySelector("[data-alloc-amt]").value, true) : null;
    if (!col) { window.alert("Pick a house first."); return; }
    if (item < 0 && !(amt > 0)) { window.alert("Type the amount to move."); return; }
    b.disabled = true; b.textContent = "Moving…";
    allocOpen = card.getAttribute("data-cell");
    FundAPI.run.withSuccessHandler(function () { load(); }).withFailureHandler(function (err) { b.disabled = false; b.textContent = "Move"; window.alert(errText(err)); })
      .allocateCell(card.getAttribute("data-cell"), item, amt, col);
  });

  function projectsCard(d) {
    var ps = d.projects || [];
    if (!ps.length) return "";
    return '<section class="card o-todo"><h2>Work in progress</h2><p class="sub">From the P&amp;L\'s "Owner Projects" tab. Tap <b>Closed</b> once it closes and it drops off (checks Done in the tab).</p>' +
      ps.map(function (p) {
        var costs = p.agent + p.concessions + p.other;
        var beforePayoff = p.price - costs;
        var gain = p.invested ? p.price - costs - p.invested : null;
        var close = parseDate(p.close);
        var days = close ? Math.round((close - new Date(new Date().toDateString())) / 864e5) : null;
        var r = function (l, v, cls) { return '<tr class="' + (cls || "") + '"><td>' + l + "</td><td>" + v + "</td></tr>"; };
        return '<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline"><b style="font:700 17px var(--serif)">' + esc(p.name) + "</b>" +
          '<span style="display:flex;gap:8px;align-items:center">' + (close ? '<span class="pill ' + (days != null && days < 0 ? "neg" : "mid") + '">' + (days < 0 ? "Was " : "Closing ") + fmtDate(close) + "</span>" : "") +
          '<button type="button" class="act" data-proj-done="' + esc(p.name) + '">Closed</button></span></div>' +
          '<p class="sub" style="margin:4px 0 8px">' + esc(p.status) + "</p>" +
          '<table class="proj" style="font-size:14px"><tbody>' +
          r("Sale price", money(p.price)) +
          r("Buyer agent + concessions" + (p.other ? " + other costs" : ""), "−" + money(costs)) +
          r("To the Fund before loan payoff", money(beforePayoff), "sum") +
          (p.payoff ? r("Loan payoff", "−" + money(p.payoff)) + r("Cash to the Fund", money(beforePayoff - p.payoff), "pl") : r("Loan payoff", '<span style="color:var(--muted)">add from payoff letter</span>')) +
          (gain != null ? r("Gain vs. " + money(p.invested) + " invested", money(gain), gain < 0 ? "" : "") : "") +
          "</tbody></table>" +
          (p.other ? "" : '<p class="sub" style="margin:8px 0 0">Title fees and other closing costs aren\'t in yet, so the final numbers will be a little lower.</p>') +
          "</div>";
      }).join("") + "</section>";
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-proj-done]"); if (!b) return;
    b.disabled = true; b.textContent = "Saving…";
    FundAPI.run.withSuccessHandler(function () { load(); }).withFailureHandler(function (err) { b.disabled = false; b.textContent = "Closed"; window.alert(errText(err)); })
      .setProjectDone(b.getAttribute("data-proj-done"));
  });

  function todoRow(t) {
    var due = parseDate(t.due);
    var late = due && !t.done && due < new Date(new Date().toDateString());
    return '<label class="todo' + (t.done ? " done" : "") + '"><input type="checkbox" data-row="' + t.row + '"' + (t.done ? " checked" : "") + '><span><span class="t">' + esc(t.task) + '</span><br><span class="m">' +
      [t.who ? "<b>For " + esc(t.who) + "</b>" : "", t.by ? "Added by " + esc(t.by) : "", due ? '<span style="' + (late ? "color:var(--neg);font-weight:600" : "") + '">Due ' + fmtDate(due) + "</span>" : "", t.notes ? esc(t.notes) : ""].filter(Boolean).join(" · ") + "</span></span></label>";
  }
  document.addEventListener("click", function (e) {
    var rb = e.target.closest && e.target.closest("[data-inbox-repair]");
    if (rb) {
      rb.disabled = true; rb.textContent = "Saving…";
      FundAPI.run.withSuccessHandler(function () { toast("Repair opened on that rental."); load(); }).withFailureHandler(function (err) { rb.disabled = false; rb.textContent = "Make it a repair"; toast(errText(err)); }).repairFromInbox(+rb.getAttribute("data-inbox-repair"));
      return;
    }
    var b = e.target.closest && e.target.closest("[data-inbox-done]");
    if (!b) return;
    b.disabled = true; b.textContent = "Saving…";
    FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { b.disabled = false; b.textContent = "Handled"; window.alert((err && err.message) || err); }).setInboxStatus(+b.getAttribute("data-inbox-done"), "Handled");
  });
  document.addEventListener("change", function (e) {
    var hbtn = e.target.closest && e.target.closest("[data-helper],[data-approve]");
    if (hbtn) {
      hbtn.disabled = true;
      var hdone = function () { load(); }, hbad = function (err) { hbtn.disabled = false; window.alert((err && err.message) || err); };
      if (hbtn.hasAttribute("data-approve")) FundAPI.run.withSuccessHandler(hdone).withFailureHandler(hbad).updateRepair(+hbtn.getAttribute("data-approve"), { approve: true });
      else FundAPI.run.withSuccessHandler(hdone).withFailureHandler(hbad).repairHelper(+hbtn.getAttribute("data-helper"), hbtn.getAttribute("data-choice"));
      return;
    }
    var vis = e.target.closest && e.target.closest("input[data-visit-row]");
    if (vis) {
      // A time on an open repair means it's scheduled.
      var vf = { visit: vis.value };
      if (vis.value && vis.getAttribute("data-status") === "Open") vf.status = "Scheduled";
      vis.disabled = true;
      FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { vis.disabled = false; window.alert((err && err.message) || err); }).updateRepair(+vis.getAttribute("data-visit-row"), vf);
      return;
    }
    var sel = e.target.closest && e.target.closest("select[data-note-row]");
    if (sel) {
      sel.disabled = true;
      FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { sel.disabled = false; window.alert((err && err.message) || err); }).setRentalNoteStatus(+sel.getAttribute("data-note-row"), sel.value);
      return;
    }
    var cb = e.target.closest && e.target.closest(".todo input[type=checkbox]");
    if (!cb) return;
    cb.disabled = true;
    pulseAfter('.todo:has(input[data-row="' + (+cb.getAttribute("data-row")) + '"])');
    FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { cb.disabled = false; cb.checked = !cb.checked; alertBox(err); }).setTodoDone(+cb.getAttribute("data-row"), cb.checked);
  });
  document.addEventListener("submit", function (e) {
    if (e.target.classList.contains("note-add")) {
      e.preventDefault();
      var inp = e.target.querySelector("input"), txt = inp.value.trim(); if (!txt) return;
      var nbtn = e.target.querySelector("button"); nbtn.disabled = true; nbtn.textContent = "Adding…";
      FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { nbtn.disabled = false; nbtn.textContent = "Add"; window.alert((err && err.message) || err); })
        .addRentalNote(e.target.getAttribute("data-unit"), e.target.getAttribute("data-name"), txt, "Open");
      return;
    }
    if (e.target.id === "cashForm") {
      e.preventDefault();
      var v = $("cashAmt").value.replace(/[$,\s]/g, ""); if (!v) return;
      var b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Saving…";
      FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { b.disabled = false; b.textContent = "Update"; window.alert((err && err.message) || err); }).addBalance(v, "");
      return;
    }
    if (e.target.id !== "todoForm") return;
    e.preventDefault();
    var t = $("todoText").value.trim(); if (!t) return;
    var btn = e.target.querySelector("button"); btn.disabled = true; btn.textContent = "Adding…";
    FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { btn.disabled = false; btn.textContent = "Add"; alertBox(err); }).addTodo(t, $("todoDue").value, $("todoWho") ? $("todoWho").value : "");
  });
  function alertBox(err) {
    var f = $("todoForm"); if (!f) return;
    var p = document.createElement("p"); p.className = "err"; p.style.marginTop = "8px"; p.textContent = (err && err.message) || String(err);
    f.after(p); setTimeout(function () { p.remove(); }, 6000);
  }

  var REFRESH_IC = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>';
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-refresh]")) { var b = e.target.closest("[data-refresh]"); b.classList.add("spin"); pulseAfter("[data-refresh]"); load(true); } });
  function kpi(label, value, hint) { return '<div class="kpi"><div class="l">' + label + '</div><div class="v">' + value + '</div><div class="h">' + hint + "</div></div>"; }

  function chart(inc, out, prof, last) {
    var W = 720, H = 260, padL = 44, padB = 44, padT = 12, n = last + 1;
    var max = Math.max.apply(null, inc.slice(0, n).concat(out.slice(0, n)).concat([1]));
    var step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
    var y = function (v) { return padT + (H - padT - padB) * (1 - v / top); };
    var gw = (W - padL - 8) / n, bw = Math.min(22, gw * 0.32);
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Monthly income versus outgoing">';
    for (var t = 0; t <= 4; t++) {
      var v = top * t / 4, yy = y(v);
      s += '<line x1="' + padL + '" x2="' + W + '" y1="' + yy + '" y2="' + yy + '" stroke="#E3E5EC"/>';
      s += '<text x="' + (padL - 6) + '" y="' + (yy + 4) + '" text-anchor="end" font-size="11" fill="#8a8e9c">' + short(v) + "</text>";
    }
    for (var i = 0; i < n; i++) {
      var cx = padL + gw * i + gw / 2;
      s += '<rect x="' + (cx - bw - 1) + '" y="' + y(inc[i]) + '" width="' + bw + '" height="' + (y(0) - y(inc[i])) + '" rx="3" fill="#151A33"><title>' + MONTHS[i] + " income " + money(inc[i]) + "</title></rect>";
      s += '<rect x="' + (cx + 1) + '" y="' + y(out[i]) + '" width="' + bw + '" height="' + (y(0) - y(out[i])) + '" rx="3" fill="#B9BDCC"><title>' + MONTHS[i] + " going out " + money(out[i]) + "</title></rect>";
      s += '<text x="' + cx + '" y="' + (H - padB + 16) + '" text-anchor="middle" font-size="12" fill="#5d6273">' + MONTHS[i] + "</text>";
      s += '<text x="' + cx + '" y="' + (H - padB + 32) + '" text-anchor="middle" font-size="11.5" font-weight="700" fill="' + (prof[i] < 0 ? "#B3392C" : "#1D7A50") + '">' + short(prof[i]) + "</text>";
    }
    return s + "</svg>";
  }

  function fail(e) {
    if (e && e.auth) return; // the sign-in screen has taken over
    var api = (window.FUND_PORTAL || {}).API_URL || "";
    var net = e && e.network && api;
    $("app").innerHTML = '<div class="wrap"><div class="err" style="margin-top:32px"><b>Couldn\'t load the dashboard.</b><br>' + esc(e && e.message ? e.message : e) +
      (net ? '<br><br><a href="' + esc(api + "?ping=1") + '" target="_blank" rel="noopener" style="color:inherit;font-weight:600">Check the server</a> · <a href="" style="color:inherit;font-weight:600">Try again</a><br><small>If the check shows a Google sign-in or error page instead of “The Fund server is running,” that page is the problem.</small>' : "") +
      "</div></div>";
  }


  var cents = function (n) { return "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  // ---------- shared: who's on the team, and group texts that always include the other owners ----------
  function teamInfo(d) {
    var me = String(d.user || "").toLowerCase();
    var owners = (d.portfolio && d.portfolio.owners) || [];
    var meOwner = owners.filter(function (o) { return String(o.email).toLowerCase() === me; })[0];
    var others = owners.filter(function (o) { return o !== meOwner; });
    return {
      me: (d.team && d.team.me) || (meOwner ? firstName(meOwner.name) : firstName(me.split("@")[0])),
      names: (d.team && d.team.names) || owners.map(function (o) { return firstName(o.name); }),
      others: others,
      otherPhones: others.map(function (o) { return digits(o.phone); }).filter(Boolean),
      otherNames: joinNames(others.map(function (o) { return firstName(o.name); })),
    };
  }
  // A group text to a unit's tenants plus the other owners. "" when there's no tenant phone.
  function tenantText(d, ts, body) {
    var phones = (ts || []).map(function (t) { return digits(t.phone); }).filter(Boolean);
    return phones.length ? smsHref(phones.concat(teamInfo(d).otherPhones), body) : "";
  }
  function tenantGreeting(ts) {
    var f = (ts || []).map(function (t) { return firstName(t.name); }).filter(Boolean);
    return "Hi " + (f.length ? joinNames(f) : "there") + ", ";
  }
  function copyText(text, btn) {
    var done = function () { if (btn) { var was = btn.textContent; btn.textContent = "Copied"; setTimeout(function () { btn.textContent = was; }, 1600); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { window.prompt("Copy this:", text); });
    else window.prompt("Copy this:", text);
  }
  // Jump to a tab, optionally opening one rental or deal card there.
  document.addEventListener("click", function (e) {
    var g = e.target.closest && e.target.closest("[data-goto]");
    if (!g) return;
    showTab(g.getAttribute("data-goto"));
    var sel = g.getAttribute("data-open-unit") ? 'details.rent[data-unit="' + g.getAttribute("data-open-unit") + '"]'
      : g.getAttribute("data-open-deal") ? 'details.deal[data-deal="' + g.getAttribute("data-open-deal") + '"]' : g.getAttribute("data-focus");
    if (!sel) return;
    var el = document.querySelector(sel);
    if (!el) return;
    var view = el.closest(".sub-view");
    if (view && view.hidden) showSub(view.getAttribute("data-view"));
    var mv = el.closest(".msub-view");
    if (mv && mv.hidden) showMoneySub(mv.getAttribute("data-mview"), true);
    if (el.tagName === "DETAILS") { el.hidden = false; el.open = true; }
    setTimeout(function () { el.scrollIntoView({ block: "start", behavior: "smooth" }); if (el.focus && el.tagName === "INPUT") el.focus(); }, 30);
  });

  // ---------- Today: everything that needs someone, in one list ----------
  var todayWho = "all";
  try { todayWho = sessionStorage.getItem("todayWho") || "all"; } catch (e) {}
  var LEVELS = [["now", "Needs attention", "neg"], ["soon", "This week", "mid"], ["watch", "Keep an eye on", ""]];

  function todayItems(d, units, today) {
    var T = teamInfo(d), items = [];
    var tenantsBy = {}, unitBy = {};
    (d.tenants || []).forEach(function (t) { (tenantsBy[t.unitId] = tenantsBy[t.unitId] || []).push(t); });
    units.forEach(function (u) { unitBy[u.id] = u; });
    var daysTo = function (s) { var x = parseDate(String(s || "").slice(0, 10)); return x ? Math.round((x - today) / 864e5) : null; };
    var add = function (lvl, kind, title, sub, acts, extra) {
      items.push(Object.assign({ lvl: lvl, kind: kind, title: title, sub: (sub || []).filter(Boolean), acts: acts || "", order: 0 }, extra || {}));
    };
    var go = function (tabId, label, attr) { return '<button type="button" class="act" data-goto="' + tabId + '"' + (attr || "") + ">" + label + "</button>"; };

    // To-dos
    (d.todos || []).filter(function (t) { return !t.done; }).forEach(function (t) {
      var dd = daysTo(t.due);
      add(dd == null ? 2 : dd < 0 ? 0 : dd <= 7 ? 1 : 2, "To-do", t.task,
        [t.who ? "For " + t.who : "", dd == null ? "" : dd < 0 ? '<b class="late">' + Math.abs(dd) + " day" + (dd === -1 ? "" : "s") + " late</b>" : dd === 0 ? "<b>Due today</b>" : "Due " + fmtDate(parseDate(t.due)), t.by ? "added by " + esc(t.by) : ""],
        '<button type="button" class="act" data-todo-done="' + t.row + '">Done</button>', { who: t.who, order: dd == null ? 999 : dd, html: true });
    });

    // Repairs and other notes on a rental
    (d.rentalNotes || []).filter(function (n) { return n.status === "Open" || n.status === "Scheduled"; }).forEach(function (n) {
      var u = unitBy[n.unitId] || { address: n.unitId, id: n.unitId };
      var age = -(daysTo(n.added) || 0), ts = tenantsBy[n.unitId] || [];
      // An open repair needs someone after 2 days; a scheduled one is worth a look after 3 weeks.
      var lvl = n.status === "Open" ? (age >= 2 ? 0 : 1) : (age >= 21 ? 1 : 2);
      var hb = repairBits(d, n);
      if (hb.needsOk || (hb.needsPro && n.status === "Open")) lvl = 0;
      else if (hb.wait || (n.helper === "Taking it" && n.status === "Open" && age < 3)) lvl = 2; // Joe's on it
      var sms = tenantText(d, ts, tenantGreeting(ts) + "it's " + T.me + " with The Fund" + (T.otherNames ? " (" + T.otherNames + " is on here too)" : "") + ". Following up on: " + n.text + ". ");
      var sel = '<select class="' + (n.status === "Open" ? "s-open" : "s-prog") + '" data-note-row="' + n.row + '" aria-label="Status">' + ["Open", "Scheduled", "Done"].map(function (st) { return "<option" + (st === n.status ? " selected" : "") + ">" + st + "</option>"; }).join("") + "</select>";
      add(lvl, n.status === "Open" ? "Repair" : "Repair · scheduled", n.text,
        [esc(u.name || u.address), age > 0 ? (age >= 2 && n.status === "Open" ? '<b class="late">' : "<span>") + "open " + age + " day" + (age === 1 ? "" : "s") + (age >= 2 && n.status === "Open" ? "</b>" : "</span>") : "added today", n.by ? "by " + esc(n.by) : ""].concat(hb.sub),
        sel + hb.acts(u.address) + (sms ? '<a class="act" href="' + esc(sms) + '">' + IC.text + "Text tenant</a>" : "") + go("rentals", "Open", ' data-open-unit="' + esc(u.id) + '"'),
        { order: -age, html: true });
    });

    // Tenant texts, calls and voicemails from the Braun Real Estate line (filed by the Braun hub)
    (d.tenantInbox || []).filter(function (m) { return m.status !== "Handled"; }).forEach(function (m) {
      var u = unitBy[m.unitId] || { address: m.unit || m.unitId, id: m.unitId };
      var ageH = m.when ? Math.round((Date.now() - new Date(m.when).getTime()) / 36e5) : 0;
      var ago = ageH < 1 ? "just now" : ageH < 24 ? ageH + "h ago" : Math.round(ageH / 24) + "d ago";
      var hub = ten10(m.phone) && m.unitId ? '<button type="button" class="act primary" data-person="t:' + ten10(m.phone) + '">Reply</button>' : m.link ? '<a class="act" href="' + esc(m.link) + '" target="_blank" rel="noopener">Reply</a>' : "";
      add(m.urgent || ageH >= 24 ? 0 : 1, (m.urgent ? "URGENT · " : "") + (m.kind || "Tenant message"), (m.tenant || (m.unitId ? "Tenant" : prettyPhone(m.phone))) + " · " + (u.address || "Not a tenant"),
        [esc(m.text.length > 180 ? m.text.slice(0, 179) + "…" : m.text), ago],
        hub + (m.unitId ? '<button type="button" class="act" data-inbox-repair="' + m.row + '">Make it a repair</button>' : "") + '<button type="button" class="act" data-inbox-done="' + m.row + '">Handled</button>',
        { order: -ageH, html: true });
    });

    // New Zillow leads nobody has answered yet
    zillowLeads(d).filter(function (c) { return c.stage === "New"; }).forEach(function (c) {
      var last = c.lastMsg || {};
      var ageH = last.when ? Math.max(0, Math.round((Date.now() - new Date(last.when)) / 36e5)) : 0;
      add(ageH >= 24 ? 0 : 1, "New Zillow lead", c.name + (c.property ? " · " + c.property : ""),
        [esc(String(last.note || "").slice(0, 180)), ageH < 1 ? "just now" : ageH < 24 ? ageH + "h ago" : Math.round(ageH / 24) + "d ago"],
        '<button type="button" class="act primary" data-person="c:' + esc(c.id) + '">Open</button>' + (c.email ? '<a class="act" href="' + esc(rentedReply(c)) + '">Reply: it\'s rented</a>' : "") +
        '<button type="button" class="act" data-lead-done="' + esc(c.id) + '">Handled</button>', { order: -ageH, html: true });
    });

    // Follow-ups on deal contacts (applicants go through Zillow now)
    (d.contacts || []).filter(function (c) { return c.followUp && c.stage !== "Lost" && c.type !== "Prospect"; }).forEach(function (c) {
      var dd = daysTo(c.followUp);
      if (dd == null || dd > 3) return;
      add(dd <= 0 ? 0 : 1, "Follow up · " + (c.type === "Prospect" ? "Applicant" : c.type), c.name, [c.stage || "", c.property || "", dd < 0 ? '<b class="late">' + Math.abs(dd) + " day" + (dd === -1 ? "" : "s") + " late</b>" : dd === 0 ? "<b>Today</b>" : "Due " + fmtDate(parseDate(c.followUp))],
        (c.phone ? '<a class="act" href="tel:' + esc(digits(c.phone)) + '">' + IC.call + "Call</a>" : "") + '<button type="button" class="act" data-person="c:' + esc(c.id) + '">Open</button>', { order: dd, html: true });
    });

    // Vacancies and leases
    var m2m = [], noDate = [], missing = [];
    units.forEach(function (u) {
      var ts = tenantsBy[u.id] || [];
      if (u.status !== "leased") {
        var od = daysTo(u.availableDate);
        add(od == null || od <= 14 ? 0 : 1, "Vacancy", u.name || u.address, [od == null || od <= 0 ? "Available now" : "Opens " + fmtDate(parseDate(u.availableDate)), u.askingRent ? money(u.askingRent) + "/mo" : "No asking rent set"],
          go("rentals", "Open", ' data-open-unit="' + esc(u.id) + '"'), { order: od || 0 });
        return;
      }
      if (!ts.length) missing.push(u);
      if (u.leaseEnds === "month-to-month") { m2m.push(u); return; }
      var dl = daysTo(u.leaseEnds);
      if (dl == null) { noDate.push(u); return; }
      if (dl > 90) return;
      var end = fmtDate(parseDate(u.leaseEnds));
      var renew = tenantText(d, ts, tenantGreeting(ts) + "it's " + T.me + " with The Fund" + (T.otherNames ? " (" + T.otherNames + " is on here too)" : "") + ". Your lease at " + u.address + " is up " + end + ". We'd love to have you stay. Are you planning to renew? Let us know either way so we can plan ahead. Thanks!");
      add(dl <= 30 ? 0 : dl <= 60 ? 1 : 2, "Lease ending", u.name || u.address,
        [dl < 0 ? '<b class="late">Ended ' + end + "</b>" : "Ends " + end + " (" + dl + " days)", ts.length ? esc(ts.map(function (t) { return t.name; }).join(" & ")) : "", "Renew or list?"],
        (renew ? '<a class="act" href="' + esc(renew) + '">' + IC.text + "Ask about renewing</a>" : "") + go("rentals", "Open", ' data-open-unit="' + esc(u.id) + '"'), { order: dl, html: true });
    });
    if (missing.length) add(2, "Tenants", missing.length + " leased unit" + (missing.length > 1 ? "s have" : " has") + " no tenant entered", [missing.map(function (u) { return u.name || u.address; }).join(", ")], go("rentals", "See them"));
    if (noDate.length) add(2, "Leases", noDate.length + " lease" + (noDate.length > 1 ? "s have" : " has") + " no end date on the site", [noDate.map(function (u) { return u.name || u.address; }).join(", ")], "");
    if (m2m.length) add(2, "Leases", m2m.length + " month-to-month", [m2m.map(function (u) { return u.name || u.address; }).join(", ")], "");

    // Deals
    (DEALS.list || []).forEach(function (x) {
      if (dealDone(x.status)) return;
      var M = dealMath(x), C = compCheck(x), at = ' data-open-deal="' + esc(x.id) + '"';
      var arvFlag = C.n && C.diff != null && C.diff > 0.1;
      var sub = [x.asking ? "Asking " + money(x.asking) : "", M.ready ? (M.word ? M.word + ", " : "") + (M.max > 0 ? "max " + money(M.max) : "no price works") : "", arvFlag ? "ARV " + pct(C.diff) + " over comps" : ""];
      if (x.deskAt && (x.status === "New" || x.status === "Sent to GC")) add(0, "Desk review in", (DEALS.gcName || "GC") + " looked at " + (x.address || x.id), [String(x.deskReview || "").split("\n")[0]].concat(sub), go("deals", "Review", at), { order: 0 });
      else if (x.status === "Bid in") add(0, "Bid in", (DEALS.gcName || "GC") + "'s numbers are in: " + (x.address || x.id), sub, go("deals", "Review", at), { order: 0 });
      else if (x.status === "New") add(arvFlag ? 0 : 1, arvFlag ? "New lead · ARV looks high" : "New lead", x.address || "No address yet", sub, go("deals", "Open", at), { order: 1 });
      else if (arvFlag && (x.status === "Sent to GC")) add(1, "ARV looks high", x.address || x.id, sub, go("deals", "Open", at));
    });

    // Bills and money
    var U = d.utilities || {}, waiting = (U.bills || []).filter(function (b) { return !b.status; });
    waiting.forEach(function (b) {
      if (!b.column) add(0, "Bill · account not on your list", (b.utility || "Utility") + " bill" + (b.amount ? " for " + cents(b.amount) : ""), [b.account ? "Account " + b.account : "", b.date ? fmtDate(parseDate(b.date)) : ""], go("money", "Match it to a house", ' data-focus="#billsCard"'));
      else if (b.amount == null) add(1, "Bill needs an amount", b.utility + " · " + b.column, [b.date ? fmtDate(parseDate(b.date)) : "", "Couldn't read the amount from the email"], go("money", "Add amount", ' data-focus="#billsCard"'));
      else add(1, "Bill to post", b.utility + " " + cents(b.amount) + " → " + b.column, [b.date ? "Billed " + fmtDate(parseDate(b.date)) : "", b.source],
        '<button type="button" class="act primary" data-bill-post="' + b.row + '" data-amount="' + b.amount + '">Post to P&amp;L</button><button type="button" class="act" data-bill-ignore="' + b.row + '">Ignore</button>');
    });
    if (!U.error && !(U.accounts || []).length) add(2, "Set up", "Add your utility account numbers", ["Then bills split to each house on their own"], go("money", "Add accounts", ' data-focus="#acctAdd"'));
    var alloc = d.allocate || [];
    if (alloc.length) add(1, "To allocate", money(alloc.reduce(function (t, a) { return t + a.amount; }, 0)) + " in the P&L not split to a house yet", [alloc.length + " cell" + (alloc.length > 1 ? "s" : "") + " marked TO ALLOCATE"], go("money", "See them", ' data-focus=".o-todo"'));
    var bs = d.balances || [], b0 = bs[bs.length - 1], bAge = b0 ? -daysTo(b0.asOf) : null;
    if (!b0 || bAge > 14) add(1, "Cash", b0 ? "Checking balance is " + bAge + " days old" : "No checking balance entered", ["Update it so cash on hand is right"], '<button type="button" class="act" data-focus-cash>Update</button>');

    items.sort(function (a, b) { return a.lvl - b.lvl || a.order - b.order; });
    return items;
  }

  function todayCard(d, items) {
    var T = teamInfo(d);
    var units = (d.portfolio && d.portfolio.units) || [];
    var counts = LEVELS.map(function (L, i) { return items.filter(function (x) { return x.lvl === i; }).length; });
    var h = '<section class="card today"><div class="today-head"><div><h2>Today</h2><p class="sub">' +
      (counts[0] ? "<b>" + counts[0] + "</b> need" + (counts[0] === 1 ? "s" : "") + " attention" : "Nothing urgent") + (counts[1] ? " · " + counts[1] + " this week" : "") + (counts[2] ? " · " + counts[2] + " to keep an eye on" : "") + ".</p></div>" +
      '<span class="seg" role="group" aria-label="Whose items"><button type="button" data-who="all" aria-pressed="' + (todayWho === "all") + '">Everyone</button><button type="button" data-who="mine" aria-pressed="' + (todayWho === "mine") + '">Mine</button></span></div>';
    // Quick add: a to-do (for anyone, or one person) or a repair at a house.
    h += '<form class="qadd" id="qaddForm"><input type="text" id="qaddText" maxlength="300" placeholder="Add a to-do or repair…" aria-label="New to-do or repair">' +
      '<select id="qaddWhere" aria-label="What kind">' +
      '<optgroup label="To-do"><option value="todo:">To-do · anyone</option>' + T.names.map(function (n) { return '<option value="todo:' + esc(n) + '"' + (n === T.me ? "" : "") + ">To-do · " + esc(n) + "</option>"; }).join("") + "</optgroup>" +
      (units.length ? '<optgroup label="Repair or note at">' + units.map(function (u) { return '<option value="unit:' + esc(u.id) + '" data-name="' + esc(u.name) + '">' + esc(u.name || u.address) + "</option>"; }).join("") + "</optgroup>" : "") +
      '</select><input type="date" id="qaddDue" aria-label="Due date (to-dos)"><button type="submit">Add</button></form>';
    if (!items.length) return h + '<p class="empty" style="margin-top:14px">All clear. Nothing open anywhere.</p></section>';
    LEVELS.forEach(function (L, i) {
      var xs = items.filter(function (x) { return x.lvl === i; });
      if (!xs.length) return;
      h += '<div class="t-group"><div class="t-label"><span class="dot ' + L[2] + '"></span>' + L[1] + " <span>" + xs.length + "</span></div>";
      h += xs.map(function (x) {
        var mine = !x.who || x.who.toLowerCase() === String(T.me).toLowerCase();
        return '<div class="ti" data-mine="' + (mine ? 1 : 0) + '"><div class="ti-main"><span class="k">' + esc(x.kind) + "</span><b>" + esc(x.title) + "</b>" +
          (x.sub.length ? '<span class="m">' + x.sub.map(function (s) { return x.html ? s : esc(s); }).join(" · ") + "</span>" : "") + "</div>" +
          (x.acts ? '<div class="ti-acts">' + x.acts + "</div>" : "") + "</div>";
      }).join("") + "</div>";
    });
    return h + "</section>";
  }
  function applyTodayFilter() {
    [].forEach.call(document.querySelectorAll(".ti"), function (x) { x.hidden = todayWho === "mine" && x.getAttribute("data-mine") !== "1"; });
    [].forEach.call(document.querySelectorAll("[data-who]"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-who") === todayWho)); });
  }
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    var w = t.closest("[data-who]");
    if (w) { todayWho = w.getAttribute("data-who"); try { sessionStorage.setItem("todayWho", todayWho); } catch (x) {} applyTodayFilter(); return; }
    var td = t.closest("[data-todo-done]");
    if (td) { td.disabled = true; td.textContent = "…"; FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { td.disabled = false; td.textContent = "Done"; window.alert(errText(err)); }).setTodoDone(+td.getAttribute("data-todo-done"), true); return; }
    if (t.closest("[data-focus-cash]")) { showTab("money"); var c = $("cashAmt"); if (c && c.closest(".msub-view").hidden) showMoneySub(c.closest(".msub-view").getAttribute("data-mview"), true); if (c) setTimeout(function () { c.scrollIntoView({ block: "center", behavior: "smooth" }); c.focus(); }, 60); return; }
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "qaddForm") return;
    e.preventDefault();
    var txt = $("qaddText").value.trim(); if (!txt) return;
    var sel = $("qaddWhere"), v = sel.value, btn = e.target.querySelector("button");
    btn.disabled = true; btn.textContent = "Adding…";
    var bad = function (err) { btn.disabled = false; btn.textContent = "Add"; window.alert(errText(err)); };
    if (v.indexOf("unit:") === 0) FundAPI.run.withSuccessHandler(load).withFailureHandler(bad).addRentalNote(v.slice(5), sel.options[sel.selectedIndex].getAttribute("data-name"), txt, "Open");
    else FundAPI.run.withSuccessHandler(load).withFailureHandler(bad).addTodo(txt, $("qaddDue").value, v.slice(5));
  });
  document.addEventListener("change", function (e) {
    if (e.target.id === "qaddWhere") { var due = $("qaddDue"); if (due) due.hidden = e.target.value.indexOf("unit:") === 0; }
  });

  // ---------- Comps: sold sales by zip, and an ARV check on every deal ----------
  var COMPS = { list: [] };
  var compDraft = null;   // pasted comps waiting to be saved: { rows, msg }
  function zipOf(addr) {
    var m = String(addr || "").match(/\b\d{5}(?:-\d{4})?\b/g) || [];
    if (!m.length) return "";
    return m.length === 1 && String(addr).trim().indexOf(m[0]) === 0 ? "" : m[m.length - 1].slice(0, 5);
  }
  function quant(a, p) { if (!a.length) return 0; var i = (a.length - 1) * p, lo = Math.floor(i); return a[lo] + (a[Math.min(a.length - 1, lo + 1)] - a[lo]) * (i - lo); }
  var ppsf = function (xs) { return xs.map(function (c) { return c.price / c.sqft; }).sort(function (a, b) { return a - b; }); };
  function compCutoff() { var c = new Date(); c.setMonth(c.getMonth() - (COMPS.months || 12)); return c.toISOString().slice(0, 10); }
  function areaName(zip) { var n = (COMPS.areaNames || {})[zip]; return n ? zip + " · " + n : zip; }

  // What similar sold houses say the ARV is. Same math as the Apps Script's compArv_:
  // same zip, last 12 months, similar size (±25%) when there are at least 3 of those,
  // priced at the renovated sales' median $/sq ft (or the top quarter of all sales if fewer than 2 are marked Renovated).
  // Miles between two points.
  function miles(aLat, aLon, bLat, bLon) {
    var r = Math.PI / 180, x = Math.sin((bLat - aLat) * r / 2), y = Math.sin((bLon - aLon) * r / 2);
    return 3958.8 * 2 * Math.asin(Math.sqrt(x * x + Math.cos(aLat * r) * Math.cos(bLat * r) * y * y));
  }
  function compCheck(d) {
    var zip = zipOf(d.address), sqft = +d.sqft || 0, list = COMPS.list || [];
    if (!zip && !(d.lat && d.lon)) return { n: 0, reason: "Put the zip on the address (saving the deal looks it up) to check it against comps." };
    if (!sqft) return { n: 0, zip: zip, reason: "Add the square footage to check it against comps." };
    var cut = compCutoff(), band = COMPS.band || 0.25;
    var recent = list.filter(function (c) { return !c.sold || c.sold >= cut; });
    // Near the house when we know where it is: within the comp radius, twice that if fewer than 3 sales. Otherwise the same zip.
    var radius = (DEALS.compRadius || 0.75), area = null, pool = [];
    if (d.lat && d.lon) {
      recent.forEach(function (c) { c.dist = c.lat && c.lon ? miles(d.lat, d.lon, c.lat, c.lon) : null; });
      pool = recent.filter(function (c) { return c.dist != null && c.dist <= radius; });
      if (pool.length < 3) { radius *= 2; pool = recent.filter(function (c) { return c.dist != null && c.dist <= radius; }); }
      if (!pool.length) { radius = 3; pool = recent.filter(function (c) { return c.dist != null && c.dist <= radius; }); }   // out in the country
      if (pool.length) area = "within " + radius + " mi";
    }
    if (!area) {
      if (!zip) return { n: 0, reason: "No sold comps near this house yet." };
      pool = recent.filter(function (c) { return c.zip === zip; });
      area = "in " + areaName(zip);
    }
    var near = pool.filter(function (c) { return Math.abs(c.sqft / sqft - 1) <= band; });
    var use = near.length >= 3 ? near : pool;
    if (!use.length) return { n: 0, zip: zip, reason: "No sold comps " + (zip ? "in " + areaName(zip) : "near this house") + " yet." };
    // Each sale moved to this house's beds and baths the way appraisers do ($5k a bedroom, $5k a full bath).
    var A = COMPS.appraisal || { PER_BEDROOM: 5000, PER_FULL_BATH: 5000 }, bb = bedsBathsOf(d.bedsBaths), adjN = 0;
    var adjP = function (c) {
      if (bb.beds == null) return c.price;
      var a = (c.beds ? (bb.beds - c.beds) * A.PER_BEDROOM : 0) + (c.baths && bb.baths != null ? Math.round((bb.baths - c.baths) * A.PER_FULL_BATH) : 0);
      return c.price + a;
    };
    var rates = function (xs) { return xs.map(function (c) { return adjP(c) / c.sqft; }).sort(function (a, b) { return a - b; }); };
    use.forEach(function (c) { if (adjP(c) !== c.price) adjN++; });
    var reno = use.filter(function (c) { return c.condition === "Renovated"; });
    var rate = reno.length >= 2 ? quant(rates(reno), 0.5) : quant(rates(use), 0.75);
    var arv = Math.round(rate * sqft / 500) * 500;
    var arvNow = +d.arv || 0;
    return {
      zip: zip, area: area, n: use.length, renoN: reno.length, rate: rate, bb: bb.beds != null ? bb : null, adjN: adjN, adjP: adjP, median: quant(ppsf(use), 0.5), arv: arv,
      basis: reno.length >= 2 ? "median of " + reno.length + " renovated sales" : "top quarter of sales (mark flips Renovated for a sharper number)",
      sameSize: use === near, thin: use.length < 3, diff: arvNow ? (arvNow - arv) / arv : null,
      comps: use.slice().sort(function (a, b) { return Math.abs(a.sqft - sqft) - Math.abs(b.sqft - sqft) || (a.sold < b.sold ? 1 : -1); }).slice(0, 8),
    };
  }
  function compHtml(d) { return compHtmlBase(d) + appraiserHtml(d); }
  function compHtmlBase(d) {
    var C = compCheck(d);
    var h = '<div class="h3"><span>Comps check</span><span class="m">' + (C.zip ? areaName(C.zip) : "") + "</span></div>";
    var pull = DEALS.rentcast
      ? '<div class="acts" style="margin-top:8px"><button type="button" class="act" data-pull-comps>Pull sold comps</button><span class="m" style="align-self:center">County-recorded sales near this house, last ' + (COMPS.months || 12) + " months · " + (DEALS.rentcastUsed || 0) + " of " + (DEALS.rentcastLimit || 50) + " lookups used this month</span></div>"
      : '<p class="m" style="margin:8px 0 0">Add a free RentCast key to pull county-recorded sales near any house with one tap (setup in the README).</p>';
    if (!C.n) return h + '<p class="m" style="margin:0">' + esc(C.reason) + "</p>" + pull + dealCompAdd(d, true);
    var their = +d.arv || 0, ws = +d.wsArv || 0;
    var cls = C.diff == null ? "mid" : C.diff > 0.1 ? "neg" : C.diff > 0.03 ? "mid" : "pos";
    var word = C.diff == null ? "No ARV on the deal yet." : Math.abs(C.diff) <= 0.03 ? "The ARV is in line with comps." : C.diff > 0 ? "The ARV is " + pct(C.diff) + " over what comps support." : "The ARV is " + pct(-C.diff) + " under comps (conservative).";
    h += '<div class="compbox"><div class="comp-nums"><div><span class="l">Comps ARV</span><b>' + money(C.arv) + '</b></div><div><span class="l">$/sq ft</span><b>$' + Math.round(C.rate) + '</b></div><div><span class="l">Deal ARV</span><b>' + (their ? money(their) : "—") + "</b></div>" +
      (ws && ws !== their ? '<div><span class="l">Wholesaler said</span><b>' + money(ws) + "</b></div>" : "") + "</div>" +
      '<div class="verdict ' + cls + '">' + esc(word) + "</div>" +
      '<p class="m" style="margin:8px 0 0">' + C.n + " sale" + (C.n > 1 ? "s" : "") + " " + esc(C.area) + " from the last " + (COMPS.months || 12) + " months" + (C.sameSize ? ", similar size" : ", all sizes (fewer than 3 similar-size sales)") + "; priced at the " + esc(C.basis) + "." + (C.bb ? " Sales adjusted to " + C.bb.beds + " bed / " + C.bb.baths + " bath ($" + ((COMPS.appraisal || {}).PER_BEDROOM || 5000) / 1000 + "k a bedroom, $" + ((COMPS.appraisal || {}).PER_FULL_BATH || 5000) / 1000 + "k a full bath)" + (C.adjN ? "; " + C.adjN + " of " + C.n + " needed it." : ".") : " Add beds/baths (like 3/1) to adjust for bedrooms.") + (C.thin ? " <b>Thin:</b> add more comps before leaning on this." : "") + "</p>";
    var showDist = C.comps.some(function (c) { return c.dist != null; });
    h += '<div class="tbl-wrap"><table class="comps-t"><thead><tr><th>Sold comp</th>' + (showDist ? "<th>Miles</th>" : "") + '<th>Sold</th><th>Price</th><th>Bd/ba</th><th>Sq ft</th><th>$/sq ft' + (C.bb ? " adj." : "") + '</th><th>Condition</th></tr></thead><tbody>' +
      C.comps.map(function (c) { var ap = C.adjP(c); return '<tr title="' + esc(c.notes || "") + '"><td>' + esc(c.address.split(",")[0]) + "</td>" + (showDist ? "<td>" + (c.dist != null ? c.dist.toFixed(2) : "—") + "</td>" : "") + "<td>" + (c.sold ? esc(c.sold.slice(5).replace("-", "/") + "/" + c.sold.slice(2, 4)) : "—") + "</td><td>" + money(c.price) + (ap !== c.price ? '<br><span class="m">' + (ap > c.price ? "+" : "−") + money(Math.abs(ap - c.price)) + "</span>" : "") + "</td><td>" + (c.beds != null ? c.beds + "/" + (c.baths != null ? c.baths : "?") : "—") + "</td><td>" + c.sqft.toLocaleString("en-US") + "</td><td>$" + Math.round(ap / c.sqft) + "</td><td>" + esc(c.condition || "—") + "</td></tr>"; }).join("") + "</tbody></table></div>";
    h += '<div class="acts">' + (their !== C.arv ? '<button type="button" class="act primary" data-use-comps="' + C.arv + '">Use comps ARV (' + short(C.arv) + ")</button>" : "") +
      (C.diff != null && C.diff > 0.03 ? '<button type="button" class="act" data-pushback>Copy pushback text</button>' : "") + "</div></div>";
    return h + pull + dealCompAdd(d, false);
  }
  // Add sold comps you found yourself (Zillow, Redfin, MLS) right on the deal. They land in Owner Comps like any comp,
  // so the comps table and the appraiser check use them the same as pulled ones. Open when the deal has none.
  function dealCompAdd(d, open) {
    var tail = String(d.address || "").split(",").slice(1).join(",").trim();
    return '<details class="paste"' + (open ? " open" : "") + '><summary class="linkbtn">Add sold comps you found</summary>' +
      '<p class="m">Type the sales from Zillow\'s sold list' + (tail ? " (street is enough; " + esc(tail) + " gets added)" : "") + '. Mark flips and redone houses Renovated.</p>' +
      '<form class="fields comp-add" data-deal-comp-add>' +
      '<label class="wide">Address<input type="text" name="address" placeholder="11800 Hood St" autocomplete="off"></label>' +
      '<label>Sold price<input type="text" name="price" inputmode="decimal" autocomplete="off"></label>' +
      '<label>Sq ft<input type="text" name="sqft" inputmode="numeric" autocomplete="off"></label>' +
      '<label>Sold date<input type="date" name="sold"></label>' +
      '<label>Beds/baths<input type="text" name="bb" placeholder="3/2" autocomplete="off"></label>' +
      '<label>Condition<select name="condition">' + (COMPS.conditions || ["Renovated", "Average", "As-is"]).map(function (c) { return "<option>" + c + "</option>"; }).join("") + "</select></label>" +
      '<label>&nbsp;<button type="submit" class="act primary" style="justify-content:center">Add comp</button></label></form>' +
      '<p class="m" style="margin:8px 0 4px">Or paste several (address, sold price, sq ft, sold date, beds, baths, condition per line):</p>' +
      '<textarea rows="3" data-deal-comp-paste placeholder="11800 Hood St, 215000, 1480, 2026-09-12, 3, 2, Renovated"></textarea>' +
      '<div class="save-bar"><button type="button" class="act" data-deal-comp-save>Save pasted comps</button><span class="m" data-deal-comp-msg></span></div></details>';
  }
  // ---------- Appraiser check: what a lender's appraiser will likely put on this house after the flip ----------
  // Works like the Fund's own appraisals did (settings and history in Code.gs, CONFIG.APPRAISAL): the closest,
  // most recent similar sales within about a mile, each adjusted for size at ~$25/sq ft (not its full $/sq ft),
  // beds and baths, and a little off for seller concessions. Renovated sales rank first, because a finished flip
  // gets compared with other finished houses. The value lands in the middle of those adjusted sales, never above the best one.
  function bedsBathsOf(s) {
    var m = /^\s*(\d+)\s*[\/\-]\s*(\d+(?:\.\d+)?)/.exec(String(s || ""));
    if (!m) return { beds: null, baths: null };
    var b = parseFloat(m[2]), f = Math.floor(b), frac = Math.round((b - f) * 10);
    return { beds: +m[1], baths: frac === 5 ? b : f + (frac ? frac * 0.5 : 0) }; // "2.1" = 2 full + 1 half (appraiser style), "1.5" stays 1.5
  }
  function normCdf(z) { var t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
  function appraiserCheck(d) {
    var A = Object.assign({ GLA_PER_SQFT: 25, PER_FULL_BATH: 5000, PER_BEDROOM: 5000, CONCESSIONS: 0.01, MILES: 1, PREFER_MONTHS: 6, COMPS_USED: 4, MISS: 0.04 }, COMPS.appraisal || {});
    var sqft = +d.sqft || 0, zip = zipOf(d.address), arv = +d.arv || 0, sb = bedsBathsOf(d.bedsBaths);
    if (!sqft) return null;
    var cut = compCutoff(), now = Date.now(), band = COMPS.band || 0.25;
    var within = function (mi) {
      return (COMPS.list || []).filter(function (c) {
        if (c.condition === "As-is" || (c.sold && c.sold < cut) || Math.abs(c.sqft / sqft - 1) > band) return false;
        c._d = d.lat && d.lon && c.lat && c.lon ? miles(d.lat, d.lon, c.lat, c.lon) : null;
        return c._d != null ? c._d <= mi : !!zip && c.zip === zip;
      });
    };
    // Rural houses often have nothing within a mile; appraisers go farther out there, and so do we (less sure).
    var pool = within(A.MILES), wide = false;
    if (!pool.length) { pool = within(3); wide = pool.length > 0; }
    if (!pool.length) return null;
    var rows = pool.map(function (c) {
      var cb = { beds: c.beds, baths: c.baths };
      var size = Math.round((sqft - c.sqft) * A.GLA_PER_SQFT);
      var bath = sb.baths != null && cb.baths ? Math.round((sb.baths - cb.baths) * A.PER_FULL_BATH) : 0;
      var bed = sb.beds != null && cb.beds ? (sb.beds - cb.beds) * A.PER_BEDROOM : 0;
      var conc = -Math.round(c.price * A.CONCESSIONS);
      var adj = c.price + size + bath + bed + conc;
      var months = c.sold ? Math.max(0, (now - new Date(c.sold + "T12:00:00")) / 2629800000) : 12;
      var gross = (Math.abs(size) + Math.abs(bath) + Math.abs(bed) + Math.abs(conc)) / c.price;
      // Lower = more like what an appraiser would pick.
      var score = (c._d != null ? c._d / 0.5 : 1) + months / A.PREFER_MONTHS + Math.abs(c.sqft / sqft - 1) / 0.1 + gross / 0.1 + (c.condition === "Renovated" ? 0 : 1.5);
      return { c: c, size: size, bath: bath, bed: bed, conc: conc, adj: adj, months: months, gross: gross, score: score };
    }).sort(function (a, b) { return a.score - b.score; });
    // Appraisers throw out sales far off the rest (a big remodel a mile away, a distressed sale): more than 25% from the middle.
    var mid = quant(rows.map(function (r) { return r.adj; }).sort(function (a, b) { return a - b; }), 0.5);
    var kept = rows.filter(function (r) { return Math.abs(r.adj / mid - 1) <= 0.25; });
    var outliers = rows.length - kept.length;
    if (kept.length >= 3) rows = kept; else outliers = 0;
    // A finished flip gets compared with other finished houses: renovated sales first, the closest others only to fill in up to 3.
    var renoRows = rows.filter(function (r) { return r.c.condition === "Renovated"; });
    // With 2+ renovated sales an appraiser leans on those; with fewer, the closest, most similar sales decide it.
    var use = renoRows.length >= 2 ? renoRows.slice(0, A.COMPS_USED) : [];
    var fill = use.length ? 3 : A.COMPS_USED;
    if (use.length < fill) use = use.concat(rows.filter(function (r) { return use.indexOf(r) < 0; }).slice(0, fill - use.length));
    var w = use.map(function (r) { return 1 / (1 + r.score); }), wt = w.reduce(function (a, b) { return a + b; }, 0);
    var adjs = use.map(function (r) { return r.adj; });
    var lo = Math.min.apply(null, adjs), hi = Math.max.apply(null, adjs);
    var est = Math.min(hi, Math.round(use.reduce(function (t, r, i) { return t + r.adj * w[i]; }, 0) / wt / 1000) * 1000);
    var reno = use.filter(function (r) { return r.c.condition === "Renovated"; }).length;
    var at = arv ? use.filter(function (r) { return r.adj >= arv * 0.98; }).length : 0;
    var mean = adjs.reduce(function (a, b) { return a + b; }, 0) / adjs.length;
    var spread = Math.sqrt(adjs.reduce(function (t, x) { return t + (x - mean) * (x - mean); }, 0) / adjs.length) / mean;
    // How sure: the method's usual miss, widened for thin or mixed data.
    var miss = A.MISS + (wide ? 0.02 : 0), why = wide ? ["nothing within " + A.MILES + " mi, so comps out to 3 mi"] : [];
    if (use.length < 3) { miss += 0.03; why.push("only " + use.length + " similar sale" + (use.length > 1 ? "s" : "") + " within " + (wide ? 3 : A.MILES) + " mi"); }
    if (reno < 2) { miss += 0.03; why.push(reno ? "only 1 comp marked Renovated" : "no comps marked Renovated, so these could be dated houses or flips"); }
    if (use.filter(function (r) { return r.months > A.PREFER_MONTHS; }).length > use.length / 2) { miss += 0.01; why.push("most comps are over " + A.PREFER_MONTHS + " months old"); }
    if (spread > 0.1) { miss += 0.02; why.push("the comps disagree (adjusted " + short(lo) + " to " + short(hi) + ")"); }
    if (outliers) why.push("left out " + outliers + " sale" + (outliers > 1 ? "s" : "") + " more than 25% off the rest");
    if (sb.beds == null) why.push("add beds/baths (like 3/1) for bed and bath adjustments");
    var odds = arv ? normCdf((est - arv) / (miss * est)) : null;
    if (odds != null && !at) odds = Math.min(odds, 0.2);   // nothing to bracket the ARV with: appraisers won't go there
    if (odds != null) odds = Math.max(0.03, Math.min(0.97, odds));
    var level = odds == null ? "" : odds >= 0.75 ? "High" : odds >= 0.45 ? "Medium" : "Low";
    // The highest ARV that still clears the appraisal about 3 times in 4.
    var safe = Math.floor(Math.min(est * (1 - 0.674 * miss), hi) / 1000) * 1000;
    return { est: est, lo: lo, hi: hi, use: use, reno: reno, at: at, odds: odds, level: level, why: why, safe: safe, miss: miss, A: A, arv: arv, sb: sb };
  }
  function appraiserHtml(d) {
    var P = appraiserCheck(d);
    var h = '<div class="h3" style="margin-top:14px"><span>Appraiser check</span><span class="m">How a lender\'s appraiser would likely see it</span></div>';
    if (!P) return h + '<p class="m" style="margin:0">Needs the square footage and similar-size sold comps nearby (pull them, or add the ones you found on Zillow above).</p>';
    var cls = P.level === "High" ? "pos" : P.level === "Medium" ? "mid" : "neg";
    var sgn = function (n) { return n ? (n > 0 ? "+" : "−") + money(Math.abs(n)) : "—"; };
    h += '<div class="compbox"><div class="comp-nums"><div><span class="l">Likely appraisal</span><b>' + money(P.est) + '</b></div><div><span class="l">Adjusted range</span><b>' + short(P.lo) + "–" + short(P.hi) + "</b></div>" +
      '<div><span class="l">Appraisal-safe ARV</span><b>' + money(P.safe) + "</b></div>" +
      (P.odds != null ? '<div><span class="l">Appraises at ' + short(P.arv) + "?</span><b>" + Math.round(P.odds * 100) + "% · " + P.level + "</b></div>" : "") + "</div>";
    var word;
    if (P.odds == null) word = "Add the ARV to see the odds it appraises.";
    else if (!P.at) word = "Low: none of the closest sales adjust up to " + money(P.arv) + ". An appraiser needs at least one to bracket the value, so plan on about " + money(P.est) + ".";
    else if (P.level === "High") word = "High: " + P.at + " of " + P.use.length + " adjusted sales reach " + money(P.arv) + ". Likely to appraise if the finish matches the renovated comps.";
    else if (P.level === "Medium") word = "Medium: it could appraise, but there's little room. Run the deal at " + money(P.safe) + " to be safe.";
    else word = "Low: the likely appraisal is " + money(P.est) + ", " + pct((P.arv - P.est) / P.arv) + " under the deal ARV. A buyer's loan would cap near there.";
    h += '<div class="verdict ' + (P.odds == null ? "mid" : cls) + '">' + esc(word) + "</div>";
    if (P.arv && P.safe < P.arv) {
      var M0 = dealMath(d), M1 = dealMath(Object.assign({}, d, { arv: P.safe }));
      if (M0.ready && M1.max != null) h += '<p class="m" style="margin:8px 0 0">At the appraisal-safe ARV your max offer is <b>' + money(M1.max) + "</b> (vs " + money(M0.max) + ")" + (M1.profit != null ? " and profit at asking is <b>" + money(M1.profit) + "</b>" : "") + ".</p>";
    }
    if (P.why.length) h += '<p class="m" style="margin:8px 0 0"><b>Less sure because:</b> ' + esc(P.why.join("; ")) + ".</p>";
    h += '<div class="tbl-wrap"><table class="comps-t appr-t"><thead><tr><th>Comp an appraiser would use</th><th>Miles</th><th>Sold</th><th>Price</th><th>Size adj.</th><th>Bed/bath adj.</th><th>Adjusted</th><th>Condition</th></tr></thead><tbody>' +
      P.use.map(function (r) {
        var c = r.c;
        return '<tr title="' + esc(c.notes || "") + '"><td>' + esc(c.address.split(",")[0]) + "</td><td>" + (c._d != null ? c._d.toFixed(2) : "—") + "</td><td>" + (c.sold ? esc(c.sold.slice(5).replace("-", "/") + "/" + c.sold.slice(2, 4)) : "—") + "</td><td>" + money(c.price) +
          "</td><td>" + sgn(r.size) + "</td><td>" + sgn(r.bath + r.bed) + "</td><td><b>" + money(r.adj) + "</b></td>" +
          '<td><select class="cond-sel" data-comp-cond="' + c.row + '" data-addr="' + esc(c.address) + '" aria-label="Condition">' + ["Renovated", "Average", "As-is"].map(function (k) { return "<option" + (k === c.condition ? " selected" : "") + ">" + k + "</option>"; }).join("") + "</select></td></tr>";
      }).join("") + "</tbody></table></div>";
    h += '<p class="m" style="margin:8px 0 0">Adjusted the way the Fund\'s past appraisers did: $' + P.A.GLA_PER_SQFT + "/sq ft for size, $" + (P.A.PER_FULL_BATH / 1000) + "k a full bath, $" + (P.A.PER_BEDROOM / 1000) + "k a bedroom, " + Math.round(P.A.CONCESSIONS * 100) + "% for concessions. Mark each comp Renovated or Average from its listing photos; flips set the number. Odds assume the rehab finishes like the renovated comps.</p>";
    return h + "</div>";
  }
  document.addEventListener("change", function (e) {
    var s = e.target; if (!s.matches || !s.matches("[data-comp-cond]")) return;
    var card = s.closest("details.deal");
    s.disabled = true;
    FundAPI.run.withSuccessHandler(function () {
      var row = +s.getAttribute("data-comp-cond");
      (COMPS.list || []).forEach(function (c) { if (c.row === row) c.condition = s.value; });
      var cb = card && card.querySelector("[data-comps]"); if (cb) cb.innerHTML = compHtml(collectDealFull(card));
      if (card) refreshMath(card);
    }).withFailureHandler(function (err) { s.disabled = false; window.alert(errText(err)); }).setCompCondition(+s.getAttribute("data-comp-cond"), s.value, s.getAttribute("data-addr"));
  });

  // A short, friendly counter for the wholesaler, built from the comps and your max offer at the comps ARV.
  function pushbackText(d) {
    var C = compCheck(d);
    var M = dealMath(Object.assign({}, d, { arv: C.arv }));
    var addr = String(d.address || "this one").split(",")[0];
    return "Thanks for sending " + addr + ". The ARV feels high to me. Renovated houses " + C.area + " have sold around $" + Math.round(C.rate) + "/sq ft over the last " + (COMPS.months || 12) + " months (" + C.n + " sales), which puts this one (" + Number(d.sqft).toLocaleString("en-US") + " sq ft) near " + money(C.arv) + (d.arv ? ", not " + money(d.arv) : "") + "." +
      (M.max > 0 ? " At that ARV the most I can do is " + money(M.max) + ". Would the seller take that?" : " At that ARV the numbers don't work for me at this price.");
  }
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    var uc = t.closest("[data-use-comps]");
    if (uc) {
      var card = uc.closest("details.deal"), id = card.getAttribute("data-deal");
      var orig = (DEALS.list || []).filter(function (x) { return x.id === id; })[0] || {};
      var inp = card.querySelector('[data-f="arv"]'); inp.value = Number(uc.getAttribute("data-use-comps")).toLocaleString("en-US");
      dealDirty(card);
      saveDeal(card, orig.wsArv == null && orig.arv ? { wsArv: orig.arv } : {});
      return;
    }
    var pc = t.closest("[data-pull-comps]");
    if (pc) {
      var pcard = pc.closest("details.deal");
      pc.disabled = true; pc.textContent = "Pulling…";
      FundAPI.run.withSuccessHandler(function (r) {
        openDeal = pcard.getAttribute("data-deal");
        window.alert(r.found ? r.found + " sales found " + (r.miles > 1 ? "within " + r.miles + " miles (nothing within 1)" : "nearby") + ", " + r.added + " new" + (r.flips ? " (" + r.flips + " flips marked Renovated)" : "") + ". " + r.used + " of " + r.limit + " lookups used this month." : "No recorded sales within " + (r.miles || 1) + " miles in the last " + (COMPS.months || 12) + " months. Add the ones you see on Zillow under \"Add sold comps you found\". " + r.used + " of " + r.limit + " lookups used this month.");
        load();
      }).withFailureHandler(function (err) { pc.disabled = false; pc.textContent = "Pull sold comps"; window.alert(errText(err)); }).pullComps(pcard.getAttribute("data-deal"));
      return;
    }
    var pb = t.closest("[data-pushback]");
    if (pb) {
      var c2 = pb.closest("details.deal");
      copyText(pushbackText(collectDealFull(c2)), pb);
    }
  });
  function collectDealFull(card) {
    var id = card.getAttribute("data-deal"), orig = (DEALS.list || []).filter(function (x) { return x.id === id; })[0] || {};
    return Object.assign({}, orig, collectDeal(card).vals);
  }

  // Sold comps card: price per square foot by zip, add one, paste many.
  function compsCard() {
    var list = COMPS.list || [], cut = compCutoff();
    var h = '<section class="card" id="compsCard"><h2>Sold comps</h2><p class="sub">Sold sales you enter by hand (from Zillow, Redfin or an MLS export). Every deal\'s ARV gets checked against these, by zip. Mark flips and redone houses <b>Renovated</b>; that\'s what sets the ARV. Saved in the <b>Owner Comps</b> tab.</p>';
    if (COMPS.error) h += '<p class="err" style="margin-bottom:12px">Couldn\'t open the comps tab: ' + esc(COMPS.error) + "</p>";
    var byZip = {};
    list.forEach(function (c) { if (c.zip && (!c.sold || c.sold >= cut)) (byZip[c.zip] = byZip[c.zip] || []).push(c); });
    var zips = Object.keys(byZip).sort(function (a, b) { return byZip[b].length - byZip[a].length || (a < b ? -1 : 1); });
    if (zips.length) {
      h += '<div class="tbl-wrap"><table><thead><tr><th>Area</th><th>Sales</th><th>Median $/sq ft</th><th>Renovated $/sq ft</th><th>Median price</th><th>Latest sale</th></tr></thead><tbody>' +
        zips.map(function (z) {
          var xs = byZip[z], reno = xs.filter(function (c) { return c.condition === "Renovated"; });
          var latest = xs.map(function (c) { return c.sold; }).filter(Boolean).sort().pop();
          var prices = xs.map(function (c) { return c.price; }).sort(function (a, b) { return a - b; });
          return "<tr><td>" + esc(areaName(z)) + "</td><td>" + xs.length + "</td><td>$" + Math.round(quant(ppsf(xs), 0.5)) + "</td><td>" + (reno.length >= 2 ? "$" + Math.round(quant(ppsf(reno), 0.5)) + ' <span class="m">(' + reno.length + ")</span>" : reno.length ? '<span class="m">1 sale</span>' : "—") + "</td><td>" + money(quant(prices, 0.5)) + "</td><td>" + (latest ? fmtDate(parseDate(latest)) : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>" +
        '<p class="m" style="margin:6px 0 0">Last ' + (COMPS.months || 12) + " months only.</p>";
    } else h += '<p class="empty">No comps yet. Add a few for the zips you buy in.</p>';
    var FL = COMPS.flagged || [];
    if (FL.length) h += '<details class="paste"><summary class="linkbtn">' + FL.length + " sale" + (FL.length > 1 ? "s look" : " looks") + " wrong and " + (FL.length > 1 ? "are" : "is") + " left out of ARVs</summary>" +
      '<div class="tbl-wrap"><table class="comps-t"><thead><tr><th>Address</th><th>Price</th><th>Why</th><th></th></tr></thead><tbody>' +
      FL.map(function (c) { return "<tr><td>" + esc(c.address.split(",")[0]) + "</td><td>" + money(c.price) + "</td><td>" + esc(c.flag) + '</td><td><button type="button" class="x" data-comp-del="' + c.row + '" aria-label="Delete">×</button></td></tr>'; }).join("") +
      '</tbody></table></div><p class="m">Usually a bulk or portfolio sale logged against one house. Delete the row if you agree.</p></details>';

    h += '<div class="h3">Add a sale</div><form class="fields comp-add" id="compAdd">' +
      '<label class="wide">Address (with zip)<input type="text" name="address" placeholder="1422 Oakland St, Fort Wayne, IN 46808" autocomplete="off"></label>' +
      '<label>Sold price<input type="text" name="price" inputmode="decimal" autocomplete="off"></label>' +
      '<label>Sq ft<input type="text" name="sqft" inputmode="numeric" autocomplete="off"></label>' +
      '<label>Sold date<input type="date" name="sold"></label>' +
      '<label>Beds<input type="text" name="beds" inputmode="numeric" autocomplete="off"></label>' +
      '<label>Baths<input type="text" name="baths" inputmode="decimal" autocomplete="off"></label>' +
      '<label>Condition<select name="condition">' + (COMPS.conditions || ["Renovated", "Average", "As-is"]).map(function (c) { return "<option>" + c + "</option>"; }).join("") + "</select></label>" +
      '<label>&nbsp;<button type="submit" class="act primary" style="justify-content:center">Add comp</button></label></form><p class="m" id="compAddMsg"></p>';

    var D = compDraft || {};
    h += '<details class="paste"' + (D.open ? " open" : "") + '><summary class="linkbtn">Paste several at once</summary>' +
      '<p class="m">Copy rows from a spreadsheet or an MLS export (with its header row) and paste them here. Columns it looks for: address, zip, sold price, sq ft, sold date, beds, baths, condition. No header? Use that order.</p>' +
      '<textarea id="compPaste" rows="5" placeholder="Address\tSold price\tSq ft\tSold date\tCondition">' + esc(D.text || "") + "</textarea>" +
      '<div class="save-bar"><button type="button" class="act" data-comp-read>Read it</button>' + (D.rows && D.rows.length ? '<button type="button" class="act primary" data-comp-save>Save ' + D.rows.length + " comp" + (D.rows.length > 1 ? "s" : "") + "</button>" : "") + '<span class="m">' + esc(D.msg || "") + "</span></div>";
    if (D.rows && D.rows.length) h += '<div class="tbl-wrap"><table class="comps-t"><thead><tr><th>Address</th><th>Zip</th><th>Price</th><th>Sq ft</th><th>Sold</th><th>Condition</th></tr></thead><tbody>' +
      D.rows.slice(0, 50).map(function (r) { return "<tr><td>" + esc(r.address) + "</td><td>" + esc(r.zip || "—") + "</td><td>" + money(r.price) + "</td><td>" + r.sqft.toLocaleString("en-US") + "</td><td>" + esc(r.sold || "—") + "</td><td>" + esc(r.condition) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    h += "</details>";

    if (list.length) h += '<details class="paste"><summary class="linkbtn">All comps (' + list.length + ")</summary>" +
      '<div class="tbl-wrap"><table class="comps-t"><thead><tr><th>Address</th><th>Zip</th><th>Sold</th><th>Price</th><th>Sq ft</th><th>$/sq ft</th><th>Condition</th><th></th></tr></thead><tbody>' +
      list.slice().sort(function (a, b) { return a.sold < b.sold ? 1 : -1; }).map(function (c) {
        return '<tr class="' + (c.sold && c.sold < cut ? "old" : "") + '"><td>' + esc(c.address.split(",")[0]) + "</td><td>" + esc(c.zip || "—") + "</td><td>" + esc(c.sold || "—") + "</td><td>" + money(c.price) + "</td><td>" + c.sqft.toLocaleString("en-US") + "</td><td>$" + Math.round(c.price / c.sqft) + "</td><td>" + esc(c.condition || "—") + '</td><td><button type="button" class="x" data-comp-del="' + c.row + '" aria-label="Delete">×</button></td></tr>';
      }).join("") + "</tbody></table></div></details>";
    return h + "</section>";
  }
  function drawComps() { var el = $("compsCard"); if (el) el.outerHTML = compsCard(); }

  // ---------- On the market: listed homes that have sat, priced against our own comps ----------
  // Loaded only when the Deals tab opens, so it never slows the rest of the dashboard.
  var MARKET = { data: null, loading: "", err: "", all: false };
  function loadMarket(scan) {
    if (MARKET.loading) return;
    MARKET.loading = scan ? "scan" : "load"; MARKET.err = ""; drawMarket();
    var run = FundAPI.run.withSuccessHandler(function (r) { MARKET.loading = ""; MARKET.data = r; drawMarket(); })
      .withFailureHandler(function (err) { MARKET.loading = ""; MARKET.err = errText(err); drawMarket(); });
    if (scan) run.scanMarketNow(); else run.getMarket();
  }
  function openMarket() { if (!MARKET.data && !MARKET.loading && !MARKET.err) loadMarket(false); }
  function drawMarket() { var el = $("marketCard"); if (el) el.outerHTML = marketCard(); }
  // How far under asking our max offer sits (0.2 = needs 20% off). null when there's no read.
  var VERDICT_ORDER = { Offer: 0, Watch: 1, "Sheriff sale": 2, Pass: 3 };
  // What a home is judged at: the likely winning bid for a sheriff sale, else the asking price.
  function mkPrice(m) { return m.likelyBid || m.price; }
  function marketSort(rows) {
    var working = function (m) { return m.stage && m.stage !== "New" ? 0 : 1; };
    return rows.slice().sort(function (a, b) {
      var A = a.read || {}, B = b.read || {};
      return working(a) - working(b) || (VERDICT_ORDER[A.verdict] - VERDICT_ORDER[B.verdict]) ||
        ((A.gap == null ? 9 : A.gap) - (B.gap == null ? 9 : B.gap)) || ((B.motivation || {}).score - (A.motivation || {}).score);
    });
  }
  function shortDate(s) { var d = parseDate(s); return d ? d.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : s; }
  function marketRow(m) {
    var r = m.read || {}, mo = r.motivation || {}, street = m.address.split(",")[0];
    var listing = m.url || "https://www.zillow.com/homes/" + encodeURIComponent(m.address.replace(/[,#]/g, " ").replace(/\s+/g, "-")) + "_rb/";
    var pill = { Offer: "pos", Watch: "mid", Pass: "plain", "Sheriff sale": "prog" }[r.verdict] || "plain";
    var area = (COMPS.areaNames || {})[m.zip];
    var facts = [m.source === "Sheriff sale" ? "opening bid " + money(m.price) + (m.likelyBid ? ", likely " + money(m.likelyBid) : "") : money(m.price), m.beds != null ? m.beds + " bd / " + (m.baths != null ? m.baths : "?") + " ba" : "", m.sqft ? m.sqft.toLocaleString("en-US") + " sq ft" : "", m.type !== "Single Family" ? "multi-unit" : "", area || ""].filter(Boolean);
    var f = r.flip, re = r.rental;
    var flipBox = '<div class="mk-read-box' + (r.fit === "flip" ? " fit" : "") + '"><span class="l">Flip' + (r.fit === "flip" ? " · fits" : "") + "</span>" +
      (f ? "<b>" + (f.max > 0 ? "Works up to " + money(f.max) : "Doesn't work") + (f.solid === false && f.max > 0 ? ' <span class="pill plain">rough</span>' : "") + '</b><span class="m">ARV ' + money(f.arv) + " (" + f.compN + " comp" + (f.compN === 1 ? "" : "s") + (f.compN < 3 ? ", thin" : "") + "), " + f.tier.toLowerCase() + " rehab " + money(f.rehab) + (f.multi ? "; single-family comps, so a rough guess for a multi-unit" : "") + "</span>"
        : '<span class="m">' + (!m.sqft ? "No size listed" : "No comps in " + esc(m.zip)) + "</span>") + "</div>";
    var rentBox = '<div class="mk-read-box' + (r.fit === "rental" ? " fit" : "") + '"><span class="l">Rental' + (r.fit === "rental" ? " · fits" : "") + "</span>" +
      (re ? "<b>" + (re.max > 0 ? "Works up to " + money(re.max) : "Doesn't work") + '</b><span class="m">Rent ~' + money(re.rent) + "/mo (" + esc(re.basis) + "). Tax " + taxNote(m.assessed) + ". " + (m.likelyBid ? "At the likely bid: " : "At asking: ") + (re.cashFlow >= 0 ? money(re.cashFlow) : "−" + money(-re.cashFlow)) + "/mo cash flow, rent-to-price " + (re.ratio ? (re.ratio * 100).toFixed(2) + "%" : "—") + "</span>"
        : '<span class="m">No rents on file to compare</span>') + "</div>";
    var hist = (r.events || []).slice().reverse().map(function (e) { return "<li>" + esc(shortDate(e.date)) + " · " + esc(e.kind.replace(/^./, function (c) { return c.toUpperCase(); })) + (e.price ? " " + money(e.price) : "") + "</li>"; }).join("");
    return '<div class="mk"><div class="mk-top"><a href="' + esc(listing) + '" target="_blank" rel="noopener">' + esc(street) + ' <span class="mk-zip">' + esc(m.zip) + '</span></a><span class="mk-top-r">' + mkStar(m) + '<span class="pill ' + pill + '">' + esc(r.verdict || "Watch") + "</span></span></div>" + (MKV.compact ? '<button type="button" class="linkbtn mk-less" data-mk-open="' + esc(m.id) + '">Show less</button>' : "") +
      '<p class="m">' + esc(facts.join(" · ")) + "</p>" +
      (mo.why && mo.why.length ? '<p class="mk-mot"><b>' + esc(mo.level) + " motivation.</b> " + esc(mo.why.join(" · ")) + "</p>" : '<p class="mk-mot"><b>Low motivation.</b> Little sign the seller is pressed.</p>') +
      econGlance(m) + '<div class="mk-reads">' + flipBox + rentBox + "</div>" +
      (r.open ? '<p class="mk-offer">Open <b>' + money(r.open) + "</b> · walk away <b>" + money(r.walk) + "</b>" + (r.walk >= m.price && !m.likelyBid ? ' <span class="m">(asking)</span>' : "") + "</p>" : "") +
      '<p class="m">' + esc(r.reason || "") + "</p>" +
      ((hist || m.remarks) ? '<details class="paste"><summary class="linkbtn">Listing and price history</summary>' + (m.remarks ? '<p class="mk-notes">' + esc(m.remarks) + "</p>" : "") + (hist ? '<ul class="mk-hist">' + hist + "</ul>" : "") +
        (m.agent ? '<p class="m">Agent: ' + esc(m.agent) + (m.agentPhone ? " " + esc(m.agentPhone) : "") + "</p>" : "") + "</details>" : "") +
      (m.notes ? '<p class="mk-notes">' + esc(m.notes) + "</p>" : "") +
      '<details class="paste mk-edit"><summary class="linkbtn">' + (m.stage !== "New" ? esc(m.stage) + " · " : "") + 'Notes and stage</summary><textarea rows="3" maxlength="2000" aria-label="Notes">' + esc(m.notes) + '</textarea><div class="save-bar"><input data-mk-assessed type="text" inputmode="numeric" placeholder="Assessed value" aria-label="Assessed value" value="' + (m.assessed ? m.assessed.toLocaleString("en-US") : "") + '"><select aria-label="Stage">' +
        ((MARKET.data || {}).stages || ["New"]).map(function (x) { return "<option" + (x === m.stage ? " selected" : "") + ">" + x + "</option>"; }).join("") + '</select><button type="button" class="act" data-market-save="' + esc(m.id) + '">Save</button></div></details>' +
      '<div class="mk-acts"><a class="act primary" href="' + esc(listing) + '" target="_blank" rel="noopener">View listing</a>' + (m.dealId ? '<span class="pill prog">Bid requested</span>' : '<button type="button" class="act" data-market-deal="' + esc(m.id) + '">Get David\'s bid</button>') +
      (m.agentPhone ? '<a class="act" href="tel:' + esc(m.agentPhone.replace(/[^\d+]/g, "")) + '">Call ' + esc((m.agent || "agent").split(" ")[0]) + "</a>" : "") +
      '<button type="button" class="linkbtn" data-mk-cmp="' + esc(m.id) + '" aria-pressed="' + (MK_CMP.indexOf(m.id) >= 0) + '">' + (MK_CMP.indexOf(m.id) >= 0 ? "✓ Comparing" : "Compare") + "</button>" +
      (m.dealId ? "" : '<button type="button" class="linkbtn" data-market-pass="' + esc(m.id) + '">Pass</button>') + "</div></div>";
  }
  // ---- Deal economics (tap a listing). Same math as the server's "works up to" numbers; defaults come from CONFIG. ----
  var ECON_KEY = "fundEcon2"; // was fundEcon; its saved 30-year term is dropped now that our loans are 20-year
  try { if (!localStorage.getItem(ECON_KEY) && localStorage.getItem("fundEcon")) { var _old = JSON.parse(localStorage.getItem("fundEcon")) || {}; delete _old.years; localStorage.setItem(ECON_KEY, JSON.stringify(_old)); } } catch (e) {}
  function econPrefs() {
    var M = MARKET.data || {}, R = M.rental || {}, F = M.flip || {}, p = {};
    try { p = JSON.parse(localStorage.getItem(ECON_KEY)) || {}; } catch (e) {}
    var pick = function (k, d) { return p[k] != null && isFinite(p[k]) ? p[k] : d; };
    return { rate: pick("rate", R.RATE), down: pick("down", R.DOWN), years: pick("years", R.YEARS), minProfit: pick("minProfit", F.MIN_PROFIT), minCash: pick("minCash", R.MIN_CASH_FLOW) };
  }
  function pmt(loan, rate, years) { var r = rate / 12, n = years * 12; return !loan || !n ? 0 : r ? loan * r / (1 - Math.pow(1 + r, -n)) : loan / n; }
  // x: price, taxBase (assessed value, else asking), arv, rehab, minProfit. R = CONFIG.RENTAL (tax, insurance), F = CONFIG.FLIP.
  function flipCalc(x, R, F) {
    var o = { closing: x.price * F.BUY_CLOSING, hold: F.HOLD_MONTHS * (x.taxBase * R.TAX_RATE / 12 + R.INSURANCE + F.UTILITIES), sell: x.arv * F.SELL };
    o.cashIn = x.price + o.closing + x.rehab + o.hold;
    o.profit = x.arv - o.cashIn - o.sell;
    o.roi = o.profit / o.cashIn; o.pctArv = o.profit / x.arv;
    o.status = o.profit >= x.minProfit ? "Works" : o.profit >= x.minProfit / 2 ? "Close" : "Doesn't work";
    return o;
  }
  // x: price, down (share), rate, years, rent, rehab, units, minCash (per door).
  function rentCalc(x, R, F) {
    var o = { down: x.price * x.down, tax: x.taxBase * R.TAX_RATE / 12, ins: R.INSURANCE, reserves: x.rent * R.RESERVES, capex: x.rent * (R.CAPEX || 0) };
    o.loan = x.price - o.down; o.pi = pmt(o.loan, x.rate, x.years);
    o.noi = x.rent - o.tax - o.ins - o.reserves - o.capex; o.cashFlow = o.noi - o.pi;
    o.closing = x.price * F.BUY_CLOSING; o.cashIn = o.down + o.closing + x.rehab;
    o.coc = o.cashIn ? o.cashFlow * 12 / o.cashIn : null; o.cap = o.noi * 12 / (x.price + x.rehab); o.dscr = o.pi ? o.noi / o.pi : null;
    o.status = o.cashFlow >= x.minCash * x.units ? "Works" : o.cashFlow >= 0 ? "Close" : "Doesn't work";
    return o;
  }
  var ECON_PILL = { Works: "pos", Close: "mid", "Doesn't work": "neg" };
  function startPrice(m) { var r = m.read || {}; return Math.min(r.open || mkPrice(m), mkPrice(m)); }
  function econInputs(m, kind, price, P, tier, rent) {
    var r = m.read || {}, M = MARKET.data || {}, taxBase = m.assessed || mkPrice(m);
    if (kind === "flip") return { price: price, taxBase: taxBase, arv: r.flip.arv, rehab: Math.round(m.sqft * ((M.rehabRates || {})[tier || r.flip.tier] || 0)), minProfit: P.minProfit };
    return { price: price, taxBase: taxBase, down: P.down, rate: P.rate, years: P.years, rent: rent != null ? rent : r.rental.rent, rehab: r.rental.rehab, units: r.rental.units || 1, minCash: P.minCash };
  }
  // Headline for a card: the best fit at the opening offer, judged against the targets.
  function econGlance(m) {
    var n = mkNums(m), o = n.fit === "flip" ? n.flip : n.rent;
    if (!o) return "";
    var head = n.fit === "flip" ? "Flip profit " + money(Math.round(o.profit)) + " · " + Math.round(o.roi * 100) + "% ROI" : "Cash flow " + money(Math.round(o.cashFlow)) + "/mo · " + (o.coc * 100).toFixed(1) + "% cash-on-cash";
    var other = n.fit === "flip" ? (n.rent ? "Rental " + money(Math.round(n.rent.cashFlow)) + "/mo" : "") : (n.flip ? "Flip " + money(Math.round(n.flip.profit)) + " profit" : "");
    return '<button type="button" class="mk-glance" data-market-econ="' + esc(m.id) + '"><span><b>' + head + '</b><span class="m">at ' + money(n.price) + (other ? " · " + other : "") + " · tap for the numbers</span></span>" +
      '<span class="pill ' + ECON_PILL[o.status] + '">' + o.status + "</span></button>";
  }
  var pctd = function (v, d) { return v == null || !isFinite(v) ? "—" : (v * 100).toFixed(d == null ? 1 : d) + "%"; };
  var line = function (l, v, cls) { return '<div class="econ-l' + (cls ? " " + cls : "") + '"><span>' + l + "</span><b>" + v + "</b></div>"; };
  function econOpen(m, kind) {
    var dl = $("econDlg");
    if (!dl) { dl = document.createElement("dialog"); dl.id = "econDlg"; dl.className = "pdlg"; dl.setAttribute("aria-label", "Deal numbers"); document.body.appendChild(dl); dl.addEventListener("close", drawMarket); } // cards pick up new defaults
    var r = m.read || {}, P = econPrefs(), M = MARKET.data || {};
    kind = kind || r.fit || (r.rental ? "rental" : "flip");
    var num = function (name, val, label, step) { return "<label>" + label + '<input name="' + name + '" type="number" inputmode="decimal" step="' + (step || "any") + '" value="' + val + '"></label>'; };
    var tiers = Object.keys(M.rehabRates || {}), tier = r.flip ? r.flip.tier : r.cond === "rough" ? "Heavy" : r.cond === "updated" ? "Light" : "Medium";
    dl.innerHTML = '<form method="dialog" class="econ" data-econ-id="' + esc(m.id) + '">' +
      '<div class="econ-head"><div><h2>' + esc(m.address.split(",")[0]) + ' <span class="mk-zip">' + esc(m.zip) + '</span></h2><p class="sub">' + (m.source === "Sheriff sale" ? "Opening bid " : "Asking ") + money(m.price) + (r.open ? " · open " + money(r.open) + " · walk away " + money(r.walk) : "") + '</p></div><button type="button" class="linkbtn" data-close-dlg>Done</button></div>' +
      '<div class="seg" role="group" aria-label="Flip or rental">' + ["flip", "rental"].map(function (k) { return '<button type="button" data-econ-tab="' + k + '" aria-pressed="' + (k === kind) + '"' + (k === "flip" || r[k] ? "" : " disabled") + ">" + (k === "flip" ? "Flip" : "Rental") + "</button>"; }).join("") + "</div>" +
      num("price", startPrice(m), "Purchase price", 500) + '<p class="m econ-cap" hidden>Capped at ' + (m.likelyBid ? "the likely winning bid." : "asking: never pay more than they ask.") + '</p>' +
      '<div class="econ-pane" data-pane="flip"' + (kind === "flip" ? "" : " hidden") + '><div class="seg" role="group" aria-label="Rehab level">' +
        tiers.map(function (t) { return '<button type="button" data-econ-tier="' + t + '" aria-pressed="' + (t === tier) + '">' + t + "</button>"; }).join("") + "</div>" +
        '<div class="econ-grid">' + num("arv", r.flip ? r.flip.arv : "", "ARV", 1000) + num("rehabF", r.flip ? r.flip.rehab : m.sqft ? Math.round(m.sqft * (M.rehabRates[tier] || 0)) : "", "Rehab $", 500) + '</div><div class="econ-out" data-out="flip"></div></div>' +
      (r.rental ? '<div class="econ-pane" data-pane="rental"' + (kind === "rental" ? "" : " hidden") + '><div class="econ-grid">' +
        num("downPct", +(P.down * 100).toFixed(2), "Down %") + num("downAmt", "", "Down $", 500) + num("rate", +(P.rate * 100).toFixed(3), "Rate %", 0.125) + num("years", P.years, "Term (years)", 1) +
        num("rent", r.rental.rent, "Rent /mo" + ((r.rental.units || 1) > 1 ? " (all units)" : ""), 25) + num("rehabR", r.rental.rehab, "Rehab to rent-ready $", 500) + '</div><div class="econ-out" data-out="rental"></div></div>' : "") +
      '<details class="paste"><summary class="linkbtn">Targets</summary><div class="econ-grid">' + num("minProfit", P.minProfit, "Flip profit at least", 1000) + num("minCash", P.minCash, "Cash flow per door at least", 25) + "</div></details>" +
      '<p class="m">Rate, down payment, term and targets are remembered on this phone. Tax ' + pctd(M.rental.TAX_RATE, 2) + " of assessed value a year (" + taxNote(m.assessed) + "), insurance " + money(M.rental.INSURANCE) + "/mo, " + pctd(M.rental.RESERVES, 1) + " of rent held for vacancy and repairs" + (M.rental.RESERVES_FROM ? " (your " + M.rental.RESERVES_FROM.from + " average)" : "") + ", " + pctd(M.flip.BUY_CLOSING, 0) + " to buy, " + pctd(M.flip.SELL, 0) + " to sell, " + M.flip.HOLD_MONTHS + " months held.</p></form>";
    econDraw(dl, m, "price");
    dl.showModal();
  }
  function econDraw(dl, m, changed) {
    var f = dl.querySelector("form"), M = MARKET.data, r = m.read || {}, v = function (n) { var e = f.elements[n]; return e && e.value !== "" ? parseFloat(e.value) : NaN; };
    var price = v("price"), capped = price > mkPrice(m);
    if (!(price > 0)) price = startPrice(m);
    price = Math.min(price, mkPrice(m));
    f.querySelector(".econ-cap").hidden = !capped;
    var P = econPrefs();
    ["minProfit", "minCash"].forEach(function (k) { if (isFinite(v(k))) P[k] = v(k); });
    if (r.rental) {
      if (changed === "downAmt" && isFinite(v("downAmt"))) f.elements.downPct.value = +(v("downAmt") / price * 100).toFixed(2);
      if (isFinite(v("downPct"))) P.down = Math.min(1, Math.max(0, v("downPct") / 100));
      if (isFinite(v("rate"))) P.rate = Math.max(0, v("rate") / 100);
      if (v("years") > 0) P.years = v("years");
      if (changed !== "downAmt") f.elements.downAmt.value = Math.round(price * P.down);
    }
    if (/^(downPct|downAmt|rate|years|minProfit|minCash)$/.test(changed || "")) try { localStorage.setItem(ECON_KEY, JSON.stringify({ rate: P.rate, down: P.down, years: P.years, minProfit: P.minProfit, minCash: P.minCash })); } catch (e) {}
    var tb = f.querySelector("[data-econ-tier][aria-pressed=true]"), tierName = tb ? tb.getAttribute("data-econ-tier") : "";
    if (changed === "tier" && m.sqft) f.elements.rehabF.value = Math.round(m.sqft * ((M.rehabRates || {})[tierName] || 0));
    var arv = v("arv"), out = f.querySelector('[data-out="flip"]');
    if (!(arv > 0)) out.innerHTML = '<p class="m">' + (r.flip ? "" : "No comps to price this one yet. ") + "Enter an ARV to see the flip.</p>";
    else {
      var x = { price: price, taxBase: m.assessed || mkPrice(m), arv: arv, rehab: isFinite(v("rehabF")) ? v("rehabF") : 0, minProfit: P.minProfit }, o = flipCalc(x, M.rental, M.flip);
      var arvNote = !r.flip ? "your number" : arv !== r.flip.arv ? "yours; comps say " + money(r.flip.arv) : r.flip.compN + " comp" + (r.flip.compN === 1 ? "" : "s") + (r.flip.solid ? "" : ", rough") + (r.flip.multi ? ", single-family sales" : "");
      out.innerHTML = line("Purchase price", money(price)) + line("Closing to buy", money(Math.round(o.closing))) + line("Rehab (" + tierName.toLowerCase() + (m.sqft ? ", " + m.sqft.toLocaleString("en-US") + " sq ft" : "") + ")", money(Math.round(x.rehab))) +
        line("Holding (" + M.flip.HOLD_MONTHS + " mo tax, insurance, utilities)", money(Math.round(o.hold))) + line("Selling costs", money(Math.round(o.sell))) + line("ARV (" + arvNote + ")", money(arv)) +
        line("Net profit", money(Math.round(o.profit)), "tot") + line("ROI on " + money(Math.round(o.cashIn)) + " cash in", pctd(o.roi)) + line("Profit, share of ARV", pctd(o.pctArv)) +
        '<p class="econ-verdict"><span class="pill ' + ECON_PILL[o.status] + '">' + o.status + "</span> target " + money(x.minProfit) + " profit</p>";
    }
    if (r.rental) {
      var y = econInputs(m, "rental", price, P, null, isFinite(v("rent")) ? v("rent") : null);
      if (isFinite(v("rehabR"))) y.rehab = v("rehabR");
      var q = rentCalc(y, M.rental, M.flip);
      f.querySelector('[data-out="rental"]').innerHTML = line("Purchase price", money(price)) + line("Down payment (" + pctd(P.down, 0) + ")", money(Math.round(q.down))) + line("Loan", money(Math.round(q.loan))) +
        line("Rent", money(y.rent)) + line("Loan payment (P&amp;I, " + pctd(P.rate, 2) + ", " + P.years + " yr)", "−" + money(q.pi, true)) + line("Property tax", "−" + money(Math.round(q.tax))) + line("Insurance", "−" + money(q.ins)) +
        line("Reserves: vacancy and repairs (" + pctd(M.rental.RESERVES, 1) + ")", "−" + money(Math.round(q.reserves))) + (q.capex ? line("Replacements: roof, furnace (" + pctd(M.rental.CAPEX, 0) + ")", "−" + money(Math.round(q.capex))) : "") + line("Cash flow /mo", money(Math.round(q.cashFlow)), "tot") +
        line("Cash in (down, " + pctd(M.flip.BUY_CLOSING, 0) + " closing, " + money(y.rehab) + " rehab)", money(Math.round(q.cashIn))) + line("Cash-on-cash", pctd(q.coc)) + line("Cap rate", pctd(q.cap)) + line("DSCR", q.dscr == null ? "—" : q.dscr.toFixed(2)) +
        '<p class="econ-verdict"><span class="pill ' + ECON_PILL[q.status] + '">' + q.status + "</span> target " + money(y.minCash * y.units) + "/mo" + (y.units > 1 ? " (" + y.units + " doors)" : "") + "</p>";
    }
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-market-econ], [data-econ-tab], [data-econ-tier]");
    if (!t) return;
    var dl = $("econDlg"), id = t.getAttribute("data-market-econ") || (t.closest("form") || { getAttribute: function () {} }).getAttribute("data-econ-id");
    var m = ((MARKET.data || {}).rows || []).filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    if (t.hasAttribute("data-market-econ")) { econOpen(m); return; }
    var attr = t.hasAttribute("data-econ-tab") ? "data-econ-tab" : "data-econ-tier";
    t.parentNode.querySelectorAll("[" + attr + "]").forEach(function (b) { b.setAttribute("aria-pressed", String(b === t)); });
    if (attr === "data-econ-tab") dl.querySelectorAll(".econ-pane").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== t.getAttribute("data-econ-tab"); });
    econDraw(dl, m, attr === "data-econ-tier" ? "tier" : "");
  });
  document.addEventListener("input", function (e) {
    var f = e.target.closest && e.target.closest("form.econ");
    if (!f) return;
    var m = ((MARKET.data || {}).rows || []).filter(function (x) { return x.id === f.getAttribute("data-econ-id"); })[0];
    if (m) econDraw(f.closest("dialog"), m, e.target.name);
  });
  // ---- List tools: sort, filter, stars, list view, compare. View choices are remembered on this phone; stars live in the sheet. ----
  var MKV_KEY = "fundMarketView";
  var MKV = (function () {
    var d = { sort: "best", verdict: [], zips: [], pmin: "", pmax: "", fit: "", works: [], compact: false };
    try { var p = JSON.parse(localStorage.getItem(MKV_KEY)) || {}; Object.keys(d).forEach(function (k) { if (p[k] != null && typeof p[k] === typeof d[k]) d[k] = p[k]; }); } catch (e) {}
    return d;
  })();
  var MK_OPEN = {}, MK_CMP = [], MK_FOPEN = false;
  function mkvSave() { try { localStorage.setItem(MKV_KEY, JSON.stringify(MKV)); } catch (e) {} }
  // A home's numbers at the opening offer: the same math as the economics screen, with today's saved rate and targets.
  function mkNums(m) {
    var r = m.read || {}, M = MARKET.data || {}, P = econPrefs(), price = startPrice(m);
    var ok = M.flip && M.rental;
    var flip = ok && r.flip ? flipCalc(econInputs(m, "flip", price, P), M.rental, M.flip) : null;
    var rent = ok && r.rental ? rentCalc(econInputs(m, "rental", price, P), M.rental, M.flip) : null;
    var fit = r.fit || (rent ? "rental" : flip ? "flip" : "");
    var best = fit === "flip" ? flip : rent, first = r.firstPrice || m.price;
    return { price: price, flip: flip, rent: rent, fit: fit, status: best ? best.status : "", cut: first > m.price ? (first - m.price) / first : 0 };
  }
  var MK_SORTS = [["best", "Best deal"], ["priceAsc", "Price, low first"], ["priceDesc", "Price, high first"], ["zip", "Zip"], ["dom", "Days on market"], ["cut", "Biggest price cut"],
    ["motivation", "Seller motivation"], ["flip", "Flip profit"], ["rental", "Rental cash flow"]];
  function mkSort(rows) {
    var by = MKV.sort, best = marketSort(rows), rank = {};
    best.forEach(function (m, i) { rank[m.id] = i; });
    if (by === "best") return best;
    var N = {}; rows.forEach(function (m) { N[m.id] = mkNums(m); });
    var key = {
      priceAsc: function (m) { return m.price; }, priceDesc: function (m) { return -m.price; }, zip: function (m) { return +m.zip; },
      dom: function (m) { return -(m.dom || 0); }, cut: function (m) { return -N[m.id].cut; }, motivation: function (m) { return -((m.read || {}).motivation || {}).score || 0; },
      flip: function (m) { var f = N[m.id].flip; return f ? -f.profit : Infinity; }, rental: function (m) { var q = N[m.id].rent; return q ? -q.cashFlow : Infinity; },
    }[by] || function () { return 0; };
    return rows.slice().sort(function (a, b) { return (key(a) - key(b)) || (rank[a.id] - rank[b.id]); });
  }
  function mkFilterCount() { return MKV.verdict.length + MKV.zips.length + MKV.works.length + (MKV.fit ? 1 : 0) + (MKV.pmin !== "" ? 1 : 0) + (MKV.pmax !== "" ? 1 : 0); }
  function mkPass(m) {
    var r = m.read || {}, n = null, lo = parseFloat(MKV.pmin), hi = parseFloat(MKV.pmax);
    if (MKV.verdict.length && MKV.verdict.indexOf(r.verdict || "Watch") < 0) return false;
    if (MKV.zips.length && MKV.zips.indexOf(m.zip) < 0) return false;
    if (isFinite(lo) && m.price < lo) return false;
    if (isFinite(hi) && m.price > hi) return false;
    if (MKV.fit || MKV.works.length) n = mkNums(m);
    if (MKV.fit && !(MKV.fit === "flip" ? n.flip : n.rent)) return false;
    if (MKV.works.length) { var st = MKV.fit ? (MKV.fit === "flip" ? n.flip : n.rent).status : n.status; if (MKV.works.indexOf(st) < 0) return false; }
    return true;
  }
  function mkStar(m) { return '<button type="button" class="mk-star" data-market-star="' + esc(m.id) + '" aria-pressed="' + !!m.star + '" aria-label="' + (m.star ? "Unstar" : "Star") + " " + esc(m.address.split(",")[0]) + '">' + (m.star ? "★" : "☆") + "</button>"; }
  function mkCompact(m) {
    if (MK_OPEN[m.id]) return marketRow(m);
    var r = m.read || {}, n = mkNums(m), o = n.fit === "flip" ? n.flip : n.rent;
    var head = !o ? "No read" : n.fit === "flip" ? "Flip " + short(o.profit) : short(o.cashFlow) + "/mo";
    return '<div class="mk-row">' + mkStar(m) + '<button type="button" class="mk-row-main" data-mk-open="' + esc(m.id) + '"><b>' + esc(m.address.split(",")[0]) + ' <span class="mk-zip">' + esc(m.zip) + "</span></b>" +
      '<span class="m">' + short(m.price) + " · " + (o ? '<i class="dot ' + ECON_PILL[o.status] + '"></i>' : "") + esc(head) + (m.dom ? " · " + m.dom + "d" : "") + "</span></button>" +
      '<span class="pill ' + ({ Offer: "pos", Watch: "mid", Pass: "plain", "Sheriff sale": "prog" }[r.verdict] || "plain") + '">' + esc(r.verdict || "Watch") + "</span></div>";
  }
  function mkList(all, box) {
    var chip = function (group, v, label) { var on = group === "fit" ? MKV.fit === v : MKV[group].indexOf(v) >= 0; return '<button type="button" class="fchip" data-mkv-chip="' + group + '" data-v="' + esc(v) + '" aria-pressed="' + on + '">' + esc(label || v) + "</button>"; };
    var nf = mkFilterCount(), rows = mkSort(all.filter(mkPass));
    var picks = rows.filter(function (m) { return m.star; }), rest = rows.filter(function (m) { return !m.star; });
    var show = MARKET.all ? rest : rest.slice(0, 10), draw = MKV.compact ? mkCompact : marketRow;
    var count = { Offer: 0, Watch: 0, Pass: 0, "Sheriff sale": 0 }; rows.forEach(function (m) { count[(m.read || {}).verdict || "Watch"]++; });
    var h = '<div class="mk-tools"><label class="mk-sort"><select data-mkv="sort" aria-label="Sort homes">' + MK_SORTS.map(function (o) { return '<option value="' + o[0] + '"' + (MKV.sort === o[0] ? " selected" : "") + ">↕ " + o[1] + "</option>"; }).join("") + "</select></label>" +
      '<div class="seg" role="group" aria-label="View"><button type="button" data-mkv-view="cards" aria-pressed="' + !MKV.compact + '">Cards</button><button type="button" data-mkv-view="list" aria-pressed="' + MKV.compact + '">List</button></div></div>' +
      '<details class="mk-filter"' + (MK_FOPEN ? " open" : "") + '><summary><span class="act">Filters' + (nf ? " · " + nf : "") + "</span></summary>" +
      '<div class="mk-fgroup"><span class="l">Verdict</span>' + ["Offer", "Watch", "Pass", "Sheriff sale"].map(function (v) { return chip("verdict", v); }).join("") + "</div>" +
      '<div class="mk-fgroup"><span class="l">Works at the open</span>' + chip("works", "Works") + chip("works", "Close") + chip("works", "Doesn't work") + "</div>" +
      '<div class="mk-fgroup"><span class="l">Fit</span>' + chip("fit", "flip", "Flip") + chip("fit", "rental", "Rental") + "</div>" +
      '<div class="mk-fgroup"><span class="l">Price</span><input data-mkv="pmin" type="number" inputmode="numeric" step="5000" placeholder="Min" value="' + esc(MKV.pmin) + '" aria-label="Lowest price"><span class="m">to</span><input data-mkv="pmax" type="number" inputmode="numeric" step="5000" placeholder="Max" value="' + esc(MKV.pmax) + '" aria-label="Highest price"></div>' +
      '<div class="mk-fgroup"><span class="l">Zip</span>' + (box.ZIPS || []).map(function (z) { return chip("zips", z, z + ((COMPS.areaNames || {})[z] ? " " + COMPS.areaNames[z] : "")); }).join("") + "</div></details>";
    h += '<p class="mk-sum">' + (nf ? "<b>" + rows.length + " of " + all.length + "</b> · " : "") + count.Offer + " offer · " + count.Watch + " watch · " + count.Pass + " pass" + (count["Sheriff sale"] ? " · " + count["Sheriff sale"] + " sheriff sale" : "") + (nf ? ' <button type="button" class="linkbtn" data-mkv-clear>Clear filters</button>' : "") + "</p>";
    if (!rows.length) return h + '<p class="empty">Nothing matches these filters.</p>';
    if (picks.length) h += '<h3 class="mk-group">★ My picks <span class="m">' + picks.length + "</span></h3>" + '<div class="mk-list' + (MKV.compact ? " compact" : "") + '">' + picks.map(draw).join("") + "</div>" + (rest.length ? '<h3 class="mk-group">' + (MKV.sort === "best" ? "Top deals" : "Everything else") + "</h3>" : "");
    h += '<div class="mk-list' + (MKV.compact ? " compact" : "") + '">' + show.map(draw).join("") + "</div>";
    if (rest.length > show.length) h += '<button type="button" class="linkbtn" data-market-all>Show all ' + rest.length + "</button>";
    if (MK_CMP.length) h += '<div class="mk-cmpbar"><span>' + MK_CMP.length + " picked</span>" + (MK_CMP.length > 1 ? '<button type="button" class="act primary" data-mk-compare>Compare ' + MK_CMP.length + "</button>" : '<span class="m">pick 1–2 more</span>') + '<button type="button" class="linkbtn" data-mk-cmp-clear>Clear</button></div>';
    return h;
  }
  function mkCompare() {
    var M = MARKET.data || {}, homes = MK_CMP.map(function (id) { return (M.rows || []).filter(function (x) { return x.id === id; })[0]; }).filter(Boolean);
    var dl = $("cmpDlg");
    if (!dl) { dl = document.createElement("dialog"); dl.id = "cmpDlg"; dl.className = "pdlg"; dl.setAttribute("aria-label", "Compare homes"); document.body.appendChild(dl); }
    var N = homes.map(mkNums), row = function (label, f) { return "<tr><td>" + label + "</td>" + homes.map(function (m, i) { return "<td>" + f(m, N[i], m.read || {}) + "</td>"; }).join("") + "</tr>"; };
    var cf = function (q) { return q ? money(Math.round(q.cashFlow)) + "/mo" : "—"; };
    dl.innerHTML = '<div class="econ"><div class="econ-head"><div><h2>Compare</h2><p class="sub">Numbers at each opening offer.</p></div><button type="button" class="linkbtn" data-close-dlg>Done</button></div>' +
      '<div class="tbl-wrap"><table class="cmp"><thead><tr><th></th>' + homes.map(function (m) { return "<th>" + esc(m.address.split(",")[0]) + '<br><span class="m">' + esc(m.zip) + "</span></th>"; }).join("") + "</tr></thead><tbody>" +
      row("Verdict", function (m, n, r) { return '<span class="pill ' + ({ Offer: "pos", Watch: "mid", Pass: "plain", "Sheriff sale": "prog" }[r.verdict] || "plain") + '">' + esc(r.verdict || "Watch") + "</span>"; }) +
      row("Asking", function (m) { return money(m.price); }) +
      row("Assessed", function (m) { return m.assessed ? money(m.assessed) : "not checked"; }) +
      row("Open", function (m, n, r) { return r.open ? money(r.open) : "—"; }) +
      row("Walk away", function (m, n, r) { return r.walk ? money(r.walk) : "—"; }) +
      row("ARV", function (m, n, r) { return r.flip ? money(r.flip.arv) : "—"; }) +
      row("Flip profit", function (m, n) { return n.flip ? money(Math.round(n.flip.profit)) + '<br><span class="m">' + Math.round(n.flip.roi * 100) + "% ROI</span>" : "—"; }) +
      row("Rent", function (m, n, r) { return r.rental ? money(r.rental.rent) + "/mo" : "—"; }) +
      row("Cash flow", function (m, n) { return cf(n.rent); }) +
      row("Cash-on-cash", function (m, n) { return n.rent ? pctd(n.rent.coc) : "—"; }) +
      row("Motivation", function (m, n, r) { return esc((r.motivation || {}).level || "Low"); }) +
      row("Days listed", function (m) { return m.dom || "—"; }) +
      row("Price cut", function (m, n) { return n.cut ? pctd(n.cut, 0) : "—"; }) +
      row("Size", function (m) { return (m.beds != null ? m.beds + " bd · " : "") + (m.sqft ? m.sqft.toLocaleString("en-US") + " sq ft" : "—"); }) +
      "</tbody></table></div></div>";
    dl.showModal();
  }
  function mkRedraw() { var y = window.scrollY; drawMarket(); window.scrollTo(0, y); }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-mkv-chip], [data-mkv-view], [data-mkv-clear], [data-market-star], [data-mk-open], [data-mk-cmp], [data-mk-compare], [data-mk-cmp-clear]");
    if (!t) return;
    if (t.hasAttribute("data-mkv-chip")) {
      var g = t.getAttribute("data-mkv-chip"), v = t.getAttribute("data-v");
      if (g === "fit") MKV.fit = MKV.fit === v ? "" : v;
      else { var i = MKV[g].indexOf(v); if (i >= 0) MKV[g].splice(i, 1); else MKV[g].push(v); }
      MK_FOPEN = true; mkvSave(); mkRedraw(); return;
    }
    if (t.hasAttribute("data-mkv-view")) { MKV.compact = t.getAttribute("data-mkv-view") === "list"; MK_OPEN = {}; mkvSave(); mkRedraw(); return; }
    if (t.hasAttribute("data-mkv-clear")) { MKV.verdict = []; MKV.zips = []; MKV.works = []; MKV.fit = ""; MKV.pmin = ""; MKV.pmax = ""; mkvSave(); mkRedraw(); return; }
    if (t.hasAttribute("data-mk-open")) { var oid = t.getAttribute("data-mk-open"); if (MK_OPEN[oid]) delete MK_OPEN[oid]; else MK_OPEN[oid] = 1; mkRedraw(); return; }
    if (t.hasAttribute("data-mk-compare")) { mkCompare(); return; }
    if (t.hasAttribute("data-mk-cmp-clear")) { MK_CMP = []; mkRedraw(); return; }
    var id = t.getAttribute("data-market-star") || t.getAttribute("data-mk-cmp");
    var m = ((MARKET.data || {}).rows || []).filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    if (t.hasAttribute("data-mk-cmp")) {
      var k = MK_CMP.indexOf(id);
      if (k >= 0) MK_CMP.splice(k, 1); else if (MK_CMP.length >= 3) { toast("Compare up to 3 homes."); return; } else MK_CMP.push(id);
      mkRedraw(); return;
    }
    // Star: show it right away, undo if the sheet save fails.
    m.star = !m.star; mkRedraw();
    FundAPI.run.withSuccessHandler(function () {}).withFailureHandler(function (err) { m.star = !m.star; mkRedraw(); toast(errText(err)); }).marketStar(id, m.star);
  });
  document.addEventListener("change", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-mkv");
    if (!k) return;
    MKV[k] = e.target.value; if (k !== "sort") MK_FOPEN = true;
    mkvSave(); mkRedraw();
  });
  document.addEventListener("toggle", function (e) { if (e.target.classList && e.target.classList.contains("mk-filter")) MK_FOPEN = e.target.open; }, true);
  function marketCard() {
    var M = MARKET.data, busy = MARKET.loading;
    var h = '<section class="card" id="marketCard"><div class="mk-head"><h2>On the market</h2><button type="button" class="act" data-market-scan' + (busy ? " disabled" : "") + ">" + (busy === "scan" ? "Scanning…" : "Scan now") + "</button></div>" +
      '<p class="sub">Listed homes in your zips that have sat, read two ways: as a flip (your comps) and as a rental (your own rents). Star the ones you like to pin them on top.</p>';
    if (MARKET.err) h += '<p class="err" style="margin-bottom:12px">' + esc(/timeout|timed out/i.test(MARKET.err) ? "RentCast didn't answer, so no new scan. The homes below are the saved list." : MARKET.err) + "</p>";
    if (!M) return h + (MARKET.err ? "" : '<p class="empty">Loading the list…</p>') + "</section>";
    var rows = M.rows || [], box = M.box || {};
    // Homes can come from a scan or be loaded from Redfin, so show whatever is saved.
    if (!rows.length) h += '<p class="empty">' + (!M.hasKey ? "Nothing saved yet, and Scan now needs your RentCast key." : !M.scan ? "Nothing saved yet. Scan now uses 1 of your " + M.limit + " RentCast lookups for the month." : "Nothing in your buy box right now.") + "</p>";
    else h += mkList(rows, box);
    if (M.scan) h += '<p class="m" style="margin:12px 0 0">Last scan ' + fmtDate(new Date(M.scan.at)) + ": " + M.scan.returned + " listings checked, " + M.scan.fit + " fit. RentCast lookups this month: " + M.used + " of " + M.limit + ".</p>";
    if (box.ZIPS) h += '<p class="m" style="margin:4px 0 0">Buy box: ' + esc(box.ZIPS.join(", ")) + "; " + short(box.PRICE_MIN) + " to " + short(box.PRICE_MAX) + "; " + box.SQFT_MIN + " to " + box.SQFT_MAX.toLocaleString("en-US") + " sq ft; houses and small multi-unit" + (box.MIN_DAYS ? "; listed " + box.MIN_DAYS + "+ days" : "") + ".</p>";
    var zr = M.zipRents || {}, zk = Object.keys(zr).sort();
    if (zk.length) h += '<p class="m" style="margin:4px 0 0">Zip rents (RentCast median, all homes): ' + esc(zk.map(function (z) { return z + " $" + zr[z].all.toLocaleString("en-US"); }).join(", ")) + ".</p>";
    var RL = M.rental;
    if (RL) h += '<p class="m" style="margin:4px 0 0">Rental read: ' + Math.round(RL.DOWN * 100) + "% down at " + (RL.RATE * 100).toFixed(2).replace(/\.?0+$/, "") + "%, tax " + pctd(RL.TAX_RATE, 2) + " of assessed value a year (asking price until you add one), insurance " + money(RL.INSURANCE) + "/mo" + (RL.INSURANCE_FROM ? " (your " + RL.INSURANCE_FROM + " average per home)" : "") + ", " + (RL.RESERVES * 100).toFixed(1).replace(/\.0$/, "") + "% of rent held for vacancy and repairs" + (RL.RESERVES_FROM ? " (your " + RL.RESERVES_FROM.from + " average from the P&Ls)" : "") + (RL.CAPEX ? " plus " + Math.round(RL.CAPEX * 100) + "% for replacements" : "") + "; needs " + money(RL.MIN_CASH_FLOW) + "/mo cash flow per door. Walk-away never goes above asking. Rents from " + (M.ownRents || 0) + " of your homes." +
      (M.flaggedComps ? " " + M.flaggedComps + " comps that look wrong are left out (see Comps)." : "") + "</p>";
    return h + "</section>";
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-market-scan], [data-market-deal], [data-market-pass], [data-market-all], [data-market-save]");
    if (!t) return;
    if (t.hasAttribute("data-market-all")) { MARKET.all = true; drawMarket(); return; }
    if (t.hasAttribute("data-market-scan")) { loadMarket(true); return; }
    var id = t.getAttribute("data-market-deal") || t.getAttribute("data-market-pass") || t.getAttribute("data-market-save");
    var m = ((MARKET.data || {}).rows || []).filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var bad = function (err) { setBusy(t, false); toast(errText(err)); };
    setBusy(t, true);
    if (t.hasAttribute("data-market-save")) {
      var box = t.closest(".mk-edit"), notes = box.querySelector("textarea").value, stage = box.querySelector("select").value, assessed = numIn(box.querySelector("[data-mk-assessed]").value);
      FundAPI.run.withSuccessHandler(function () {
        m.notes = notes; m.stage = stage; toast("Saved.");
        if ((m.assessed || "") === assessed) drawMarket(); else loadMarket(false); // a new assessed value changes the verdict
      }).withFailureHandler(bad).marketSave(id, notes, stage, assessed);
      return;
    }
    if (t.hasAttribute("data-market-deal")) FundAPI.run.withSuccessHandler(function (dealId) { m.dealId = dealId; toast("Sent to the Wholesale pipeline so David can bid."); load(); }).withFailureHandler(bad).marketToDeal(id);
    else FundAPI.run.withSuccessHandler(function () { MARKET.data.rows = MARKET.data.rows.filter(function (x) { return x !== m; }); drawMarket(); }).withFailureHandler(bad).marketPass(id);
  });

  function normDate(s) {
    s = String(s || "").trim();
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
    m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s);
    if (m) { var y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return y + "-" + ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2); }
    var t = Date.parse(s);
    return isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10);
  }
  function condOf(s) {
    s = String(s || "").toLowerCase();
    if (/renovat|rehab|flip|remodel|updated|redone|new (kitchen|bath|roof)|turnkey/.test(s)) return "Renovated";
    if (/as[- ]?is|needs|fixer|tlc|investor|distress|handyman|cash only/.test(s)) return "As-is";
    return "Average";
  }
  function splitRow(line, sep) {
    if (sep === "\t") return line.split("\t").map(function (x) { return x.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"'); });
    var out = [], cur = "", q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function parseComps(text) {
    var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) return { rows: [], msg: "Paste some rows first." };
    var sep = lines.some(function (l) { return l.indexOf("\t") >= 0; }) ? "\t" : ",";
    var first = splitRow(lines[0], sep).map(function (h) { return h.toLowerCase(); });
    var head = first.some(function (h) { return /address|street|price|sq|date|zip|bed/.test(h); }) && !first.some(function (h) { return /^\$?\d[\d,]{4,}$/.test(h); });
    var idx = {};
    if (head) {
      first.forEach(function (h, i) {
        if (idx.address == null && /address|street|location|property/.test(h) && !/city|zip/.test(h)) idx.address = i;
        else if (idx.zip == null && /zip|postal/.test(h)) idx.zip = i;
        else if (idx.city == null && /^city/.test(h)) idx.city = i;
        else if (idx.price == null && /price|sold \$|sale amount|close \$/.test(h) && !/list|orig|ask|sq|ft/.test(h)) idx.price = i;
        else if (idx.sqft == null && /sq|living|gla|finished|size|area/.test(h) && !/lot|acre|\$|price/.test(h)) idx.sqft = i;
        else if (idx.sold == null && /date|sold|closed|close/.test(h)) idx.sold = i;
        else if (idx.beds == null && /bed|^br$/.test(h)) idx.beds = i;
        else if (idx.baths == null && /bath|^ba$/.test(h)) idx.baths = i;
        else if (idx.condition == null && /condition|cond|reno|remarks|notes|comment/.test(h)) idx.condition = i;
      });
      lines = lines.slice(1);
    } else idx = { address: 0, price: 1, sqft: 2, sold: 3, beds: 4, baths: 5, condition: 6 };
    if (idx.address == null || idx.price == null || idx.sqft == null) return { rows: [], msg: "Couldn't find the address, sold price and square feet columns. Add a header row with those names." };
    var rows = [], skipped = 0;
    lines.forEach(function (l) {
      var c = splitRow(l, sep), g = function (k) { return idx[k] == null ? "" : c[idx[k]] || ""; };
      var addr = g("address"), zip = String(g("zip")).replace(/\D/g, "").slice(0, 5);
      if (addr && idx.city != null && g("city") && addr.indexOf(g("city")) < 0) addr += ", " + g("city");
      if (addr && zip && !zipOf(addr)) addr += " " + zip;
      var price = numIn(g("price")), sqft = numIn(g("sqft"));
      if (!addr || !(price > 1000) || !(sqft > 100)) { skipped++; return; }
      rows.push({ address: addr, zip: zip || zipOf(addr), price: price, sqft: sqft, sold: normDate(g("sold")), beds: numIn(g("beds")) || "", baths: numIn(g("baths"), true) || "", condition: condOf(g("condition")), source: "Pasted" });
    });
    var noZip = rows.filter(function (r) { return !r.zip; }).length;
    return { rows: rows, msg: rows.length + " ready" + (skipped ? ", " + skipped + " skipped (no address, price or square feet)" : "") + (noZip ? ". " + noZip + " have no zip and won't count toward an area" : "") + "." };
  }
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    if (t.closest("[data-comp-read]")) {
      var text = $("compPaste").value, r = parseComps(text);
      compDraft = { text: text, rows: r.rows, msg: r.msg, open: true }; drawComps(); return;
    }
    var sv = t.closest("[data-comp-save]");
    if (sv) {
      sv.disabled = true; sv.textContent = "Saving…";
      FundAPI.run.withSuccessHandler(function (res) {
        compDraft = { open: true, msg: res.added + " saved" + (res.duplicates ? ", " + res.duplicates + " already in the tab" : "") + "." }; load();
      }).withFailureHandler(function (err) { sv.disabled = false; sv.textContent = "Save"; window.alert(errText(err)); }).addComps(compDraft.rows);
      return;
    }
    var del = t.closest("[data-comp-del]");
    if (del && window.confirm("Delete this comp?")) { del.disabled = true; FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { del.disabled = false; window.alert(errText(err)); }).deleteComp(+del.getAttribute("data-comp-del")); }
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "compAdd") return;
    e.preventDefault();
    var f = e.target, g = function (n) { return f.elements[n].value.trim(); }, msg = $("compAddMsg");
    var row = { address: g("address"), price: numIn(g("price")), sqft: numIn(g("sqft")), sold: g("sold"), beds: numIn(g("beds")) || "", baths: numIn(g("baths"), true) || "", condition: g("condition") };
    if (!row.address || !(row.price > 1000) || !(row.sqft > 100)) { msg.textContent = "Address, sold price and square feet are needed."; return; }
    if (!zipOf(row.address)) { msg.textContent = "Put the zip on the end of the address so it counts toward an area."; return; }
    var b = f.querySelector("button"); b.disabled = true; b.textContent = "Adding…";
    FundAPI.run.withSuccessHandler(function (res) { compDraft = { msg: "" }; if (!res.added) window.alert("That sale is already in the comps tab."); load(); })
      .withFailureHandler(function (err) { b.disabled = false; b.textContent = "Add comp"; msg.textContent = errText(err); }).addComps([row]);
  });
  // Comps added from a deal: a bare street gets the deal's city and zip, then they save and the deal redraws with them.
  function saveDealComps(card, rows, btn, label) {
    var d = collectDealFull(card), tail = String(d.address || "").split(",").slice(1).join(",").trim(), z = zipOf(d.address);
    var msg = card.querySelector("[data-deal-comp-msg]");
    rows.forEach(function (r) { if (!zipOf(r.address) && tail) r.address = r.address.split(",")[0].trim() + ", " + tail; r.zip = zipOf(r.address) || z; r.source = r.source || "Entered by hand"; });
    btn.disabled = true; btn.textContent = "Saving…";
    FundAPI.run.withSuccessHandler(function (res) {
      openDeal = card.getAttribute("data-deal");
      if (!res.added) window.alert(res.duplicates ? "Already in the comps tab." : "Nothing saved: each comp needs an address, sold price and square feet.");
      load();
    }).withFailureHandler(function (err) { btn.disabled = false; btn.textContent = label; if (msg) msg.textContent = errText(err); }).addComps(rows);
  }
  document.addEventListener("submit", function (e) {
    var f = e.target; if (!f.matches || !f.matches("[data-deal-comp-add]")) return;
    e.preventDefault();
    var g = function (n) { return f.elements[n].value.trim(); }, bb = bedsBathsOf(g("bb"));
    var row = { address: g("address"), price: numIn(g("price")), sqft: numIn(g("sqft")), sold: g("sold"), beds: bb.beds || "", baths: bb.baths || "", condition: g("condition") };
    if (!row.address || !(row.price > 1000) || !(row.sqft > 100)) { window.alert("Address, sold price and square feet are needed."); return; }
    saveDealComps(f.closest("details.deal"), [row], f.querySelector("button"), "Add comp");
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-deal-comp-save]"); if (!b) return;
    var card = b.closest("details.deal"), box = card.querySelector("[data-deal-comp-paste]"), r = parseComps(box.value);
    if (!r.rows.length) { card.querySelector("[data-deal-comp-msg]").textContent = r.msg; return; }
    saveDealComps(card, r.rows, b, "Save pasted comps");
  });

  // ---------- Expenses: utility bills split to each house by account number ----------
  // ---- Past years: every P&L side by side, operating costs vs. capital spending (loaded when Money opens) ----
  var HIST = { data: null, loading: false, err: "" };
  function loadHist() {
    if (HIST.data || HIST.loading || HIST.err) return;
    HIST.loading = true;
    FundAPI.run.withSuccessHandler(function (r) { HIST.loading = false; HIST.data = r; drawHist(); if (mPending != null) restoreMScroll(); })
      .withFailureHandler(function (err) { HIST.loading = false; HIST.err = errText(err); drawHist(); }).getPnlHistory();
  }
  // A card that folds to its title and one key figure. Open or closed is remembered (FOLDS).
  function fold(id, title, line) {
    return '<details class="card fin fold" data-fold="' + id + '"' + (FOLDS[id] ? " open" : "") + '><summary><span class="fold-h"><h2>' + title + '</h2><span class="fold-sum">' + line + '</span></span><span class="chev" aria-hidden="true"></span></summary><div class="fold-body">';
  }
  function drawHist() { var el = $("histCard"); if (el) el.outerHTML = histCard(); }
  function histCard() {
    var D = HIST.data, ys = D ? (D.years || []).slice().reverse() : [], y0 = ys[0], y1 = ys[1];
    var cf = function (y) { return y.income - y.opexTotal - y.loans; };
    var line = HIST.err ? "Couldn't load" : !D ? "Loading…" : !y0 ? "No P&amp;L found" : y0.year + (y0.months < 12 ? " thru " + MONTHS[y0.months - 1] : "") + ": cash flow " + money(Math.round(cf(y0))) + (y1 ? " · " + y1.year + ": " + money(Math.round(cf(y1))) : "");
    var h = fold("hist", "Year over year", line).replace("<details ", '<details id="histCard" ') + '<p class="sub">Every P&amp;L we have. Operating costs keep the homes running; capital is rehab and buying costs, kept apart so it doesn\'t make a year look worse than it ran.</p>';
    var end = "</div></details>";
    if (HIST.err) return h + '<p class="err">' + esc(HIST.err) + "</p>" + end;
    if (!D) return h + '<p class="empty">Loading past years…</p>' + end;
    if (!ys.length) return h + '<p class="empty">Couldn\'t read any P&amp;L.</p>' + end;
    var cats = [];
    ys.forEach(function (y) { Object.keys(y.opex).forEach(function (k) { if (cats.indexOf(k) < 0) cats.push(k); }); });
    var capCats = [];
    ys.forEach(function (y) { Object.keys(y.capex || {}).forEach(function (k) { if (capCats.indexOf(k) < 0) capCats.push(k); }); });
    var cell = function (v) { return "<td>" + (v == null ? "—" : money(Math.round(v))) + "</td>"; };
    var row = function (label, f, cls) { return '<tr class="' + (cls || "") + '"><td>' + label + "</td>" + ys.map(function (y) { return f(y); }).join("") + "</tr>"; };
    var noi = function (y) { return y.income - y.opexTotal; };
    h += '<div class="tbl-wrap"><table><thead><tr><th></th>' + ys.map(function (y) { return "<th>" + (y.url ? '<a href="' + esc(y.url) + '" target="_blank" rel="noopener">' + y.year + "</a>" : y.year) + (y.months < 12 ? '<br><span class="m">thru ' + MONTHS[y.months - 1] + "</span>" : "") + "</th>"; }).join("") + "</tr></thead><tbody>" +
      row("Rental income", function (y) { return cell(y.income); }, "pl") +
      row("Operating costs", function (y) { return cell(y.opexTotal); }) +
      cats.map(function (k) { return row(esc(k), function (y) { return cell(y.opex[k] || 0); }, "indent"); }).join("") +
      row("Costs, share of rent", function (y) { return "<td>" + (y.income ? pct(y.opexTotal / y.income) : "—") + "</td>"; }, "indent") +
      row("NOI", function (y) { return cell(noi(y)); }, "pl") +
      row("Loan payments", function (y) { return cell(y.loans); }) +
      row("Cash flow", function (y) { return cell(noi(y) - y.loans); }, "pl") +
      row("Capital spending", function (y) { return y.capex ? cell(y.capexTotal) : '<td><span class="m">not split out</span></td>'; }) +
      capCats.map(function (k) { return row(esc(k), function (y) { return y.capex ? cell(y.capex[k] || 0) : "<td></td>"; }, "indent"); }).join("") +
      row("Vacant months", function (y) { return "<td>" + y.vacantMonths + "</td>"; }) +
      row("Rent lost to vacancy", function (y) { return cell(y.vacancyLoss); }, "indent") +
      "</tbody></table></div>";
    var R = D.reserves;
    if (R) h += '<p class="m" style="margin-top:10px">Rental reserve on the On market deals: <b>' + pctd(R.total) + "</b> of rent, your " + esc(R.from) + " average (repairs and upkeep " + pctd(R.repairs) + " + vacancy " + pctd(R.vacancy) + "). Vacancy counts months a home went without rent between rent months, at its usual rent.</p>";
    return h + end;
  }

  // ---------- Returns, debt and reserves (Money) · Growth plan, good habits and Connections (Growth) ----------
  // The math lives in finance.js (tested in tests/finance.test.js); these only draw it.
  var SERVER_VERSION = "2027-01-01a"; // must match CODE_VERSION in owner-dashboard/Code.gs
  var F = window.FundFinance;
  var pct1 = function (n) { return n == null || !isFinite(n) ? "—" : (Math.round(n * 1000) / 10) + "%"; };
  var x2 = function (n) { return n == null || !isFinite(n) ? "—" : n.toFixed(2) + "×"; };
  var mOr = function (n) { return n == null ? "—" : money(n); };
  var tone = function (v, good, ok) { return v == null ? "" : v >= good ? "pos" : v >= ok ? "mid" : "neg"; };

  function money3(FIN) {
    var R = FIN.R, t = R.total, rs = FIN.res, order = FIN.order;
    var full = fview.rent === "full", appr = fview.value === "appraisal";
    var sw = function (key, a, la, b2, lb) {
      return '<span class="seg" role="group"><button type="button" data-fview="' + key + ":" + a + '" aria-pressed="' + (fview[key] === a) + '">' + la + '</button><button type="button" data-fview="' + key + ":" + b2 + '" aria-pressed="' + (fview[key] === b2) + '">' + lb + "</button></span>";
    };
    var h = '<section class="card fin" id="returnsCard"><div class="today-head"><div><h2>Returns &amp; debt</h2>' +
      '<p class="sub">A year at this year\'s pace (' + FIN.months + ' months of rent so far, property tax for the whole year). Insurance is spread over the homes by rent. Loan balances come from the <a href="' + esc(FIN.url) + '" target="_blank" rel="noopener">Owner Properties</a> tab.</p>' +
      '<div class="fin-sw"><div>' + sw("rent", "actual", "Actual", "full", "Fully rented") + '<p class="m">' + (full
        ? "Today's rents for all 12 months, so a home isn't judged on months it sat empty."
        : "What came in this year, empty months included." + (t.vacancy ? " " + money(t.vacancy) + " under full rent (empty months, late or missed rent, mid-year raises)." : "")) + "</p></div>" +
      '<div>' + sw("value", "today", "Today's value", "appraisal", "Appraisal") + '<p class="m">' + (appr
        ? "The bank's appraisal, as of the date it was done."
        : "Houses from recent sold comps; duplexes from the appraisal grown " + Math.round(F.RULES.MARKET_GROWTH * 100) + "% a year. If comps land more than " + Math.round(F.RULES.MAX_COMPS_GAP * 100) + "% off, the appraisal stands until you pick one with Use value on Owner Properties.") + "</p></div></div></div>" +
      '<div class="refresh"><button type="button" class="act" data-refresh-values>Refresh values</button>' +
      '<p class="sub">Looks up recent nearby sales for single-family homes not checked in 80 days. Each home uses 1 of our 50 RentCast lookups a month; homes already checked are free. It also runs on its own every 3 months.</p></div></div>';
    // Per-home and total numbers for the chosen rent view.
    var rv = function (x) {
      if (!full) return { noi: x.noi, cf: x.cashFlow, cap: x.cap, dscr: x.dscr, coc: x.coc };
      var noi = x.fullNoi != null ? x.fullNoi : x.noi, cf = x.fullCashFlow != null ? x.fullCashFlow : x.cashFlow;
      return { noi: noi, cf: cf, cap: noi != null && x.value ? noi / x.value : null, dscr: x.fullDscr != null ? x.fullDscr : x.dscr, coc: cf != null && x.cashIn ? cf / x.cashIn : null };
    };
    var T = { noi: t.noi, cf: t.cashFlow, cap: t.cap, dscr: t.dscr, coc: t.coc };
    if (full) {
      var s = { noi: 0, cf: 0, vNoi: 0, cocCf: 0 };
      R.homes.forEach(function (x) { var r = rv(x); s.noi += r.noi || 0; s.cf += r.cf || 0; if (x.value && r.noi != null) s.vNoi += r.noi; if (x.cashIn && r.cf != null) s.cocCf += r.cf; });
      T = { noi: s.noi, cf: s.cf, cap: t.value ? s.vNoi / t.value : null, dscr: t.debtService ? s.noi / t.debtService : null, coc: t.cashIn ? s.cocCf / t.cashIn : null };
    }
    h += '<section class="kpis">' +
      kpi("Net operating income", money(T.noi), "a year, before loan payments" + (full ? ", fully rented" : "")) +
      kpi("Cap rate", pct1(T.cap), "NOI ÷ value, " + t.homesWithValue + " homes with a value") +
      kpi("Equity", money(t.equity), '<span class="pill ' + tone(t.ltv == null ? null : 1 - t.ltv, 0.4, 0.25) + '">' + pct1(t.ltv) + " owed</span> of " + money(t.value)) +
      kpi("Debt coverage", x2(T.dscr), '<span class="pill ' + tone(T.dscr, 1.25, 1) + '">' + (T.dscr >= 1.25 ? "Healthy" : T.dscr >= 1 ? "Thin" : "Short") + "</span> NOI ÷ loan payments") +
      kpi("Cash-on-cash", pct1(T.coc), t.homesWithCash ? "cash flow ÷ our cash in, " + t.homesWithCash + " homes" : "needs <b>Cash in</b> per home") +
      "</section>";
    h += '<div class="tbl-wrap"><table class="fin-t"><thead><tr><th></th><th>NOI / yr</th><th>Cash flow' + (full ? "<br>fully rented" : "") + '</th><th>Cap</th><th>DSCR</th><th>CoC</th><th>Value</th><th>Owed</th><th>LTV</th></tr></thead><tbody>' +
      R.homes.slice().sort(function (a, b) { return (rv(b).cf || 0) - (rv(a).cf || 0); }).map(function (x) {
        // The row names only what's missing outright; stale values, estimated rates and cash in are listed once below the table.
        var hard = x.flags.filter(function (f) { return f === "value" || f === "loan balance" || f === "rate" || /^not found/.test(f); });
        var r = rv(x);
        return "<tr><td>" + esc(x.name) + (hard.length ? '<br><span class="m">needs ' + esc(hard.join(", ")) + "</span>" : "") + "</td><td>" + mOr(r.noi) + '</td><td class="' + (r.cf < 0 ? "neg" : "") + '">' + mOr(r.cf) +
          (!full && x.vacancy > 0.05 * x.rentRoll ? '<br><span class="m">' + money(x.vacancy) + " under full rent</span>" : "") +
          "</td><td>" + pct1(r.cap) + '</td><td class="' + (r.dscr != null && r.dscr < 1.2 ? "neg" : "") + '">' + x2(r.dscr) + "</td><td>" + pct1(r.coc) + "</td><td>" + mOr(x.value) + valueNote(FIN.vals[x.name], appr) + "</td><td>" + mOr(x.balance) + "</td><td>" + pct1(x.ltv) + "</td></tr>";
      }).join("") +
      '<tr class="pl"><td>Portfolio</td><td>' + money(T.noi) + "</td><td>" + money(T.cf) + "</td><td>" + pct1(T.cap) + "</td><td>" + x2(T.dscr) + "</td><td>" + pct1(T.coc) + "</td><td>" + money(t.value) + "</td><td>" + money(t.balance) + "</td><td>" + pct1(t.ltv) + "</td></tr></tbody></table></div>";
    if (R.missing.length || R.unmatched.length || FIN.err) {
      h += '<div class="fin-miss"><b>Numbers held back:</b><ul>' +
        (FIN.err ? "<li>" + esc(FIN.err) + "</li>" : "") +
        R.missing.map(function (m) { return "<li><b>" + esc(m.what) + "</b>: " + esc(m.homes.join(", ")) + "</li>"; }).join("") +
        (R.unmatched.length ? "<li>On the P&amp;L with rent this year but not in Owner Properties: " + esc(R.unmatched.join(", ")) + " (sold homes can stay off)</li>" : "") +
        '</ul><p class="m">Fill these in on the <a href="' + esc(FIN.url) + '" target="_blank" rel="noopener">Owner Properties</a> tab (a Bippus statement has balance, rate and payment). An estimated rate is worked back from the payment and the maturity year, so treat it as rough.</p></div>';
    }
    h += "</section>";

    // Balance sheet: today at market value next to the 2025 return (cost less depreciation)
    var B = FIN.BS, bt = B.total;
    if (B.assets.length || B.debts.length) {
      var line = function (x) {
        return "<tr><td>" + esc(x.item) + (x.rate != null ? ' <span class="m">' + pct1(x.rate) + "</span>" : "") +
          (x.asOf && !x.auto ? '<br><span class="m">as of ' + esc(x.asOf) + "</span>" : x.auto ? '<br><span class="m">live</span>' : "") +
          "</td><td>" + mOr(x.now) + "</td><td>" + mOr(x.book) + "</td></tr>";
      };
      var sect = function (t, list) { return list.length ? '<tr class="bs-h"><td colspan="3">' + t + "</td></tr>" + list.map(line).join("") : ""; };
      h += '<section class="card fin" id="bsCard"><h2>Balance sheet</h2><p class="sub">What the Fund owns and owes. <b>Today</b> uses market values and live balances; <b>2025 return</b> is Schedule L from the business return (what was paid, less depreciation). Lines come from the <a href="' + esc(FIN.bsUrl) + '" target="_blank" rel="noopener">Owner Balance Sheet</a> tab.</p>' +
        '<section class="kpis k3">' + kpi("Owned", money(bt.assets), "today, at market value") + kpi("Owed", money(bt.owed), pct1(bt.debtRatio) + " of what we own") +
        kpi("Net worth", '<span class="' + (bt.equity < 0 ? "neg" : "pos") + '">' + money(bt.equity) + "</span>", money(bt.equity / 2) + " each, split 50/50 · " + money(bt.equityBook) + " on the 2025 return") + "</section>" +
        '<div class="tbl-wrap"><table class="fin-t bs-t"><thead><tr><th></th><th>Today</th><th>2025 return</th></tr></thead><tbody>' +
        sect("What we own", B.assets) + '<tr class="pl"><td>Total owned</td><td>' + money(bt.assets) + "</td><td>" + money(bt.assetsBook) + "</td></tr>" +
        sect("What we owe", B.debts) + sect("Held for tenants", B.deposits) + '<tr class="pl"><td>Total owed</td><td>' + money(bt.owed) + "</td><td>" + money(bt.owedBook) + "</td></tr>" +
        '<tr class="pl"><td>Net worth (partners\' equity)</td><td>' + money(bt.equity) + "</td><td>" + money(bt.equityBook) + "</td></tr></tbody></table></div>" +
        (B.missing.length || FIN.bsErr ? '<p class="err">' + esc(FIN.bsErr || "No amount for: " + B.missing.join(", ")) + "</p>" : "") +
        '<p class="m">Net worth on the return is much lower mostly because the return counts homes at what we paid less depreciation, not what they\'re worth. Values are an estimate until they\'re updated on Owner Properties.</p></section>';
    }

    // Pay-down order
    var o0 = order[0];
    h += fold("paydown", "Pay-down order", !o0 ? "Nothing owed on file" : "First: " + esc(o0.name) + (o0.rate != null ? " at " + pct1(o0.rate) + (o0.rateEst ? " est." : "") : "") + " · " + money(o0.balance) + " owed") + '<p class="sub">Highest rate first (the avalanche method): every extra dollar there saves the most interest. Includes the cards, partner loans and notes on the balance sheet. Loans without a known rate go last.</p>';
    h += order.length ? '<ol class="payoff">' + order.map(function (o, i) {
      return "<li><span><b>" + esc(o.name) + "</b>" + (o.lender ? ' <span class="m">' + esc(o.lender) + "</span>" : "") + '<br><span class="m">' + money(o.balance) + " owed" + (o.interestPerMonth != null ? " · about " + money(o.interestPerMonth) + "/mo in interest" : "") + '</span></span><span class="r">' +
        (o.rate != null ? '<span class="pill ' + (i === 0 ? "neg" : "plain") + '">' + pct1(o.rate) + (o.rateEst ? " est." : "") + "</span>" : '<span class="pill mid">rate?</span>') + "</span></li>";
    }).join("") + "</ol>" : '<p class="empty">Add loan balances on the Owner Properties tab.</p>';
    if (order.length && order[0].rate != null) h += '<p class="m">Rule of thumb: an extra payment on ' + esc(order[0].name) + " earns a sure " + pct1(order[0].rate) + ". A new rental only beats that if its cash-on-cash clears about " + pct1(order[0].rate + 0.02) + " after reserves.</p>";
    h += "</div></details>";

    // Reserves
    h += '<section class="card fin"><h2>Reserves</h2><p class="sub">' + F.RULES.RESERVE_MONTHS + " months of all-in costs (" + money(FIN.monthly) + "/mo with property tax spread over the year) plus " + money(F.RULES.RESERVE_PER_DOOR) + " a door for big replacements (" + FIN.doors + " doors).</p>" +
      '<section class="kpis k3">' + kpi("Cash on hand", mOr(rs.cash), rs.months == null ? "enter a balance" : rs.months.toFixed(1) + " months of costs" + (FIN.cashAge > 14 ? ' · <span style="color:var(--neg)">' + FIN.cashAge + " days old</span>" : "")) +
      kpi("Keep in the bank", money(rs.target), money(rs.operating) + " costs + " + money(rs.capex) + " replacements") +
      kpi("Free to use", rs.free == null ? "—" : '<span class="' + (rs.free < 0 ? "neg" : "pos") + '">' + money(rs.free) + "</span>", rs.free < 0 ? "below the reserve: rebuild before buying" : "for a down payment, a flip or extra principal") +
      "</section></section>";
    return h;
  }

  // Today's value of each home: the appraiser check (the one deals use) run on the home itself, from the sold comps
  // pulled around it; duplexes and apartments have no single-family comps, so they use the appraisal grown by the market.
  function homeValues(d, rows) {
    var units = {}, out = {}, today = new Date();
    ((d.portfolio || {}).units || []).forEach(function (u) { units[u.id] = u; });
    rows.forEach(function (h) {
      var list = (h.units || []).map(function (id) { return units[id]; }).filter(Boolean), u = list[0], est = null;
      if (list.length === 1 && /house|home/i.test(u.type || "") && u.sqft && u.loc) {
        var P = appraiserCheck({ sqft: u.sqft, bedsBaths: (u.beds || 0) + "/" + (u.baths || 0), lat: u.loc[0], lon: u.loc[1], address: u.address + ", " + (u.zip || "") });
        if (P) est = { value: P.est, comps: P.use.length, miss: P.miss };
      }
      out[h.name] = F.valueNow(h.value, h.valueAsOf, est, today, null, h.useValue);
    });
    return out;
  }

  function valueNote(v, appr) {
    if (!v) return "";
    if (appr) return v.appraised == null ? "" : '<br><span class="m">appraised' + (v.asOf ? " " + v.asOf.slice(5, 7) + "/" + v.asOf.slice(2, 4) : "") + (v.value != null && v.value !== v.appraised ? " · today ~" + short(v.value) : "") + "</span>";
    if (v.source === "unappraised") return '<br><span class="m">comps say ' + short(v.est) + "; add an appraisal and loan to count it</span>";
    var when = v.asOf ? " " + v.asOf.slice(5, 7) + "/" + v.asOf.slice(2, 4) : "";
    var how = v.source === "picked comps" ? "comps (your pick) · " : v.source === "comps" ? "comps · " :
      "+" + Math.round(F.RULES.MARKET_GROWTH * 100) + "%/yr" + (v.source === "picked appraisal" ? " (your pick)" : "") + " · ";
    return '<br><span class="m">' + how + "appraised " + short(v.appraised) + when + "</span>" +
      (v.source === "disagree" ? '<br><span class="m" style="color:var(--neg)">comps say ' + short(v.est) + ": check, then set Use value</span>" : "");
  }
  function finData(d, months, monthly, doors) {
    var hold0 = d.holdings || { rows: [] }, vals = homeValues(d, hold0.rows || []);
    var todayYmd = new Date().toISOString().slice(0, 10);
    // Returns, equity and the balance sheet use today's value; the appraisal stays on the sheet and shows under it.
    var hold = { url: hold0.url, error: hold0.error, rows: (hold0.rows || []).map(function (h) {
      var v = vals[h.name];
      return fview.value !== "appraisal" && v && v.value != null ? Object.assign({}, h, { value: v.value, valueAsOf: todayYmd }) : h;
    }) };
    var ins = row((d.summary || {}).Operations || {}, /insurance/i) || [];
    var insYtd = ins.slice(0, months).reduce(function (a, b) { return a + (b || 0); }, 0);
    // Today's monthly rent per unit: the tenants' rents added up (roommates' shares too), else the asking rent if it's empty.
    var rentBy = {};
    (d.tenants || []).forEach(function (t) { if (t.unitId) rentBy[t.unitId] = (rentBy[t.unitId] || 0) + (t.rent || 0); });
    ((d.portfolio || {}).units || []).forEach(function (u) { if (!rentBy[u.id] && u.askingRent) rentBy[u.id] = u.askingRent; });
    var R = F.returns(d.properties || {}, hold, months, insYtd, new Date(), rentBy);
    var bs = d.balances || [], b = bs[bs.length - 1];
    var bsheet = d.balanceSheet || { rows: [] };
    // Shared costs: the P&L's General Business column (Innago, tax prep, legal…) less the insurance spread over the homes above.
    var P = d.properties || {}, gb = (P.names || []).findIndex(function (n) { return /general business/i.test(n); });
    var overhead = gb >= 0 && months > 0 ? Math.max(0, ((P.costs || [])[gb] || 0) - insYtd) * 12 / months : 0;
    return { overhead: overhead, rentBy: rentBy, vals: vals, R: R, order: F.payoffOrder(R.homes, bsheet.rows), BS: F.balanceSheet(bsheet, R.homes, b ? b.amount : null), bsUrl: bsheet.url || "#", bsErr: bsheet.error, bsRows: bsheet.rows, res: F.reserves(b ? b.amount : null, monthly, doors), months: months, monthly: monthly, doors: doors,
      url: hold.url || (d.sheet && d.sheet.url) || "#", err: hold.error, cashAge: b ? Math.round((new Date() - parseDate(b.asOf)) / 864e5) : null };
  }

  // ----- Plan to 50: the answer, the options, this year's moves, the payoff queue, rents vs market, the deal checker -----
  // Built on the same math as Strategy to 50 (FundFinance.strategy), run per loan, under a bad, base and good case.
  var PLAN_UNITS = [];
  var PLAN_CASES = [
    ["Bad case", function (st) { return { rent: 2, ins: 8, cost: 4, value: 2, reset: st.resetRate + 1.5 }; }],
    ["Base case", function (st) { return { rent: st.rent, ins: st.insGrowth, cost: st.cost, value: st.value, reset: st.resetRate }; }],
    ["Good case", function (st) { return { rent: 4, ins: 3, cost: 3, value: 4, reset: st.resetRate - 0.75 }; }],
  ];
  // Rent vs market by home, from Owner Properties' Market rent column (a whole home's rent a month, all its units).
  function planRents(FIN) {
    var byId = {}; (PLAN_UNITS || []).forEach(function (u) { byId[u.id] = u; });
    var rentBy = FIN.rentBy || {};
    return FIN.R.homes.map(function (x) {
      var us = (x.units || []).map(function (id) { return byId[id]; }).filter(Boolean);
      var now = (x.units || []).reduce(function (a, id) { return a + (rentBy[id] || 0); }, 0);
      var ends = us.map(function (u) { return u.leaseEnds === "month-to-month" ? "0000" : u.leaseEnds || ""; }).filter(Boolean).sort()[0] || "";
      return { name: x.name, now: now, market: x.marketRent || null, gap: x.marketRent && now ? x.marketRent - now : null, ends: ends };
    });
  }
  function planOptions(FIN) {
    var st = STRAT, T = F.RULES.TARGET_YEAR, rents = planRents(FIN);
    var have = rents.filter(function (r) { return r.gap != null; }), gapSum = have.reduce(function (a, r) { return a + Math.max(0, r.gap); }, 0), nowSum = have.reduce(function (a, r) { return a + r.now; }, 0);
    // Market rents on the sheet set the raise; without them the slider does.
    var bump = have.length >= 3 && nowSum ? gapSum / nowSum : st.mktBump / 100;
    var base = { order: "rate", keepOwner: !!st.keepOwner, until: T, keepUntil: T };
    return { bump: bump, fromSheet: have.length >= 3, list: [
      { key: "pay", name: "Pay down", say: "Reserve first, then every spare dollar to the highest-rate loan.", plan: Object.assign({ grow: "paydown" }, base) },
      { key: "rent", name: "Pay down + rents to market", say: "Same, and raise each home to market (" + pct1(bump) + " more rent) at renewal.", plan: Object.assign({ grow: "paydown", bump: bump }, base) },
      { key: "brrrr", name: "Pay down + buy, fix, refi", say: "Same, plus one buy-fix-refi " + (st.perYear >= 1 ? st.perYear + " a year" : "every " + (1 / st.perYear) + " years") + " when the checker passes; some cash stays in each.", plan: Object.assign({ grow: "ncoop" }, base) },
      { key: "buy3", name: "Pay down + 3 homes at 25% down", say: "Same, plus 3 homes bought with 25% down as cash allows (savings wait on the First Merchants line), then every spare dollar to the loans.", plan: Object.assign({ grow: "buy", maxHomes: 3, park: true }, base) },
      { key: "reach", name: "Rents to market + 4 homes at 25% down, 15-year loans", say: "Pay down, raise rents to market, and buy 4 homes with 25% down on 15-year loans. Savings wait on the First Merchants line.", plan: Object.assign({ grow: "buy", maxHomes: 4, buyYears: 15, bump: bump, park: true }, base) },
      { key: "coast", name: "Coast", say: "Make the normal payments and let cash pile up in the bank.", plan: { grow: "none", keepUntil: T } },
    ] };
  }
  function planRun(FIN, plan, cs, toYear) {
    var s = stratInput(FIN); if (!s) return null;
    var T = F.RULES.TARGET_YEAR, d = Math.pow(1.03, T - s.year);
    var x = Object.assign({}, s, { rentGrowth: cs.rent / 100, insGrowth: cs.ins / 100, costGrowth: cs.cost / 100, appreciation: cs.value / 100, taxGrowth: cs.value / 100, resetRate: cs.reset / 100 });
    var r = F.strategy(x, plan, toYear || T + 15), at = r.years.filter(function (y) { return y.year === T; })[0];
    return { each: at.freeCash / 24 / d, at: at, r: r, d: d };
  }
  function planOut() {
    var FIN = STRAT_FIN; if (!FIN || !stratInput(FIN)) return '<p class="m">Needs loan balances and rates on Owner Properties.</p>';
    var st = STRAT, goal = st.target, O = planOptions(FIN), cases = PLAN_CASES.map(function (c) { return c[1](st); });
    var res = O.list.map(function (o) { return cases.map(function (cs) { return planRun(FIN, o.plan, cs); }); });
    var baseI = 1, hits = O.list.map(function (o, i) { return res[i][baseI].each >= goal; });
    var pick = -1; O.list.forEach(function (o, i) { if (hits[i] && (pick < 0 || res[i][baseI].at.debt < res[pick][baseI].at.debt)) pick = i; });
    var near = pick >= 0 ? pick : res.reduce(function (b, r, i) { return r[baseI].each > res[b][baseI].each ? i : b; }, 0), R0 = res[near][baseI];
    // The goal in the Fund's own dollars that year, and the first year the plan's take-home reaches it.
    var T = F.RULES.TARGET_YEAR, goalYr = function (y) { return goal * 24 * R0.d / Math.pow(1.03, T - y); };
    var hit = R0.r.years.filter(function (y) { return y.freeCash >= goalYr(y.year); })[0];
    var tail = " The goal is " + short(goalYr(T)) + "/yr for the Fund in " + T + (hit ? "; this plan first reaches it in " + hit.year + "." : "; this plan doesn't reach it by " + (T + 15) + ".");
    var say = pick >= 0 ? "<b>" + esc(O.list[pick].name) + "</b> gets each of us <b>" + money(Math.round(R0.each)) + "/mo at 50</b> (goal " + money(goal) + ") on base assumptions, owing " + short(R0.at.debt / R0.d) + " at 50." + tail
      : "<b>No option reaches " + money(goal) + "/mo each at 50</b> on base assumptions. Closest: <b>" + esc(O.list[near].name) + "</b>, " + money(Math.round(R0.each)) + "/mo each, owing " + short(R0.at.debt / R0.d) + " at 50." + tail;
    var fmt = function (r) { return '<span class="pv' + (r.each >= goal ? " ok" : "") + '">' + (r.each < 0 ? "−" : "") + money(Math.abs(Math.round(r.each))) + "/mo</span>" + '<span class="m">' + ("owes " + short(r.at.debt / r.d) + " at 50") + "</span>"; };
    var h = '<p class="pl-say">' + say + "</p>" +
      '<section class="kpis k3">' + kpi("Each of us at 50", money(Math.round(R0.each)) + "/mo", "today's dollars · " + esc(O.list[near].name)) + kpi("Owed at 50", short(R0.at.debt / R0.d), "today's dollars, " + (STRAT.keepOwner ? "Sam's loans included (kept in)" : "every loan, Sam's too")) + kpi("Cash we can use now", money(Math.max(0, FIN.res.free || 0)), "above the " + money(FIN.res.target) + " reserve") + "</section>";
    h += '<details class="st-ctl"' + (STRAT.planMore ? " open" : "") + ' data-plan-more><summary>Every option, side by side</summary><div class="tbl-wrap"><table class="fin-t pl-t"><thead><tr><th>Option</th>' + PLAN_CASES.map(function (c, i) { return "<th>" + c[0] + '<span class="m">' + (i === 1 ? "your settings" : "rent " + cases[i].rent + "%, ins " + cases[i].ins + "%") + "</span></th>"; }).join("") + "</tr></thead><tbody>" +
      O.list.map(function (o, i) { return '<tr' + (i === near ? ' class="on"' : "") + '><td><b>' + esc(o.name) + "</b>" + (hits[i] ? ' <span class="pill pos">hits goal</span>' : "") + '<br><span class="m">' + o.say + "</span></td>" + res[i].map(function (r) { return "<td>" + fmt(r) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>" +
      '<p class="m">Each of us a month at 50, and what the Fund still owes then, in today\'s dollars, after every loan payment, repairs, vacancy and risk; nothing paid out before. Green meets the ' + money(goal) + " goal. " +
      (O.fromSheet ? "Rents to market uses the Market rent column on Owner Properties." : "Rents to market uses the slider until Market rent is filled in on Owner Properties.") + "</p></details>";
    return h;
  }
  // A loan's name with its rate, unless the name already says it ("Loans from Sam (8.75%)").
  function loanName(l) { return esc(l.name) + (/%/.test(l.name) ? "" : " (" + pct1(l.rate) + ")"); }
  function planCard(FIN, units) {
    var s = stratInput(FIN), st = STRAT;
    var ctl = function (k) { var c = STRAT_IN.filter(function (x) { return x[0] === k; })[0]; return '<label class="st-in"><span>' + c[1] + ' <b data-st-out="' + k + '">' + stratFmt(c, st[k]) + '</b></span><input type="range" data-st="' + k + '" min="' + c[2] + '" max="' + c[3] + '" step="' + c[4] + '" value="' + st[k] + '"></label>'; };
    var h = '<section class="card grow" id="planCard"><h2>1. Are we on track?</h2><p class="sub">Each of us a month in ' + F.RULES.TARGET_YEAR + " (Sam turns 50) on the best plan, in today's dollars.</p>" +
      '<div id="planOut">' + planOut() + "</div>" +
      '<details class="st-ctl"' + (st.keyOpen ? " open" : "") + ' data-key-open><summary>The numbers that matter most</summary><div class="st-grid pl-ctl">' + ctl("buyPrice") + ctl("buyRent") + ctl("buyRate") + ctl("portRisk") +
      '<label class="st-in st-chk"><span><input type="checkbox" data-st="keepOwner"' + (st.keepOwner ? " checked" : "") + "> Keep Sam's loans in (paid interest only)</span><span class=\"m\">Off: they're paid off first, since they cost the most.</span></label></div><p class=\"m\">Everything else is under <i>Dig in → Change the assumptions</i>.</p></details></section>";
    if (!s) return { top: h, dig: "" };
    // This year: three moves.
    var queue = s.loans.slice().sort(function (a, b) { return b.rate - a.rate || a.balance - b.balance; });
    var target = queue.filter(function (l) { return !(st.keepOwner && !l.payment); })[0];
    var rents = planRents(FIN).filter(function (r) { return r.gap > 0; }).sort(function (a, b) { return (a.ends || "9") < (b.ends || "9") ? -1 : 1; });
    var noMkt = planRents(FIN).every(function (r) { return r.market == null; });
    var free = Math.max(0, FIN.res.free || 0);
    h += '<section class="card grow"><h2>2. What we do this year</h2><ol class="plan">' +
      "<li><b>Sweep spare cash to " + (target ? loanName(target) : "the highest-rate loan") + ".</b> " + (free ? money(free) + " is above the reserve today; send it, then each month's profit." : "Refill the reserve first, then each month's profit.") + "</li>" +
      "<li><b>Raise rents to market at renewal.</b> " + (noMkt ? "Fill in Market rent for each home on Owner Properties (Zillow rent estimate or current listings) so this list can rank them." : rents.length ? rents.slice(0, 3).map(function (r) { return esc(r.name) + " +" + money(r.gap) + (r.ends ? (r.ends === "0000" ? " (month-to-month)" : " (" + fmtDate(parseDate(r.ends)) + ")") : ""); }).join(", ") + "." : "Every home is at or above market.") + "</li>" +
      "<li><b>Buy, fix, refi only when the checker below passes.</b> No flips unless it's $30k+ after every carrying cost.</li></ol></section>";
    // Payoff queue and rent vs market go under Dig in.
    var yNow = new Date().getFullYear(), dig = "";
    dig += '<section class="card grow"><h2>Payoff queue</h2><p class="sub">Highest rate first. Paying a loan off frees its payment for good; the 3–4% notes go last.</p><div class="tbl-wrap"><table class="fin-t"><thead><tr><th>#</th><th>Loan</th><th>Rate</th><th>Owed</th><th>Payment</th><th>Frees per $1k paid</th><th>Matures</th><th>Reprices</th></tr></thead><tbody>' +
      queue.map(function (l, i) {
        var kept = st.keepOwner && !l.payment, pay = l.payment || l.balance * l.rate / 12;
        return '<tr' + (kept ? ' class="kept"' : "") + "><td>" + (kept ? "—" : i + 1) + "</td><td>" + esc(l.name) + (kept ? ' <span class="m">kept in</span>' : "") + "</td><td>" + pct1(l.rate) + "</td><td>" + money(l.balance) + "</td><td>" + money(pay) + (l.payment ? "" : ' <span class="m">interest</span>') + "</td><td>" + money(pay / l.balance * 1000, true) + "/mo</td><td>" + (l.months ? yNow + Math.round(l.months / 12) : "—") + "</td><td>" + (l.resets && l.resets.length ? '<span class="neg-t">' + l.resets[0] + "</span>" : l.payment ? "fixed" : "—") + "</td></tr>";
      }).join("") + '</tbody></table></div><p class="m">Reprices: Bippus\'s 20-year commercial notes reset every 5 years to the 5-year FHLB rate + 3%; the year shown is worked out from the maturity, so confirm it on each note. The plan assumes ' + st.resetRate + "% after a reset.</p></section>";
    // Rent vs market.
    var rr = planRents(FIN);
    dig += '<section class="card grow"><h2>Rent vs market</h2><p class="sub">Each home\'s rent today against the Market rent column on Owner Properties, soonest renewal first.</p><div class="tbl-wrap"><table class="fin-t"><thead><tr><th>Home</th><th>Rent now</th><th>Market</th><th>Gap</th><th>Renewal</th></tr></thead><tbody>' +
      rr.slice().sort(function (a, b) { return (a.ends || "9") < (b.ends || "9") ? -1 : 1; }).map(function (r) {
        return "<tr><td>" + esc(r.name) + "</td><td>" + (r.now ? money(r.now) : "—") + "</td><td>" + (r.market ? money(r.market) : '<span class="m">add on sheet</span>') + "</td><td>" + (r.gap == null ? "—" : r.gap > 0 ? '<b class="pos-t">+' + money(r.gap) + "</b>" : money(r.gap)) + "</td><td>" + (r.ends === "0000" ? "Month-to-month" : r.ends ? fmtDate(parseDate(r.ends)) : "—") + "</td></tr>";
      }).join("") + "</tbody></table></div></section>";
    // Deal checker.
    h += '<section class="card grow" id="ckCard"><h2>3. Is this deal worth it?</h2><p class="sub">Put in a house. Buy-fix-refi: the bank lends the lower of 75% of the fixed-up value and what the rent carries at 1.25× coverage (40% of rent to costs, ' + st.buyRate + "% over " + F.RULES.BUY.years + ' years).</p><div class="st-grid">' +
      [["ckValue", "Value once fixed up", 40000, 400000, 2500, "$"], ["ckAllIn", "Everything in: price, rehab, closing, holding", 20000, 300000, 2500, "$"], ["ckRent", "Rent", 500, 3500, 25, "$/mo"]].map(function (c) {
        return '<label class="st-in"><span>' + c[1] + ' <b data-ck-out="' + c[0] + '">' + stratFmt(c, st[c[0]]) + '</b></span><input type="range" data-ck="' + c[0] + '" min="' + c[2] + '" max="' + c[3] + '" step="' + c[4] + '" value="' + st[c[0]] + '"></label>';
      }).join("") + '</div><div id="ckOut">' + ckOut() + "</div></section>";
    h += '<section class="card grow" id="egCard"><h2>4. The end game</h2><p class="sub">Once the homes are paid off: keep them, borrow against them, or sell. Each option runs from 50 to 80, after tax, in today\'s dollars, from the plan you start from below.</p>' +
      '<div class="st-grid">' + ["egLtv", "egDraw", "egRet", "egOrd", "egCg"].map(ctl).join("") + '</div><div id="egOut">' + egOut() + "</div></section>";
    h += '<section class="card grow" id="kbCard"><h2>5. Keep buying, then get paid</h2><p class="sub">The rule: we take nothing out until every loan is paid off. Each row buys that many more homes with 25% down on 15-year loans, raises rents to market, and parks savings on the First Merchants line. Then every spare dollar goes to the loans. Once nothing is owed, profits buy homes with cash until we reach the goal. Base case, today\'s dollars.</p><div id="kbOut">' + kbOut() + "</div></section>";
    return { top: h, dig: dig };
  }
  // Keep buying: for each number of homes, when the last loan is paid off and what each of us gets that year.
  function kbOut() {
    var FIN = STRAT_FIN, st = STRAT; if (!FIN || !stratInput(FIN)) return "";
    var O = planOptions(FIN), T = F.RULES.TARGET_YEAR, cs = PLAN_CASES[1][1](st), END = T + 30, age = function (y) { return 50 - (T - y); };
    var rows = [0, 2, 4, 6, 8, 10].map(function (n) {
      var plan = { grow: n ? "buy" : "paydown", maxHomes: n, buyYears: 15, bump: O.bump, park: true, order: "rate", keepOwner: !!st.keepOwner, until: END, keepUntil: END, cashGoal: st.target * 24 };
      var R = planRun(FIN, plan, cs, END), ys = R.r.years, defl = function (y) { return R.d / Math.pow(1.03, T - y.year); };
      var last = ys.filter(function (y) { return y.ev.buys > (y.ev.cash || 0); }).pop(), bought = ys[ys.length - 1].homesBought - ys[ys.length - 1].cashBuys;
      var free = ys.filter(function (y) { return y.debt < 1 && y.homesBought - y.cashBuys >= n; })[0];
      var met = ys.filter(function (y) { return y.freeCash / 24 / defl(y) >= st.target; })[0];
      return { n: n, bought: bought, last: last ? last.year : null, free: free, each: free ? free.freeCash / 24 / defl(free) : null, met: met, cash: met ? met.cashBuys : ys[ys.length - 1].cashBuys, at50: R.each };
    });
    var goal = st.target, ok = rows.filter(function (r) { return r.met; });
    var best = ok.reduce(function (b, r) { return !b || r.met.year < b.met.year ? r : b; }, null);
    var say = best ? "<b>" + (best.n ? best.n + " more homes" : "No more homes with loans") + "</b> reaches the " + money(goal) + "/mo goal soonest: " + (best.free ? "debt-free in " + best.free.year : "not debt-free by " + END) + ", then " + (best.cash ? best.cash + " homes bought with cash, " : "") + "goal reached in " + best.met.year + " (Sam " + age(best.met.year) + ")."
      : "No row reaches the " + money(goal) + "/mo goal by " + END + " on base assumptions.";
    return '<p class="pl-say">' + say + " Each home with a loan pushes the payday later, so pick the number and stop.</p>" +
      '<div class="tbl-wrap"><table class="fin-t pl-t"><thead><tr><th>More homes with loans</th><th>Last buy</th><th>Every loan paid off</th><th>Each of us then</th><th>Then bought with cash</th><th>Goal reached</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return "<tr" + (r === best ? ' class="on"' : "") + "><td><b>" + (r.n || "None") + "</b>" + (r.n && r.bought < r.n ? '<br><span class="m">only ' + r.bought + " bought by " + END + "</span>" : "") + "</td><td>" + (r.last || "—") + "</td><td>" +
          (r.free ? r.free.year + '<br><span class="m">Sam ' + age(r.free.year) + "</span>" : "not by " + END) + '</td><td>' + (r.each != null ? money(Math.round(r.each)) + "/mo" : "—") + "</td><td>" + (r.cash ? r.cash + " homes" : "none needed") + '</td><td><span class="pv' + (r.met ? " ok" : "") + '">' + (r.met ? r.met.year + '</span><br><span class="m">Sam ' + age(r.met.year) + "</span>" : "not by " + END + "</span>") + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="m">Homes: the new-buy price and rent under <i>The numbers that matter most</i>, 28% cash in, 7.25% over 15 years. Cash homes cost the new-buy price plus closing and rehab. Before tax, after every cost, repair, vacancy and risk. Nothing is paid out until the goal year.</p>';
  }
  // Each option's income a month each, 50 → 80, in today's dollars.
  function egChart(rows, col, name, d) {
    var W = 640, H = 260, L = 58, R = 14, Tp = 14, B = 26, n = rows[0].series.length - 1;
    var v = function (x) { return x / 2 / d / 12; }, all = [0];
    rows.forEach(function (r) { r.series.forEach(function (x) { all.push(v(x)); }); });
    var hi = Math.max.apply(null, all), step = scNice(hi / 4); hi = Math.ceil(hi / step) * step;
    var X = function (i) { return L + (W - L - R) * i / n; }, Y = function (y) { return Tp + (H - Tp - B) * (hi - y) / hi; }, g = "";
    for (var t = 0; t <= hi + 1e-6; t += step) g += '<line class="gr" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t) + '" y2="' + Y(t) + '"/><text x="' + (L - 8) + '" y="' + (Y(t) + 4) + '" text-anchor="end">' + money(t) + "</text>";
    for (var a = 0; a <= n; a += 5) g += '<text x="' + X(a) + '" y="' + (H - 6) + '" text-anchor="middle">' + (50 + a) + "</text>";
    rows.slice().reverse().forEach(function (r) { g += '<path class="ln' + (r.key === "sell" ? " dash" : "") + '" style="stroke:' + col[r.key] + '" d="' + r.series.map(function (x, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v(x)).toFixed(1); }).join(" ") + '"/>'; });
    return '<div class="sc-plot eg-plot"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Each of us a month after tax, age 50 to 80, for each option">' + g + "</svg></div>" +
      '<p class="m eg-key">' + rows.map(function (r) { return '<span><span class="eg-dot" style="background:' + col[r.key] + '"></span>' + esc(name[r.key]) + "</span>"; }).join("") + " · Sam's age along the bottom; each of us a month, today's dollars.</p>";
  }
  // End game: the pay-down plan's year at 50 (base case) run through FundFinance.endgame.
  function egOut() {
    var FIN = STRAT_FIN, st = STRAT; if (!FIN || !stratInput(FIN)) return "";
    var opts = planOptions(FIN).list, from = opts.filter(function (o) { return o.key === (st.egFrom || "pay"); })[0] || opts[0];
    var T = F.RULES.TARGET_YEAR, R = planRun(FIN, from.plan, PLAN_CASES[1][1](st), T), at = R.at, d = R.d;
    // What's still owed at 50 on this plan (homes bought with 25% down carry loans past 50).
    var owed = R.r.loans.filter(function (l) { return l.balance > 0; }).map(function (l) { return { balance: l.balance, rate: l.rate, payment: l.io ? 0 : l.payment }; });
    // Basis: the 2025 return's book value of the homes (cost less depreciation), from Owner Balance Sheet; cost from Owner Properties.
    var book = ((FIN.BS && FIN.BS.assets) || []).filter(function (x) { return /home|propert/i.test(x.item); }).reduce(function (a, x) { return a + (x.book || 0); }, 0);
    var cost = FIN.R.homes.reduce(function (a, x) { return a + (x.cost || 0); }, 0), guess = !book;
    if (!book) book = cost ? cost * 0.85 : FIN.R.total.value * 0.6;
    var yrs = T - 2025, building = (cost || book) * 0.8;
    // shortcut: straight-line 27.5 years on 80% of cost for every home; Derrick's schedule has the real per-home numbers.
    var depYear = building / 27.5, depTaken = Math.min(building, (cost ? Math.max(0, cost - book) : 0) + depYear * yrs);
    var basis = Math.max(0, book - depYear * yrs);
    var rows = F.endgame({ noi: at.noi - at.risk, value: at.value, cash: Math.max(0, at.held), basis: basis, depTaken: depTaken, depYear: depYear,
      depLeft: Math.max(0, (building - depTaken) / depYear), rate: st.buyRate / 100, years: 20, ltv: st.egLtv / 100, dscr: F.RULES.NCOOP.dscr,
      draw: st.egDraw / 100, invest: st.egRet / 100, buyCap: st.buyRent * 12 * (1 - st.vacancy / 100) * (1 - F.RULES.BUY.opexPct) / st.buyPrice,
      // Portfolio risk for the added homes, per dollar of them: today's homes plus about one per buy price, each riskier with every one we add.
      buyRisk: st.portRisk * (1 + st.portClimb / 100 * (FIN.R.homes.length + 8)) / st.buyPrice,
      ordTax: st.egOrd / 100, cgTax: st.egCg / 100, recapTax: 0.25 + 0.044, sellCost: 0.07, qbi: true,
      growth: st.rent / 100, appreciation: st.value / 100, infl: 0.03, span: 30, owed: owed });
    var name = { hold: "Keep them, live on the rent", small: "Small cash-out refi (" + st.egLtv + "% of value), invest the cash",
      max: "Biggest refi the rent carries, invest the cash", spend: "Biggest refi, spend the cash over 20 years (tax-free)", buy: "Biggest refi, buy more homes with the cash", sell: "Sell everything, invest the cash" };
    var col = { hold: "var(--pos)", small: "var(--blue)", max: "var(--brass)", spend: "var(--amber)", buy: "var(--neg)", sell: "var(--bar-out)" };
    var mo = function (n) { return money(Math.round(n / 2 / d / 12)) + "/mo"; }, each = function (n) { return short(n / 2 / d); };
    var best = rows.reduce(function (b, r) { return r.total > b.total ? r : b; }, rows[0]), k = rows[0].constant, hold = rows[0];
    var heir = rows.reduce(function (b, r) { return r.kids > b.kids ? r : b; }, rows[0]);
    var gap = rows.filter(function (r) { return r !== best; }).reduce(function (b, r) { return r.total > b.total ? r : b; }, rows[1]);
    var pick = '<div class="eg-from" role="group" aria-label="Start from">Start from: ' + opts.filter(function (o) { return o.key === "pay" || o.key === "buy3"; }).map(function (o) {
      return '<button type="button" class="chip' + (o === from ? " on" : "") + '" data-eg-from="' + o.key + '" aria-pressed="' + (o === from) + '">' + esc(o.name) + "</button>"; }).join("") +
      (owed.length ? ' <span class="m">owes ' + short(owed.reduce(function (a, l) { return a + l.balance; }, 0) / d) + " at 50; keeping the homes pays it on its own loans</span>" : "") + "</div>";
    var h = pick + '<p class="pl-say"><b>' + esc(name[best.key]) + "</b> pays the most: " + mo(best.income) + " each at 50 and " + each(best.total) + " each from 50 to 80, after tax. " +
      "Next best, " + esc(name[gap.key].toLowerCase()) + ", pays " + each(best.total - gap.total) + " less. " + (heir !== best ? "Most left for the kids: " + esc(name[heir.key].toLowerCase()) + ", " + each(heir.kids) + " each at 80. " : "") + "A cash-out refi costs " + pct1(k) + " a year (payment ÷ loan), so borrowed cash has to earn more than that.</p>" +
      egChart(rows, col, name, d) +
      '<div class="tbl-wrap"><table class="fin-t pl-t"><thead><tr><th>Option</th><th>Each of us at 50</th><th>At 65</th><th>Paid to us, 50–80</th><th>Left for the kids at 80</th><th>Tax to get there</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var sub = r.key === "sell" ? each(r.cash) + " each to invest" : r.loan ? short(r.loan / 2 / d) + " each borrowed, rent covers the loan " + x2(r.dscr) + (r.key === "buy" ? "; buys about " + Math.round(r.loan / (st.buyPrice * Math.pow(1 + st.value / 100, T - new Date().getFullYear()))) + " homes" : "") : "no loan";
        return "<tr" + (r === best ? ' class="on"' : "") + '><td><span class="eg-dot" style="background:' + col[r.key] + '"></span><b>' + esc(name[r.key]) + '</b><br><span class="m">' + sub + "</span></td><td>" + mo(r.income) + "</td><td>" + mo(r.series[15]) + "</td><td>" + each(r.total) + "</td><td>" + each(r.kids) +
          (r.key === "sell" ? "" : '<br><span class="m">step-up: no gains tax</span>') + "</td><td>" + (r.taxNow ? each(r.taxNow) : "$0") + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<h3>The play</h3><ol class="plan">' +
      "<li><b>Pay everything off by 50, then hold.</b> Live on the rent. Debt-free homes carry no rate resets and no bank.</li>" +
      "<li><b>Don't sell while we're alive unless we must.</b> Under today's law, heirs get the homes at their value then (step-up), so the gain and the depreciation recapture go away.</li>" +
      "<li><b>Use a refi as a tool, not a paycheck.</b> Borrowed cash is not income, so it isn't taxed. Spent on living, it loses. Put into more homes, it pays less until the loan is gone at 70, then more, and leaves the kids more. It also means more homes to run (see the table).</li>" +
      "<li><b>If we want out of managing, trade, don't sell.</b> A 1031 exchange into fewer, newer or managed homes (or a DST) puts the tax off.</li>" +
      "<li><b>Set it up with Jack now.</b> Add a buy-sell agreement with life insurance to the operating agreement. Ask Derrick about a 754 election so a partner's heirs get the step-up inside the LLC.</li>" +
      "<li><b>When we leave our day jobs, ask Derrick</b> about real estate professional status and the 20% QBI deduction (the 250-hour safe harbor).</li></ol>" +
      '<p class="m">On ' + esc(from.name) + ', base case: ' + short((at.noi - at.risk) / d) + " a year of rent after costs and risk, homes worth " + short(at.value / d) + ", today's dollars. Basis " + (guess ? "is a guess (add the homes' book value on Owner Balance Sheet)" : "starts from the 2025 return's book value") +
      ", less straight-line depreciation to " + T + ". Rent grows " + st.rent + "% and values " + st.value + "% a year; 3% inflation. Refi: the new-buy rate over 20 years, paid off at 70. Homes bought with refi cash earn " + pct1(st.buyRent * 12 * (1 - st.vacancy / 100) * 0.6 / st.buyPrice) + " a year (the new-buy rent and price). Sale: 7% to sell, 25% recapture plus state. Rent tax takes the 20% QBI deduction. Tax law can change; check with Derrick before acting. Not tax advice.</p>";
    return h;
  }
  function ckOut() {
    var st = STRAT, FIN = STRAT_FIN, B = F.RULES.BUY, rate = st.buyRate / 100, n = B.years * 12;
    var noi = st.ckRent * 12 * (1 - st.vacancy / 100) * (1 - B.opexPct), byLtv = st.ckValue * 0.75, byRent = noi / F.RULES.NCOOP.dscr / (F.pmt(1, rate, n) * 12);
    var loan = Math.min(byLtv, byRent), left = Math.max(0, st.ckAllIn - loan), back = Math.max(0, loan - st.ckAllIn), flow = noi / 12 - F.pmt(loan, rate, n);
    var free = FIN ? Math.max(0, FIN.res.free || 0) : 0, cov = noi / (F.pmt(byLtv, rate, n) * 12);
    var fails = [];
    if (left > 35000) fails.push("leaves " + money(left) + " in (limit $35,000)");
    if (left > free) fails.push("needs " + money(left) + " but only " + money(free) + " is above the reserve");
    if (flow < 0) fails.push("loses " + money(-flow) + " a month");
    // The same house bought with 25% down (price = everything in), against putting that cash on the highest-rate loan.
    var dDown = st.ckAllIn * B.cashPct, dFlow = noi / 12 - F.pmt(st.ckAllIn * B.loanPct, rate, n), dCoc = dFlow * 12 / dDown;
    var s0 = FIN && stratInput(FIN), topL = s0 && s0.loans.filter(function (l) { return !(st.keepOwner && !l.payment); }).sort(function (a, b) { return b.rate - a.rate; })[0];
    var dSay = "<b>With 25% down instead:</b> " + money(dDown) + " in, " + (dFlow < 0 ? "loses " + money(-dFlow) : money(dFlow)) + "/mo (" + pct1(dCoc) + " a year on the cash)" +
      (topL ? (dCoc > topL.rate ? ". <b class=\"pos-t\">Beats</b> " : ". <b class=\"neg-t\">Worse than</b> ") + "paying down " + loanName(topL) + "." : ".");
    return '<p class="ck-v ' + (fails.length ? "neg" : "pos") + '">' + (fails.length ? "Fails: " + fails.join("; ") + "." : "Passes" + (left ? ": " + money(left) + " stays in, " : ": all our cash comes back" + (back ? " plus " + money(back) : "") + ", ") + money(flow) + "/mo cash flow after the loan.") + "</p>" +
      '<section class="kpis k4">' + kpi("Refi loan", money(loan), byRent < byLtv ? "capped by what the rent carries" : "75% of value") + kpi("Cash left in", money(left), "of " + money(st.ckAllIn) + " in") + kpi("Cash flow", money(flow) + "/mo", "after the loan, " + Math.round(B.opexPct * 100) + "% costs, " + st.vacancy + "% vacancy") + kpi("Coverage at 75%", x2(cov), "bank wants 1.25×") + "</section>" + '<p class="ck-down">' + dSay + "</p>";
  }
  document.addEventListener("input", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-ck"); if (!k) return;
    STRAT[k] = +e.target.value; var o = document.querySelector('[data-ck-out="' + k + '"]'); if (o) o.textContent = k === "ckRent" ? money(STRAT[k]) + "/mo" : money(STRAT[k]);
    var out = $("ckOut"); if (out) out.innerHTML = ckOut(); stratSave();
  });
  document.addEventListener("toggle", function (e) { var t = e.target; if (t.hasAttribute && (t.hasAttribute("data-plan-more") || t.hasAttribute("data-key-open"))) { STRAT[t.hasAttribute("data-plan-more") ? "planMore" : "keyOpen"] = t.open; stratSave(); } }, true);
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-eg-from]"); if (!b) return;
    STRAT.egFrom = b.getAttribute("data-eg-from"); stratSave(); var o = $("egOut"); if (o) o.innerHTML = egOut();
  });
  document.addEventListener("toggle", function (e) { if (e.target.id === "growAdv") { STRAT.advOpen = e.target.open; stratSave(); if (e.target.open) scDraw(); } }, true);

  // ----- Growth tab -----
  function growthCards(d, FIN, units) {
    var t = FIN.R.total, rs = FIN.res, free = Math.max(0, rs.free || 0);
    // A rental bought with 25% down and ~3% closing costs: the free cash covers about 28% of the price.
    var B = F.RULES.BUY, bridge = STRAT.buyPrice * F.RULES.NCOOP.bridge;
    // Equity a lender would let you borrow against: up to 75% of value, less what's owed (homes with both numbers).
    // Borrowing goes off the lower of the comps estimate and the grown appraisal; a lender's appraisal decides it in the end.
    var pull = FIN.R.homes.reduce(function (a, x) { var v = FIN.vals[x.name]; var base = fview.value === "appraisal" ? x.value : v && v.low; return a + (base != null && x.balance != null ? Math.max(0, base * 0.75 - x.balance) : 0); }, 0);
    STRAT_FIN = FIN; PLAN_UNITS = units;
    var pc = planCard(FIN, units);
    var h = pc.top + '<details class="adv" id="growAdv"' + (STRAT.advOpen ? " open" : "") + '><summary>Dig in: scenarios, assumptions, payoff queue, rents, house rankings, habits, connections</summary>' +
      '<section class="card grow"><h2>Where we stand</h2><p class="sub">Live from the P&amp;L, Owner Properties and the cash balance.</p><section class="kpis k3">' +
      kpi("Free cash", money(free), "after the reserve on Money") +
      kpi("No-cash-out buys at once", String(Math.floor(free / bridge)), "each needs about " + money(bridge) + " to carry purchase + rehab until the refi") +
      kpi("Borrowable equity", money(pull), "cash-out up to 75% of the lower value per home (comps or grown appraisal)") +
      "</section></section>";

    h += strategyCard(FIN);

    h += pc.dig;
    h += mgmtCard();

    // Good habits: what's done, what the data says is missing
    var ten = d.tenants || [];
    var leased = ten.filter(function (x) { return x.name; });
    var noDeposit = leased.filter(function (x) { return !(x.deposit > 0); }).length;
    var noStart = leased.filter(function (x) { return !x.leaseStart; }).length;
    var noEnd = units.filter(function (u) { return u.status === "leased" && !u.leaseEnds; });
    var holdN = (d.holdings && d.holdings.rows || []).length;
    var items = [
      [holdN > 0 && !FIN.R.missing.length, "Value, debt and rate for every home", holdN ? FIN.R.missing.length + " kind" + (FIN.R.missing.length === 1 ? "" : "s") + " of number still missing (Money → Returns & debt)" : "Owner Properties tab is empty", "built"],
      [rs.free != null && rs.free >= 0, "A written reserve rule", F.RULES.RESERVE_MONTHS + " months of costs + " + money(F.RULES.RESERVE_PER_DOOR) + "/door, checked on Money", "built"],
      [noDeposit === 0, "Security deposits on record", noDeposit ? noDeposit + " of " + leased.length + " tenant rows have no deposit amount (Owner Tenants → Deposit, Deposit held at). Keep deposits apart from operating cash." : "All recorded", ""],
      [noStart === 0 && !noEnd.length, "Every lease dated", (noStart ? noStart + " tenant rows have no lease start" : "") + (noEnd.length ? (noStart ? "; " : "") + esc(noEnd.map(function (u) { return u.name; }).join(", ")) + " has no lease end" : "") || "All dated", ""],
      [!!(d.balances && d.balances.length && FIN.cashAge <= 14), "Cash balance updated every two weeks", FIN.cashAge == null ? "Never entered" : "Last update " + FIN.cashAge + " days ago", "built"],
      [false, "Monthly close by the 10th", "Tie the P&L to the Bippus statement, post the utility bills (Money → Expenses), clear TO ALLOCATE notes, and split insurance to each home", ""],
      [false, "Written tenant screening rules", "Same bar for every applicant (e.g. income 3× rent, no evictions in 5 years, Zillow application + screening report). Consistent rules keep fair housing simple.", ""],
      [false, "Entity and insurance check once a year", "Every deed in The Fund Worldwide LLC's name, every policy naming the LLC, an umbrella policy over the portfolio, and the operating agreement current", ""],
      [false, "Replacement log per home", "Roof, furnace, water heater ages in each home's Notes & repairs, so big bills are planned, not surprises", ""],
    ];
    h += '<section class="card grow"><h2>Good habits</h2><p class="sub">Most important first. Checked off from your own data where the portal can tell.</p><ul class="habits">' + items.map(function (it) {
      return '<li><span class="dot ' + (it[0] ? "pos" : "mid") + '"></span><span><b>' + it[1] + "</b>" + (it[3] ? ' <span class="pill plain">in the portal</span>' : "") + '<br><span class="m">' + it[2] + "</span></span></li>";
    }).join("") + "</ul></section>";
    return h + healthCard() + "</details>";
  }

  // Potential: managing other owners' homes (owners.html). Fee math in FundFinance.mgmt; the guesses live in RULES.MGMT.
  function mgmtCard() {
    var m = F.RULES.MGMT, rows = [5, 15, 25, 40, 60, 100, 150].map(function (n) { return F.mgmt(n); });
    var band = function (n) { return n < 10 ? "Not worth it on fees alone" : n < 35 ? "Sweet spot: our systems, our hours" : n < 80 ? "Trap: pay a coordinator, earn less" : "A real company (Sam licensed, full-time PM)"; };
    return '<section class="card grow" id="mgmtPot"><h2>Potential: manage homes for other owners</h2>' +
      '<p class="sub">From <a href="../owners.html" target="_blank" rel="noopener">the owners page</a>: ' + Math.round(m.pct * 100) + "% of rent collected + " + money(m.place) +
      " a placement. Guesses: " + money(m.rent) + " average rent, " + Math.round(m.split * 100) + "% to the brokerage, " + money(m.fixed) + "/yr fixed (E&amp;O, trust account, software), " + m.hrs + " of our hours a door a year.</p>" +
      '<div class="tbl-wrap"><table><thead><tr><th>Doors</th><th>Fees/yr</th><th>Staff</th><th>Net/yr</th><th>Our hrs/wk</th><th>$/our hr</th><th></th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + r.doors + "</td><td>" + money(r.fees) + "</td><td>" + (r.staff ? money(r.staff) : "—") + "</td><td><b>" + money(r.net) + "</b></td><td>" + (r.hours / 50).toFixed(1) + "</td><td>" + money(r.perHour) + '</td><td class="m">' + band(r.doors) + "</td></tr>"; }).join("") +
      "</tbody></table></div>" +
      '<ul class="habits">' + [
        ["Which homes", "Houses and duplexes renting $1,000+ in our buy-box zips, near homes we already run. Below $1,000 the 7% pays under $70 a month for the same work: add a $100/month minimum."],
        ["Joe's side first", "Management runs under Braun's license: Joe signs leases or supervises, owner money sits in a Braun trust account, and E&amp;O insurance is in place before the first owner signs."],
        ["Real payoff", "Fees stay small until ~100 doors. The bigger win is deal flow: owners tired of landlording sell to us first."],
        ["Stop sign", "Don't drift past ~35 doors without deciding to go all the way to 100+ with a hire and Sam's own license."]
      ].map(function (x) { return '<li><span class="dot mid"></span><span><b>' + x[0] + '</b><br><span class="m">' + x[1] + "</span></span></li>"; }).join("") + "</ul></section>";
  }

  // Strategy to 50: the same homes, loans and cash run forward under every plan (FundFinance.plans), with the
  // assumptions on sliders. The controls render once; moving one redraws only the results (#stratOut) and the house map.
  var STRAT0 = { rent: 3, value: 3, cost: 3.5, repairs: 5, draw: 0, buyRate: 7.25, buyPrice: 155000, buyRent: 1400, refi: false, refiRate: 6.25, target: 8250, perYear: 0.5, flip: 0, payFrom: 2041, vacancy: 5, portRisk: 1000, portClimb: 5, projOver: 25, projLeft: 20000, projTheft: 5, projLoss: 30000,
    insGrowth: 5, cashRate: 3.5, resetRate: 7.25, mktBump: 3, keepOwner: true, ckValue: 155000, ckAllIn: 103000, ckRent: 1400, egLtv: 30, egDraw: 4, egRet: 6, egOrd: 26.4, egCg: 23.2 };
  var STRAT = Object.assign({ goal: "target", refiYear: 0, pick: "", hsort: "score" }, STRAT0), STRAT_FIN = null;
  try { Object.assign(STRAT, JSON.parse(localStorage.getItem("stratView")) || {}); } catch (e) {}
  if (STRAT.target === 5000) STRAT.target = STRAT0.target; // Dec 2026: goal raised from $5,000 to $300k a year for the Fund in 2040
  var STRAT_IN = [
    ["rent", "Rent growth", 0, 6, 0.25, "%/yr"], ["value", "Home values", 0, 6, 0.25, "%/yr"], ["cost", "Cost growth", 1, 7, 0.25, "%/yr"],
    ["insGrowth", "Insurance growth", 0, 15, 0.5, "%/yr"], ["resetRate", "Rate when Bippus notes reset", 5, 11, 0.125, "%"], ["cashRate", "Cash in the bank earns", 0, 6, 0.25, "%/yr"],
    ["mktBump", "Rents to market: raise", 0, 15, 0.5, "% of rent"],
    ["repairs", "Extra repairs set-aside", 0, 12, 0.5, "% of rent"], ["vacancy", "Vacancy and turnover", 0, 15, 0.5, "% of rent"], ["draw", "We take out each year", 0, 60000, 2500, "$"],
    ["buyRate", "Loan rate on a new buy", 4, 9.5, 0.125, "%"], ["buyPrice", "New buy: value once fixed up", 60000, 250000, 5000, "$"], ["buyRent", "New buy: rent", 800, 2500, 25, "$/mo"],
    ["target", "Goal at 50, each of us (today's dollars)", 1000, 15000, 500, "$/mo"], ["perYear", "Buy-fix-refis a year", 0, 2, 0.5, "homes/yr"], ["flip", "Flip profit a year", 0, 60000, 2500, "$"],
    ["payFrom", "Start paying us out", 2027, 2041, 1, "yr"],
    ["portRisk", "Portfolio risk + hassle, per home (all homes)", 0, 5000, 100, "$/yr"], ["portClimb", "…rises for every home with each one we add", 0, 20, 1, "%"],
    ["projOver", "Project: chance it leaves cash in", 0, 100, 5, "%"], ["projLeft", "…cash left in when it does", 0, 60000, 2500, "$"],
    ["projTheft", "Project: chance a contractor takes money", 0, 30, 1, "%"], ["projLoss", "…lost when that happens", 0, 100000, 5000, "$"],
    ["egLtv", "Small refi: borrow", 10, 60, 5, "% of value"], ["egDraw", "Invested cash we spend a year", 2, 7, 0.5, "%"], ["egRet", "Invested cash earns", 2, 10, 0.5, "%/yr"],
    ["egOrd", "Tax on rent (federal + Indiana + county)", 10, 45, 0.5, "%"], ["egCg", "Tax on gains (incl. 3.8% NIIT + state)", 10, 35, 0.5, "%"],
  ];
  // The goal slider is per owner, per month, in today's dollars; the plan math wants the Fund's free cash a year at 50.
  function stratTarget(y0) { return STRAT.target * 2 * 12 * Math.pow(1.03, F.RULES.TARGET_YEAR - y0); }
  function stratSave() { try { localStorage.setItem("stratView", JSON.stringify(STRAT)); } catch (e) {} }
  function stratInput(FIN) {
    var Rl = F.RULES, t = FIN.R.total, now = new Date(), y0 = now.getFullYear() + (now.getMonth() >= 9 ? 1 : 0);
    var loans = FIN.R.homes.filter(function (x) { return x.balance > 0 && x.rate != null; })
      .map(function (x) {
        // A note with 20 years or less left is one of Bippus's commercial notes: it reprices every 5 years from its start.
        var matY = now.getFullYear() + Math.round((x.monthsLeft || 0) / 12), resets = [];
        if (x.monthsLeft && x.monthsLeft <= 240) for (var k = 1; k < 4; k++) { var ry = matY - 20 + Rl.RESET.every * k; if (ry >= y0) resets.push(ry); }
        return { name: x.name, balance: x.balance, rate: x.rate, payment: x.payment, months: x.monthsLeft, resets: resets };
      })
      .concat((FIN.bsRows || []).filter(function (r) { return r.kind === "debt" && r.amount > 0 && r.rate != null; })
        .map(function (r) { return { name: r.item, balance: r.amount, rate: r.rate, payment: 0 }; }));
    if (!t.income || !loans.length) return null;
    var st = STRAT;
    // Rent: every unit's current rent for a full year, less the vacancy we expect (this year's actual is shown on the slider).
    var roll = t.income + (t.vacancy || 0), income = roll ? roll * (1 - st.vacancy / 100) : t.income;
    // Tax and insurance come out of opex so they can grow at their own rates; shared costs (General Business, less the
    // insurance already spread over the homes) go back in.
    // The plan starts next year, so next year's tax counts where the county's new value is on file.
    var tax = FIN.R.homes.reduce(function (a, x) { return a + (x.nextTax && x.nextTaxYear === y0 ? x.nextTax : x.tax || 0); }, 0), ins = FIN.R.homes.reduce(function (a, x) { return a + (x.insurance || 0); }, 0);
    return { year: y0, income: income, vacancy: st.vacancy / 100, opex: t.income - t.noi - tax - ins + (FIN.overhead || 0) + income * st.repairs / 100,
      tax: tax, ins: ins, taxGrowth: st.value / 100, insGrowth: st.insGrowth / 100, cashRate: st.cashRate / 100, resetRate: st.resetRate / 100, cash: Math.max(0, FIN.res.free || 0), loans: loans, value: t.value,
      rentGrowth: st.rent / 100, costGrowth: st.cost / 100, appreciation: st.value / 100,
      buy: Object.assign({}, Rl.BUY, { rate: st.buyRate / 100, price: st.buyPrice, rent: st.buyRent }), flip: st.flip, ncoop: Object.assign({}, Rl.NCOOP, { perYear: st.perYear }), risk: { perHome: st.portRisk, climb: st.portClimb / 100, homes0: FIN.R.homes.length },
      project: { overPct: st.projOver / 100, overAmt: st.projLeft, theftPct: st.projTheft / 100, theftAmt: st.projLoss },
      refi: st.refi ? { year: st.refiYear || y0 + 1, rate: st.refiRate / 100, min: st.refiRate / 100 + 0.005 } : null };
  }
  function planId(p) { return [p.grow, p.until || "", p.buyUntil || ""].join(":"); }
  function planSay(o, T) {
    var p = o.plan, n = o.atT.homesBought, homes = n + " home" + (n === 1 ? "" : "s"), pace = STRAT.perYear >= 1 ? STRAT.perYear + " a year" : "one every " + (1 / STRAT.perYear) + " years";
    var d = p.draw > 0 ? "Take " + money(p.draw) + " a year out, and " : "";
    var say = p.grow === "none" ? (p.keepUntil >= T ? "Coast: buy nothing, make the normal loan payments, and let the cash pile up in the bank" : "Make the normal loan payments and pay out what's left each year")
      : p.grow === "paydown" ? (d ? d + "put every other" : "Put every") + " spare dollar on the loans " + (p.until >= T ? "until 50" : "through " + p.until + ", then pay it out")
      : p.grow === "ncoop" ? (d ? d + "buy" : "Buy") + " no-cash-out homes, " + pace + ", through " + p.until + " (" + homes + "), and put spare cash on the loans" + (p.until >= T ? "" : ", then pay it out")
      : p.grow === "buy-then-paydown" ? (d ? d + "buy" : "Buy") + " homes with spare cash through " + p.buyUntil + " (" + homes + "), then put every spare dollar on the loans"
      : (d ? d + "buy" : "Buy") + " homes with 25% down from spare cash through " + p.until + " (" + homes + ")" + (p.until >= T ? "" : ", then pay it out");
    return d ? say.charAt(0).toUpperCase() + say.slice(1) : say;
  }
  function strategyCard(FIN) {
    STRAT_FIN = FIN;
    var s = stratInput(FIN);
    if (!s) return "";
    if (!STRAT.refiYear) STRAT.refiYear = s.year + 1;
    var ctl = STRAT_IN.map(function (c) {
      return '<label class="st-in"><span>' + c[1] + ' <b data-st-out="' + c[0] + '">' + stratFmt(c, STRAT[c[0]]) + '</b></span><input type="range" data-st="' + c[0] + '" min="' + c[2] + '" max="' + c[3] + '" step="' + c[4] + '" value="' + STRAT[c[0]] + '"></label>';
    }).join("");
    var goal = function (k, l) { return '<button type="button" data-st-goal="' + k + '" aria-pressed="' + (STRAT.goal === k) + '">' + l + "</button>"; };
    return '<section class="card grow" id="strategyCard"><div class="today-head"><div><h2>Strategy to 50</h2><p class="sub">Every plan we could run, from today\'s homes, loans, rent and free cash to ' + F.RULES.TARGET_YEAR + ', the year Sam turns 50. Owner loans count as debt.</p></div>' +
      '<span class="seg" role="group" aria-label="Best for">' + goal("target", "Hit our goal") + goal("income", "Most income at 50") + goal("cash", "Most cash by 60") + goal("equity", "Most equity at 50") + "</span></div>" +
      '<div id="stratOut">' + stratOut() + "</div>" +
      '<details class="st-ctl"' + (STRAT.open ? " open" : "") + ' data-st-open><summary>Change the assumptions</summary><div class="st-grid">' + ctl +
      '<label class="st-in st-chk"><span><input type="checkbox" data-st="refi"' + (STRAT.refi ? " checked" : "") + '> Refinance loans above the new rate</span>' +
      '<span class="st-pair">to <input type="number" data-st="refiRate" min="3" max="9" step="0.125" value="' + STRAT.refiRate + '">% in <input type="number" data-st="refiYear" min="' + s.year + '" max="' + F.RULES.TARGET_YEAR + '" step="1" value="' + STRAT.refiYear + '"></span></label>' +
      '</div><p class="m">Vacancy: starts from every unit\'s current rent for a full year, then takes this share off' + (function () { var t = FIN.R.total, roll = t.income + (t.vacancy || 0); return roll && t.vacancy != null ? " (this year we lost about " + pct1(t.vacancy / roll) + " to empty months and late rent)" : ""; })() + '; most landlords plan on 5–8%. Repairs: what\'s booked on the P&amp;L plus this share of rent for roofs, furnaces and turnovers (older homes run 8–10% all in). A new buy puts ' + Math.round(F.RULES.BUY.cashPct * 100) + "% of the price down, borrows " + Math.round(F.RULES.BUY.loanPct * 100) + "% over " + F.RULES.BUY.years + " years, and runs " + Math.round(F.RULES.BUY.opexPct * 100) + "% of rent in costs. <button type=\"button\" class=\"act\" data-st-reset>Reset</button></p></details></section>" +
      scLab() + '<div id="houseHeat">' + houseHeat() + "</div>";
  }
  function stratFmt(c, v) { return c[5] === "yr" ? (+v > F.RULES.TARGET_YEAR ? "after 50 (everything goes back in)" : "in " + v) : c[5] === "$" ? money(+v) : c[5] === "$/mo" ? money(+v) + "/mo" : c[5] === "$/yr" ? money(+v) + "/yr" : (+v) + (c[5].charAt(0) === "%" ? c[5] : " " + c[5]); }
  var STRAT_RUN = null;
  function stratOut() {
    var FIN = STRAT_FIN, s = stratInput(FIN), T = F.RULES.TARGET_YEAR;
    var P = F.plans(s, T, STRAT.goal, STRAT.draw, stratTarget(s.year), STRAT.payFrom), best = P[0];
    var find = function (fn) { return P.filter(fn)[0]; };
    var coast = find(function (o) { return o.plan.grow === "none"; });
    var cmp = [best, find(function (o) { return o.plan.grow === "paydown"; }), find(function (o) { return o.plan.grow === "buy-then-paydown"; }),
      find(function (o) { return o.plan.grow === "paydown" && o.plan.until === T; }), find(function (o) { return o.plan.grow === "buy" && o.plan.until === T; }), find(function (o) { return o.plan.grow === "ncoop"; }), coast]
      .filter(function (o, i, a) { return o && a.indexOf(o) === i; });
    var sel = find(function (o) { return planId(o.plan) === STRAT.pick; }) || best;
    STRAT_RUN = sel;
    var r = sel.r, y1 = r.years[0], real = function (n) { return n / Math.pow(1.03, T - s.year); };
    var loanBy = {}; r.loans.forEach(function (l) { loanBy[l.name] = l; });
    var freed = function (name) { var l = loanBy[name], o = (s.loans.filter(function (x) { return x.name === name; })[0]) || l; return o.payment ? o.payment : o.balance * o.rate / 12; };
    // This year, in plain steps.
    var now = [];
    if (y1.paidOut > 0) now.push("Pay out about " + money(y1.paidOut / 12) + " a month (" + money(y1.paidOut) + " for the year).");
    if (y1.mode === "paydown" && y1.ev.extra.length) now.push("Send about " + money(y1.ev.extra[0].amount / 12) + " a month extra to <b>" + esc(y1.ev.extra[0].name) + "</b>" +
      (function (n) { var o = s.loans.filter(function (x) { return x.name === n; })[0]; return o ? " (" + pct1(o.rate) + ", " + money(o.balance) + " owed)" : ""; })(y1.ev.extra[0].name) + ". It frees the most monthly payment per dollar.");
    if (y1.mode === "ncoop") now.push((y1.ev.buys ? "Buy " + (y1.ev.buys > 1 ? y1.ev.buys + " homes" : "a home") : "Line up a home") + " under value (all in ≤ " + Math.round(F.RULES.NCOOP.ltv * 100) + "% of what it appraises at once fixed), rehab it and refi so the new loan repays all our cash. Keep about " + money(s.buy.price * F.RULES.NCOOP.bridge) + " free to carry it until the refi.");
    if (y1.mode === "buy") now.push(y1.ev.buys ? (y1.ev.buys > 1 ? "Buy " + y1.ev.buys + " homes that meet" : "Buy a home that meets") + " the buy box (about " + money(s.buy.price) + " all in, " + money(s.buy.rent) + "/mo rent)." :
      "Save the " + money(y1.freeCash) + " toward a down payment (" + money(s.buy.price * s.buy.cashPct) + " per home). Pass on anything that doesn't beat the numbers below.");
    if (STRAT.flip > 0) now.push("The plan counts on " + money(STRAT.flip) + " a year of flip profit, after every carrying cost. Count only what's left after interest, utilities, tax and insurance while we hold it; if flips don't clear that, set this back to $0.");
    if (s.cash > 0 && y1.mode !== "none") now.push(money(s.cash) + " already free above the reserve goes in on day one.");
    now.push("Keep the reserve on Money untouched, and raise rent at each renewal (the plan assumes " + STRAT.rent + "% a year).");
    // Milestones: buys, payoffs, the switch, debt-free, 50.
    var ms = [], lastMode = y1.mode;
    r.years.forEach(function (x) {
      if (x.year > T + 2) return;
      if (x.mode !== lastMode && x.year > s.year) ms.push([x.year, x.mode === "paydown" ? "Stop buying; every spare dollar goes on the loans" : x.mode === "none" ? "Start paying out all free cash" : "Start buying", ""]);
      lastMode = x.mode;
      if (x.ev.buys) ms.push([x.year, "Buy " + x.ev.buys + " home" + (x.ev.buys > 1 ? "s" : ""), ""]);
      x.ev.off.forEach(function (n) { if (!/^Home bought/.test(n)) ms.push([x.year, esc(n) + " paid off", "+" + money(freed(n)) + "/mo"]); });
      if (x.debt < 1 && x === r.years.filter(function (z) { return z.debt < 1; })[0]) ms.push([x.year, "<b>Debt-free</b>", money(x.freeCash) + "/yr"]);
      if (x.year === T) ms.push([x.year, "<b>Sam turns 50</b>", money(x.freeCash) + "/yr"]);
    });
    var h = '<div class="st-plan"><p class="st-k">' + (sel === best ? "The plan" : "Looking at") + '</p><p class="st-say">' + planSay(sel, T) + ".</p>" +
      '<section class="kpis k4">' + kpi("Free cash, " + s.year, money(y1.freeCash), "after loan payments and repairs") +
      kpi("Each of us at 50", '<span class="' + (sel.atT.freeCash >= stratTarget(s.year) ? "pos" : "neg") + '">' + money(real(sel.atT.freeCash) / 24) + "</span>", "a month, today's dollars; goal " + money(STRAT.target) + "/mo (" + money(sel.atT.freeCash) + "/yr for the Fund)") +
      kpi(sel.debtFree ? "Debt-free" : "Owed at 50", sel.debtFree ? String(sel.debtFree) : money(sel.atT.debt), sel.debtFree ? "every loan, owner loans too" : "of " + money(s.loans.reduce(function (a, l) { return a + l.balance; }, 0)) + " today") +
      kpi("Paid out before 50", money(sel.outT), "to the two of us, " + s.year + "–" + T) + "</section>" +
      (sel !== best ? '<p class="m">Best for this goal is: ' + planSay(best, T) + '. <button type="button" class="act" data-st-pick="">Show the best plan</button></p>' : "") + "</div>";
    h += '<div class="st-two"><div><h3>This year</h3><ol class="plan">' + now.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ol></div>" +
      '<div><h3>Milestones</h3><ul class="st-ms">' + ms.slice(0, 14).map(function (m) { return "<li><b>" + m[0] + "</b><span>" + m[1] + "</span><span class=\"m\">" + m[2] + "</span></li>"; }).join("") + "</ul></div></div>";
    h += '<h3>Compare plans</h3><p class="m">Tap a plan to see it above.</p><div class="tbl-wrap"><table class="fin-t st-cmp"><thead><tr><th>Plan</th><th>A year at 50</th><th>Paid out before 50</th><th>Owed at 50</th><th>Equity at 50</th><th>Paid out by 60</th></tr></thead><tbody>' +
      cmp.map(function (o) {
        return '<tr data-st-pick="' + planId(o.plan) + '" class="' + (o === sel ? "on" : "") + '" tabindex="0"><td>' + (o === best ? '<span class="pill pos">Best</span> ' : "") + planSay(o, T) + (o.early ? ' <span class="m">(pays us out before ' + (STRAT.payFrom > T ? "50" : STRAT.payFrom) + ")</span>" : "") + "</td><td>" + money(o.atT.freeCash) + "</td><td>" + money(o.outT) +
          "</td><td>" + money(o.atT.debt) + "</td><td>" + money(o.atT.equity) + "</td><td>" + money(o.out10) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    // Loans: normal payoff vs this plan.
    var hm = {}; FIN.R.homes.forEach(function (x) { hm[x.name] = x; });
    var rows = r.loans.filter(function (l) { return !/^Home bought/.test(l.name); }).sort(function (a, b) { return (a.off || 9999) - (b.off || 9999); });
    h += '<details class="st-ctl"><summary>Loan payoff schedule</summary><div class="tbl-wrap"><table class="fin-t"><thead><tr><th>Loan</th><th>Rate</th><th>Owed today</th><th>On schedule</th><th>This plan</th><th>Frees</th></tr></thead><tbody>' +
      rows.map(function (l) {
        var o = s.loans.filter(function (x) { return x.name === l.name; })[0] || l, x = hm[l.name];
        var sched = !o.payment ? "never (interest-only)" : x && x.monthsLeft != null ? String(s.year + Math.ceil(x.monthsLeft / 12) - 1) : "—";
        return "<tr><td>" + esc(l.name) + (l.refi ? ' <span class="m">refinanced</span>' : "") + "</td><td>" + pct1(o.rate) + "</td><td>" + money(o.balance) + "</td><td>" + sched + "</td><td><b>" + (l.off || "after " + (T + 10)) + "</b></td><td>" + money(freed(l.name)) + "/mo</td></tr>";
      }).join("") + "</tbody></table></div></details>";
    // Year by year.
    h += '<details class="st-ctl"><summary>Year by year</summary><div class="tbl-wrap"><table class="fin-t"><thead><tr><th>Year</th><th>Free cash</th><th>Paid out</th><th>Where the rest goes</th><th>Paid off</th><th>Owed after</th></tr></thead><tbody>' +
      r.years.filter(function (x) { return x.year <= T + 5; }).map(function (x) {
        var go = x.mode === "ncoop" ? (x.ev.buys ? "Bought " + x.ev.buys + " (no cash left in)" : "") + (x.ev.extra.length ? (x.ev.buys ? "; " : "") + x.ev.extra.map(function (e) { return esc(e.name) + " " + short(e.amount); }).join(", ") : "") : x.mode === "buy" ? (x.ev.buys ? "Bought " + x.ev.buys + " home" + (x.ev.buys > 1 ? "s" : "") : "Saved toward a down payment") :
          x.ev.extra.length ? x.ev.extra.map(function (e) { return esc(e.name) + " " + short(e.amount); }).join(", ") : x.mode === "none" ? "—" : "";
        return "<tr" + (x.year === T ? ' class="pl"' : "") + "><td>" + x.year + (x.year === T ? " (50)" : "") + "</td><td>" + money(x.freeCash) + "</td><td>" + money(x.paidOut) + "</td><td>" + go + "</td><td>" + x.ev.off.map(esc).join(", ") + "</td><td>" + money(x.debt) + "</td></tr>";
      }).join("") + "</tbody></table></div></details>";
    h += '<p class="m">What has to be true: rents +' + STRAT.rent + "%, costs +" + STRAT.cost + "%, values +" + STRAT.value + "% a year; repairs as booked plus " + STRAT.repairs +
      "% of rent; " + STRAT.vacancy + "% of rent lost to vacancy and turnover; portfolio risk " + money(STRAT.portRisk) + "/yr per home on every home, " + STRAT.portClimb + "% higher for all of them with each home we add; each buy expects " + money(STRAT.projOver / 100 * STRAT.projLeft) + " left in and " + money(STRAT.projTheft / 100 * STRAT.projLoss) + " lost (project risk); no income tax or management fees. A no-cash-out buy assumes the appraisal comes in; a low one leaves cash in the house. Loans from Sam pass through to real bank loans (the First Merchants line and the Highgate note at Bippus), so their interest is a real cost and they're paid down like any loan. Owner loans and bank loans are paid down by what frees the most monthly payment per dollar. Future dollars unless noted. Not financial advice.</p>";
    return h;
  }
  // Free cash a year, this plan against coasting, to 60. Plain SVG, colors from the page's tokens.
  // ----- Compare scenarios: up to four plans side by side on one big chart, each with its own knobs, redrawn as you drag.
  // Shared assumptions (rent growth, rates, payout year) come from Strategy to 50; each scenario sets what it buys.
  var SC_TYPES = { coast: "Coast: buy nothing", paydown: "Pay down the loans", ncoop: "No-cash-out buys", buy: "25% down buys" };
  var SC_METRICS = [["each", "Each of us / mo"], ["equity", "Equity"], ["held", "Cash in the bank"], ["debt", "Owed"]];
  var SC_COLORS = ["var(--bar-out)", "var(--pos)", "var(--blue)", "var(--brass)"];
  var SC0 = { metric: "each", real: true, list: [
    { type: "coast", on: true }, { type: "ncoop", perYear: 0.5, price: 155000, rent: 1400, flip: 0, on: true },
    { type: "buy", price: 130000, rent: 1450, flip: 0, on: true }, { type: "ncoop", perYear: 1, price: 130000, rent: 1450, flip: 0, on: false }] };
  var SC = JSON.parse(JSON.stringify(SC0)), SC_YEAR = null;
  try { var scSaved = JSON.parse(localStorage.getItem("scLab")); if (scSaved && scSaved.list && scSaved.list.length === 4) SC = scSaved; } catch (e) {}
  function scSave() { try { localStorage.setItem("scLab", JSON.stringify(SC)); } catch (e) {} }
  // homes: how many we buy before we stop; the top of the slider (SC_NOCAP) means as many as cash and pace allow by 50.
  var SC_NOCAP = 16;
  var SC_KNOBS = { homes: ["Homes we buy", 1, SC_NOCAP, 1], perYear: ["Houses a year", 0.5, 3, 0.5], price: ["House value, fixed up", 60000, 250000, 5000], rent: ["Rent", 800, 2500, 25], flip: ["Flip profit a year", 0, 60000, 2500] };
  function scKnobs(t) { return t === "ncoop" ? ["homes", "perYear", "price", "rent", "flip"] : t === "buy" ? ["homes", "price", "rent", "flip"] : t === "paydown" ? ["flip"] : []; }
  function scKnobFmt(k, v) { return k === "homes" ? (v >= SC_NOCAP ? "No limit" : v + " home" + (v === 1 ? "" : "s") + ", then stop") : k === "perYear" ? (v >= 1 ? v + " a year" : "1 every " + (1 / v) + " yrs") : k === "rent" ? money(v) + "/mo" : money(v); }
  // Run one scenario from today's books: the Strategy inputs with this scenario's house, pace and flips.
  function scRun(c) {
    var s = stratInput(STRAT_FIN); if (!s) return null;
    var x = Object.assign({}, s, { flip: c.flip || 0, buy: Object.assign({}, s.buy, { price: c.price || s.buy.price, rent: c.rent || s.buy.rent, valuePct: 1 }),
      ncoop: Object.assign({}, s.ncoop, { perYear: c.perYear || s.ncoop.perYear }) });
    var T = F.RULES.TARGET_YEAR, keep = STRAT.payFrom > 0 ? STRAT.payFrom - 1 : 0;
    var r = F.strategy(x, { grow: c.type === "coast" ? "none" : c.type, until: c.type === "coast" ? 0 : T, keepUntil: keep, draw: STRAT.draw, maxHomes: c.homes < SC_NOCAP ? c.homes : undefined }, T);
    return { y0: s.year, years: r.years };
  }
  function scVal(row, y0) {
    var m = SC.metric, v = m === "each" ? row.freeCash / 24 : m === "equity" ? row.equity : m === "held" ? row.held : row.debt;
    return SC.real ? v / Math.pow(1.03, row.year - y0) : v;
  }
  function scAxis(v) { var a = Math.abs(v); return (v < 0 ? "−" : "") + (a >= 1e6 ? "$" + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M" : a >= 1000 ? "$" + Math.round(a / 1000) + "k" : "$" + Math.round(a)); }
  function scNice(max) { var p = Math.pow(10, Math.floor(Math.log10(max || 1))), f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
  function scCard(c, i) {
    var opts = Object.keys(SC_TYPES).map(function (k) { return '<option value="' + k + '"' + (c.type === k ? " selected" : "") + ">" + SC_TYPES[k] + "</option>"; }).join("");
    var knobs = scKnobs(c.type).map(function (k) {
      var d = SC_KNOBS[k], v = c[k] != null ? c[k] : (k === "flip" ? 0 : k === "homes" ? SC_NOCAP : k === "perYear" ? 0.5 : k === "price" ? STRAT.buyPrice : STRAT.buyRent); c[k] = v;
      return '<label class="sc-k"><span>' + d[0] + ' <b data-sc-out="' + i + ":" + k + '">' + scKnobFmt(k, v) + '</b></span><input type="range" data-sc="' + i + ":" + k + '" min="' + d[1] + '" max="' + d[2] + '" step="' + d[3] + '" value="' + v + '"></label>';
    }).join("");
    return '<div class="sc-card' + (c.on ? "" : " off") + '" style="--c:' + SC_COLORS[i] + '" data-sc-card="' + i + '">' +
      '<div class="sc-top"><button type="button" class="sc-on" data-sc-on="' + i + '" aria-pressed="' + !!c.on + '" aria-label="Show scenario ' + "ABCD"[i] + ' on the chart"><span class="sc-sw' + (i === 0 ? " dash" : "") + '"></span>' + "ABCD"[i] + "</button>" +
      '<select data-sc-type="' + i + '" aria-label="Scenario ' + "ABCD"[i] + ' plan">' + opts + "</select></div>" +
      '<p class="sc-val"><b data-sc-val="' + i + '">—</b><span class="m" data-sc-sub="' + i + '"></span></p>' +
      (knobs || '<p class="m sc-none">Today\'s homes, normal loan payments, and cash piling up in the bank.</p>') + "</div>";
  }
  function scLab() {
    if (!STRAT_FIN || !stratInput(STRAT_FIN)) return "";
    var seg = function (attr, k, l, on) { return '<button type="button" ' + attr + '="' + k + '" aria-pressed="' + on + '">' + l + "</button>"; };
    return '<section class="card grow" id="scLab"><div class="today-head"><div><h2>Compare scenarios</h2><p class="sub">Change any scenario and the chart redraws as you drag. Drag across the chart to read any year. Rent growth, costs, loan rate and when we start paying ourselves come from <i>Change the assumptions</i> above.</p></div></div>' +
      '<div class="sc-bar"><span class="seg" role="group" aria-label="Show">' + SC_METRICS.map(function (m) { return seg("data-sc-metric", m[0], m[1], SC.metric === m[0]); }).join("") + "</span>" +
      '<span class="seg" role="group" aria-label="Dollars">' + seg("data-sc-real", "1", "Today's $", SC.real) + seg("data-sc-real", "0", "Future $", !SC.real) + "</span></div>" +
      '<p class="sc-read" id="scRead"></p><div class="sc-plot" id="scPlot"></div>' +
      '<div class="sc-cards" id="scCards">' + SC.list.map(scCard).join("") + "</div>" + '<div class="sc-sweet" id="scSweet"></div>' +
      '<p class="m">Equity is what the homes are worth minus every loan (Sam\'s too), plus cash. "Each of us / mo" is the Fund\'s cash flow after loan payments, split two ways; while we take nothing out it stays in the business. <button type="button" class="act" data-sc-reset>Reset scenarios</button></p></section>';
  }
  function scDraw() {
    var box = $("scPlot"); if (!box || !STRAT_FIN) return;
    var T = F.RULES.TARGET_YEAR, runs = SC.list.map(function (c) { return c.on ? scRun(c) : null; });
    var first = runs.filter(Boolean)[0];
    scSweet();
    // Cards: each scenario's number at the year being read, and a one-line summary at 50.
    var yr = SC_YEAR || T;
    SC.list.forEach(function (c, i) {
      var r = runs[i] || scRun(c), row = r && r.years.filter(function (x) { return x.year === yr; })[0], at = r && r.years[r.years.length - 1];
      var v = $q('[data-sc-val="' + i + '"]'), sub = $q('[data-sc-sub="' + i + '"]');
      if (v && row) v.textContent = money(Math.round(scVal(row, r.y0))) + (SC.metric === "each" ? "/mo" : "");
      if (sub && at) sub.textContent = " in " + yr + " · " + (at.homesBought ? at.homesBought + " homes bought by 50" : "no homes bought");
    });
    if (!first) { box.innerHTML = '<p class="m sc-empty">Turn on a scenario below to see it here.</p>'; $("scRead").textContent = ""; return; }
    var W = Math.max(300, box.clientWidth || 640), H = Math.round(Math.min(400, Math.max(240, W * 0.45))), L = 54, R = 14, Tp = 14, B = 26;
    var years = first.years.map(function (x) { return x.year; }), n = years.length - 1;
    var all = []; runs.forEach(function (r) { if (r) r.years.forEach(function (x) { all.push(scVal(x, r.y0)); }); });
    var goal = SC.metric === "each" ? (SC.real ? STRAT.target : null) : null;
    if (goal) all.push(goal);
    var lo = Math.min(0, Math.min.apply(null, all)), hi = Math.max.apply(null, all) || 1, step = scNice((hi - lo) / 4);
    hi = Math.ceil(hi / step) * step; lo = Math.floor(lo / step) * step;
    var X = function (i) { return L + (W - L - R) * i / n; }, Y = function (v) { return Tp + (H - Tp - B) * (hi - v) / (hi - lo || 1); };
    var g = "";
    for (var t = lo; t <= hi + 1e-6; t += step) g += '<line class="gr" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t) + '" y2="' + Y(t) + '"/><text x="' + (L - 8) + '" y="' + (Y(t) + 4) + '" text-anchor="end">' + scAxis(t) + "</text>";
    var every = W < 480 ? 3 : 2;
    years.forEach(function (y, i) { if ((i % every === 0 && n - i >= every) || i === n) g += '<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + (i === n ? "50" : y) + "</text>"; });
    if (goal) g += '<line class="goal" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(goal) + '" y2="' + Y(goal) + '"/><text class="goal-l" x="' + (L + 6) + '" y="' + (Y(goal) - 6) + '">Goal ' + money(goal) + "/mo each</text>";
    // Draw the shown scenarios, coast first so the plans sit on top.
    runs.forEach(function (r, i) {
      if (!r) return;
      g += '<path class="ln' + (i === 0 ? " dash" : "") + '" style="stroke:' + SC_COLORS[i] + '" d="' + r.years.map(function (x, k) { return (k ? "L" : "M") + X(k).toFixed(1) + " " + Y(scVal(x, r.y0)).toFixed(1); }).join(" ") + '"/>';
    });
    var yi = years.indexOf(yr), cx = X(yi);
    g += '<line class="scrub" x1="' + cx + '" x2="' + cx + '" y1="' + Tp + '" y2="' + (H - B) + '"/>';
    runs.forEach(function (r, i) { if (r) g += '<circle cx="' + cx + '" cy="' + Y(scVal(r.years[yi], r.y0)) + '" r="5" style="fill:' + SC_COLORS[i] + '"/>'; });
    var label = SC_METRICS.filter(function (m) { return m[0] === SC.metric; })[0][1];
    box.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" tabindex="0" role="img" aria-label="' + label + ' by year for each scenario. Use the arrow keys to read a year.">' + g + "</svg>";
    $("scRead").innerHTML = "<b>" + (yr === T ? yr + " (Sam turns 50)" : yr) + "</b> · " + label + (SC.real ? " in today's dollars" : "");
  }
  // Sweet spot: the same no-cash-out house bought 0, 1, 2… times (one a year, then stop), each of us at 50 after the
  // risk and hassle of every added home. Income climbs with homes; risk climbs faster; the top bar is where they cross.
  function scSweet() {
    var box = $("scSweet"); if (!box) return;
    var s = stratInput(STRAT_FIN); if (!s) { box.innerHTML = ""; return; }
    var c = SC.list.filter(function (x) { return x.type === "ncoop"; })[0] || { price: STRAT.buyPrice, rent: STRAT.buyRent, flip: 0 };
    var T = F.RULES.TARGET_YEAR, keep = STRAT.payFrom > 0 ? STRAT.payFrom - 1 : 0, d = Math.pow(1.03, T - s.year);
    var x = Object.assign({}, s, { flip: c.flip || 0, buy: Object.assign({}, s.buy, { price: c.price, rent: c.rent, valuePct: 1 }), ncoop: Object.assign({}, s.ncoop, { perYear: 1 }) });
    var bars = [];
    for (var n = 0; n <= 12; n++) {
      var r = F.strategy(x, { grow: "ncoop", until: T, keepUntil: keep, draw: STRAT.draw, maxHomes: n }, T);
      bars.push({ n: r.at.homesBought, v: scVal(r.at, s.year), risk: r.at.risk / 24 / d });
    }
    bars = bars.filter(function (b, i) { return i === 0 || b.n !== bars[i - 1].n; }); // pace or cash can cap how many fit before 50
    var low = SC.metric === "debt", best = bars.reduce(function (a, b) { return (low ? b.v < a.v - 1 : b.v > a.v + 1) ? b : a; }, bars[0]);
    var mName = SC_METRICS.filter(function (m) { return m[0] === SC.metric; })[0][1].toLowerCase(), unit = SC.metric === "each" ? "/mo each" : "";
    var max = Math.max.apply(null, bars.map(function (b) { return b.v; }).concat([1])), min = Math.min(0, Math.min.apply(null, bars.map(function (b) { return b.v; })));
    var W = Math.max(300, box.clientWidth || 640), H = 170, L = 8, B = 22, bw = (W - L * 2) / bars.length;
    var Y = function (v) { return 18 + (H - B - 18) * (max - v) / (max - min || 1); };
    var g = bars.map(function (b, i) {
      var x0 = L + i * bw + bw * 0.15, w = bw * 0.7, y = Y(Math.max(0, b.v)), h = Math.abs(Y(b.v) - Y(0));
      return '<rect class="' + (b === best ? "best" : "") + '" x="' + x0.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" rx="3"><title>' + b.n + " more homes: " + money(Math.round(b.v)) + unit + " at 50 (" + mName + ")</title></rect>" +
        (b === best || (W >= 480 && (i === 0 || i === bars.length - 1)) ? '<text x="' + (x0 + w / 2).toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle"' + (b === best ? ' class="best-l"' : "") + ">" + scAxis(b.v) + "</text>" : "") +
        '<text x="' + (x0 + w / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + b.n + "</text>";
    }).join("");
    var last = bars[bars.length - 1];
    box.innerHTML = '<h3>Sweet spot: how many more homes?</h3><p class="m">The no-cash-out house from scenario ' + (SC.list.indexOf(c) >= 0 ? "ABCD"[SC.list.indexOf(c)] : "settings") + " (" + money(c.price) + ", " + money(c.rent) + "/mo), bought one a year and then we stop. Each bar is <b>" + mName + "</b> at 50" + (SC.real ? " in today's dollars" : "") + " (switch it with the buttons above the big chart), after both kinds of risk: each buy's project risk (" + STRAT.projOver + "% chance of " + money(STRAT.projLeft) + " left in, " + STRAT.projTheft + "% chance of losing " + money(STRAT.projLoss) + ") and portfolio risk (" + money(STRAT.portRisk) + "/yr per home, every home " + STRAT.portClimb + "% riskier with each one we add). Set them under <i>Change the assumptions</i>.</p>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Each of us at 50 by homes added; best at ' + best.n + '">' + g + "</svg>" +
      '<p class="sc-sweet-say"><b>' + (best.n === 0 ? "No more homes" : best.n + " more home" + (best.n === 1 ? "" : "s")) + "</b> is the sweet spot for " + mName + ": " + money(Math.round(best.v)) + unit + " at 50" +
      (best.n < last.n ? ". Past that, each home adds more risk than it gives back." : best.n === last.n ? ". More still pays at these risk settings; raise the risk if that feels wrong." : "") +
      (SC.metric === "each" ? ' <span class="m">Cash flow at 50 jumps when a loan gets paid off just before 50, so bars next to each other can swing; equity is the steadier read.</span>' : "") + "</p>";
  }
  function $q(sel) { return document.querySelector(sel); }
  function scYearAt(e) {
    var svg = $q("#scPlot svg"); if (!svg) return null;
    var b = svg.getBoundingClientRect(), W = +svg.getAttribute("width"), x = (e.clientX - b.left) * W / b.width;
    var y0 = stratInput(STRAT_FIN).year, n = F.RULES.TARGET_YEAR - y0, i = Math.round((x - 54) / ((W - 68) / n));
    return y0 + Math.max(0, Math.min(n, i));
  }
  var scRaf = 0;
  function scQueue() { if (!scRaf) scRaf = requestAnimationFrame(function () { scRaf = 0; scDraw(); }); }
  document.addEventListener("input", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-sc"); if (!k) return;
    var p = k.split(":"), c = SC.list[+p[0]]; c[p[1]] = +e.target.value;
    var o = $q('[data-sc-out="' + k + '"]'); if (o) o.textContent = scKnobFmt(p[1], c[p[1]]);
    scSave(); scQueue();
  });
  document.addEventListener("change", function (e) {
    var i = e.target.getAttribute && e.target.getAttribute("data-sc-type"); if (i == null) return;
    SC.list[+i].type = e.target.value; SC.list[+i].on = true;
    var card = $q('[data-sc-card="' + i + '"]'); if (card) card.outerHTML = scCard(SC.list[+i], +i);
    var sel = $q('[data-sc-type="' + i + '"]'); if (sel) sel.focus();
    scSave(); scDraw();
  });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-sc-metric],[data-sc-real],[data-sc-on],[data-sc-reset]"); if (!t) return;
    if (t.hasAttribute("data-sc-metric")) SC.metric = t.getAttribute("data-sc-metric");
    else if (t.hasAttribute("data-sc-real")) SC.real = t.getAttribute("data-sc-real") === "1";
    else if (t.hasAttribute("data-sc-on")) { var c = SC.list[+t.getAttribute("data-sc-on")]; c.on = !c.on; t.setAttribute("aria-pressed", c.on); t.closest(".sc-card").classList.toggle("off", !c.on); }
    else { SC = JSON.parse(JSON.stringify(SC0)); var cs = $("scCards"); if (cs) cs.innerHTML = SC.list.map(scCard).join(""); }
    [].forEach.call(document.querySelectorAll("[data-sc-metric]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-sc-metric") === SC.metric); });
    [].forEach.call(document.querySelectorAll("[data-sc-real]"), function (b) { b.setAttribute("aria-pressed", (b.getAttribute("data-sc-real") === "1") === SC.real); });
    scSave(); scDraw();
  });
  // Read a year: drag (or hover) across the chart; it snaps back to 50 when you let go.
  document.addEventListener("pointermove", function (e) { if (!e.target.closest || !e.target.closest("#scPlot")) return; var y = scYearAt(e); if (y && y !== SC_YEAR) { SC_YEAR = y; scQueue(); } });
  document.addEventListener("pointerdown", function (e) { if (!e.target.closest || !e.target.closest("#scPlot")) return; var y = scYearAt(e); if (y) { SC_YEAR = y; scQueue(); } });
  ["pointerleave", "pointercancel"].forEach(function (ev) { document.addEventListener(ev, function (e) { if (e.target.id === "scPlot" || (e.target.closest && e.target.closest("#scPlot") && ev === "pointercancel")) { SC_YEAR = null; scQueue(); } }, true); });
  document.addEventListener("keydown", function (e) {
    if (!e.target.closest || !e.target.closest("#scPlot") || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault(); var y0 = stratInput(STRAT_FIN).year, T = F.RULES.TARGET_YEAR, y = SC_YEAR || T;
    SC_YEAR = Math.max(y0, Math.min(T, y + (e.key === "ArrowLeft" ? -1 : 1))); scDraw(); var svg = $q("#scPlot svg"); if (svg) svg.focus();
  });
  window.addEventListener("resize", scQueue);

  // Every home ranked, a heat map like the Favor Index: darker green is better within each column; red is losing money.
  // Total return on equity = cash flow + principal paid down + appreciation, over the equity sitting in the home.
  function heatRoe(x) {
    if (x.cashFlow == null || !(x.equity > 0) || x.value == null) return null;
    var prin = x.payment && x.balance > 0 && x.rate != null ? Math.max(0, x.payment * 12 - x.balance * x.rate) : 0;
    return (x.cashFlow + prin + x.value * F.RULES.MARKET_GROWTH) / x.equity;
  }
  var HEAT_COLS = [
    ["cf", "Cash flow / yr", function (x) { return x.cashFlow; }, money, 1], ["dscr", "Debt coverage", function (x) { return x.dscr; }, x2, 1],
    ["roe", "Return on equity", heatRoe, pct1, 1], ["cap", "Cap rate", function (x) { return x.cap; }, pct1, 1],
    ["yield", "Rent ÷ value", function (x) { return x.income != null && x.value ? x.income / x.value : null; }, pct1, 1],
    ["eq", "Equity", function (x) { return x.ltv == null ? null : 1 - x.ltv; }, pct1, 1], ["rate", "Loan rate", function (x) { return x.balance > 0 ? x.rate : 0; }, pct1, -1],
  ];
  // How much each column counts in Overall. "Expert mix" follows the usual investor order: cash flow and the bank's
  // safety margin first, then how hard the equity is working, then the property's own yield; equity cushion and rate last.
  var HEAT_PRESETS = {
    expert: ["Expert mix", { cf: 25, dscr: 20, roe: 20, cap: 15, yield: 10, eq: 5, rate: 5 }],
    cash: ["Cash flow first", { cf: 40, dscr: 30, roe: 0, cap: 15, yield: 15, eq: 0, rate: 0 }],
    wealth: ["Wealth first", { cf: 15, dscr: 0, roe: 40, cap: 15, yield: 0, eq: 20, rate: 10 }],
    even: ["Even", { cf: 10, dscr: 10, roe: 10, cap: 10, yield: 10, eq: 10, rate: 10 }],
  };
  function heatW() { return STRAT.hw || HEAT_PRESETS[STRAT.hpreset || "expert"][1]; }
  function houseHeat() {
    var FIN = STRAT_FIN; if (!FIN) return "";
    var homes = FIN.R.homes.filter(function (x) { return x.inPnl; });
    if (homes.length < 2) return "";
    var W = heatW(), wsum = HEAT_COLS.reduce(function (a, c) { return a + (W[c[0]] || 0); }, 0) || 1;
    var pct = {}; // percentile of each home in each column, 0 worst … 1 best
    HEAT_COLS.forEach(function (c) {
      var vals = homes.map(function (x) { var v = c[2](x); return v == null ? null : v * c[4]; }).filter(function (v) { return v != null; }).sort(function (a, b) { return a - b; });
      pct[c[0]] = function (x) { var v = c[2](x); if (v == null) return null; v *= c[4]; return vals.length < 2 ? 0.5 : vals.lastIndexOf(v) / (vals.length - 1); };
    });
    var order = {}; if (STRAT_RUN) STRAT_RUN.r.loans.filter(function (l) { return l.off; }).sort(function (a, b) { return a.off - b.off; }).forEach(function (l, i) { order[l.name] = { n: i + 1, year: l.off }; });
    var rows = homes.map(function (x) {
      var tw = 0, t = 0, weak = [];
      HEAT_COLS.forEach(function (c) { var p = pct[c[0]](x), w = W[c[0]] || 0; if (p == null || !w) return; t += p * w; tw += w; if (p < 0.3) weak.push([w, c[1].replace(" / yr", "")]); });
      if (x.cashFlow != null && x.cashFlow < 0) weak.unshift([999, "losing money"]);
      return { x: x, score: tw ? t / tw : 0, weak: weak.sort(function (a, b) { return b[0] - a[0]; }).slice(0, 2).map(function (w) { return w[1].toLowerCase(); }) };
    });
    var sk = STRAT.hsort || "score", col = HEAT_COLS.filter(function (c) { return c[0] === sk; })[0];
    rows.sort(function (a, b) { return col ? ((col[2](b.x) == null ? -1e9 : col[2](b.x) * col[4]) - (col[2](a.x) == null ? -1e9 : col[2](a.x) * col[4])) : b.score - a.score; });
    var tone = function (p) { return p == null ? "hmunset" : p < 0.2 ? "hm0" : p < 0.45 ? "hm1" : p < 0.7 ? "hm2" : p < 0.88 ? "hm3" : "hm4"; };
    var th = function (k, l, w) { return '<th class="' + (sk === k ? "sorted" : "") + (w === 0 ? " off" : "") + '"><button type="button" data-heat-sort="' + k + '">' + l + (w != null ? '<span class="hw">' + Math.round(w / wsum * 100) + "%</span>" : "") + "</button></th>"; };
    var preset = STRAT.hw ? "" : (STRAT.hpreset || "expert");
    var seg = '<span class="seg" role="group" aria-label="Rank by">' + Object.keys(HEAT_PRESETS).map(function (k) { return '<button type="button" data-heat-preset="' + k + '" aria-pressed="' + (preset === k) + '">' + HEAT_PRESETS[k][0] + "</button>"; }).join("") + "</span>";
    var sliders = HEAT_COLS.map(function (c) { return '<label class="st-in"><span>' + c[1] + ' <b data-heat-wout="' + c[0] + '">' + (W[c[0]] || 0) + '</b></span><input type="range" min="0" max="40" step="5" value="' + (W[c[0]] || 0) + '" data-heat-w="' + c[0] + '"></label>'; }).join("");
    return '<section class="card grow"><h2>House rankings</h2><p class="sub">Every home side by side. Each column is shaded against our other homes, so the bottom home is the weakest <i>of ours</i>, not necessarily a bad one. Overall weighs the columns by what matters most; pick a mix or set your own. Tap a column to sort by it.</p>' +
      '<div class="hm-bar">' + seg + (STRAT.hw ? ' <span class="m">Custom mix</span>' : "") + "</div>" +
      '<details class="st-ctl hm-w"' + (STRAT.hwOpen ? " open" : "") + ' data-heat-open><summary>Adjust what matters</summary><div class="st-grid">' + sliders + '</div><p class="m">Weights are relative: the % under each column is its share of Overall. Return on equity counts cash flow, principal paid down and ' + Math.round(F.RULES.MARKET_GROWTH * 100) + "% a year of appreciation, over the equity in the home.</p></details>" +
      '<div class="tbl-wrap"><table class="heat"><thead><tr><th>#</th><th></th>' + HEAT_COLS.map(function (c) { return th(c[0], c[1], W[c[0]] || 0); }).join("") + th("score", "Overall") + "<th>Holding it back</th><th>In the plan</th></tr></thead><tbody>" +
      rows.map(function (r, i) {
        var o = order[r.x.name];
        return '<tr><td class="rk">' + (i + 1) + '</td><td class="name">' + esc(r.x.name) + "</td>" + HEAT_COLS.map(function (c) {
          var v = c[2](r.x), p = pct[c[0]](r.x), cls = c[0] === "cf" && v < 0 ? "hmneg" : tone(p);
          return '<td class="cell ' + cls + ((W[c[0]] || 0) === 0 ? " off" : "") + '">' + (v == null ? "—" : c[3](v)) + "</td>";
        }).join("") + '<td class="cell ' + tone(r.score) + '">' + Math.round(r.score * 100) + '</td><td class="m">' + (r.weak.length ? esc(r.weak.join(", ")) : "—") + '</td><td class="m">' + (r.x.balance > 0 ? (o ? "Paid off " + o.year : "Still owed at 60") : "No loan") + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="hm-legend"><span class="st-sw hmneg"></span>Losing money <span class="st-sw hm0"></span>Weakest <span class="st-sw hm1"></span><span class="st-sw hm2"></span><span class="st-sw hm3"></span><span class="st-sw hm4"></span>Best · Faded columns count 0% in Overall. Cash flow uses this year\'s actual rent and costs.</p></section>';
  }
  function heatRedraw() { stratSave(); var hh = $("houseHeat"); if (hh) hh.innerHTML = houseHeat(); }
  document.addEventListener("input", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-heat-w"); if (!k || !STRAT_FIN) return;
    STRAT.hw = Object.assign({}, heatW()); STRAT.hw[k] = +e.target.value;
    // Keep the slider under the finger: redraw only the table and labels, not the controls.
    var o = document.querySelector('[data-heat-wout="' + k + '"]'); if (o) o.textContent = STRAT.hw[k];
    var hh = $("houseHeat"), tmp = document.createElement("div"); tmp.innerHTML = houseHeat();
    if (hh) { var a = hh.querySelector(".tbl-wrap"), b = tmp.querySelector(".tbl-wrap"); if (a && b) a.innerHTML = b.innerHTML; var s1 = hh.querySelector(".hm-bar"), s2 = tmp.querySelector(".hm-bar"); if (s1 && s2) s1.innerHTML = s2.innerHTML; }
    stratSave();
  });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-heat-preset]"); if (!t || !STRAT_FIN) return;
    STRAT.hpreset = t.getAttribute("data-heat-preset"); STRAT.hw = null; STRAT.hsort = "score"; heatRedraw();
  });
  document.addEventListener("toggle", function (e) { if (e.target.hasAttribute && e.target.hasAttribute("data-heat-open")) { STRAT.hwOpen = e.target.open; stratSave(); } }, true);
  function stratRedraw() { stratSave(); var pl = $("planOut"); if (pl) pl.innerHTML = planOut(); var eg = $("egOut"); if (eg) eg.innerHTML = egOut(); var kb = $("kbOut"); if (kb) kb.innerHTML = kbOut(); var o = $("stratOut"); if (o) o.innerHTML = stratOut(); var hh = $("houseHeat"); if (hh) hh.innerHTML = houseHeat(); scDraw(); }
  document.addEventListener("input", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-st");
    if (!k || !STRAT_FIN) return;
    STRAT[k] = e.target.type === "checkbox" ? e.target.checked : +e.target.value;
    var c = STRAT_IN.filter(function (x) { return x[0] === k; })[0];
    // The same setting can sit in the plan card and under Advanced: keep every copy in step.
    [].forEach.call(document.querySelectorAll('[data-st-out="' + k + '"]'), function (lab) { if (c) lab.textContent = stratFmt(c, STRAT[k]); });
    [].forEach.call(document.querySelectorAll('[data-st="' + k + '"]'), function (el) { if (el !== e.target) { if (el.type === "checkbox") el.checked = !!STRAT[k]; else el.value = STRAT[k]; } });
    stratRedraw();
  });
  document.addEventListener("toggle", function (e) { if (e.target.hasAttribute && e.target.hasAttribute("data-st-open")) { STRAT.open = e.target.open; stratSave(); } }, true);
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-st-goal],[data-st-pick],[data-heat-sort],[data-st-reset]");
    if (!t || !STRAT_FIN) return;
    if (t.hasAttribute("data-st-goal")) { STRAT.goal = t.getAttribute("data-st-goal"); STRAT.pick = "";
      [].forEach.call(document.querySelectorAll("[data-st-goal]"), function (b) { b.setAttribute("aria-pressed", b === t); }); }
    else if (t.hasAttribute("data-st-pick")) STRAT.pick = t.getAttribute("data-st-pick");
    else if (t.hasAttribute("data-heat-sort")) STRAT.hsort = t.getAttribute("data-heat-sort");
    else {
      Object.assign(STRAT, STRAT0, { pick: "", refiYear: 0 });
      STRAT_IN.forEach(function (c) { var i = document.querySelector('[data-st="' + c[0] + '"]'), l = document.querySelector('[data-st-out="' + c[0] + '"]'); if (i) i.value = STRAT[c[0]]; if (l) l.textContent = stratFmt(c, STRAT[c[0]]); });
      var ck = document.querySelector('[data-st="refi"]'); if (ck) ck.checked = false;
      var rr = document.querySelector('[data-st="refiRate"]'); if (rr) rr.value = STRAT.refiRate;
    }
    stratRedraw();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.matches && e.target.matches("tr[data-st-pick]")) e.target.click(); });

  var HEALTH = { data: null, loading: false, err: "" };
  function loadHealth(force) {
    if (HEALTH.loading || (HEALTH.data && !force)) return;
    HEALTH.loading = true; HEALTH.err = ""; drawHealth();
    FundAPI.run.withSuccessHandler(function (r) { HEALTH.loading = false; HEALTH.data = r; drawHealth(); })
      .withFailureHandler(function (e) { HEALTH.loading = false; HEALTH.err = errText(e); drawHealth(); }).getHealth();
  }
  function drawHealth() { var el = $("healthCard"); if (el) el.outerHTML = healthCard(); }
  function healthCard() {
    var h = '<section class="card grow" id="healthCard"><div class="today-head"><div><h2>Connections</h2><p class="sub">Every outside system the portal leans on, tried live. Nothing here sends a text or spends a paid lookup.</p></div>' +
      '<button type="button" class="act" data-health' + (HEALTH.loading ? " disabled" : "") + ">" + (HEALTH.loading ? "Checking…" : "Check now") + "</button></div>";
    var serverV = HEALTH.data ? HEALTH.data.version : LAST && LAST.codeVersion;
    var rows = [];
    rows.push({ name: "Server code (Apps Script)", status: serverV === SERVER_VERSION ? "ok" : "fail",
      detail: serverV === SERVER_VERSION ? "Up to date (" + SERVER_VERSION + ")" : "Live server is " + (serverV || "an older version") + "; this page expects " + SERVER_VERSION + ". Deploy Code.gs (owner-dashboard/README.md, Automatic deploys)." });
    if (HEALTH.err) h += '<p class="err">' + esc(HEALTH.err) + "</p>";
    if (HEALTH.data) rows = rows.concat(HEALTH.data.checks);
    else if (!HEALTH.err) h += '<p class="empty">' + (HEALTH.loading ? "Checking each connection…" : "Not checked yet.") + "</p>";
    var label = { ok: "Working", warn: "Check", fail: "Down" }, cls = { ok: "pos", warn: "mid", fail: "neg" };
    h += '<ul class="health">' + rows.map(function (c) {
      return '<li><span class="pill ' + cls[c.status] + '">' + label[c.status] + "</span><span><b>" + esc(c.name) + '</b><br><span class="m">' + esc(c.detail) + (c.ms ? " · " + c.ms + " ms" : "") + "</span></span></li>";
    }).join("") + "</ul>";
    if (HEALTH.data) h += '<p class="m">Checked ' + new Date(HEALTH.data.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + ". Innago and Zillow have no API: rent comes in through Innago's payment emails (checked above) and applications stay on Zillow.</p>";
    return h + "</section>";
  }
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-health]")) loadHealth(true); });

  // ---------- Taxes: the year-end package for Derrick (1065 + K-1s) ----------
  // The server reads the year's P&L and records (getTaxData); tax.js works out the totals and the missing list.
  // "Save to the P&L" writes it to a "Tax package YEAR" tab there (Excel/PDF downloads come from that tab).
  // "Email Derrick" only opens an email in your mail app: nothing is sent until you press send.
  var TAX = { year: 0, data: null, pkg: null, loading: false, err: "", saved: null, saving: false, want: 0, open: -1 };
  function loadTax(year) {
    if (TAX.loading) { if (year) TAX.want = year; return; } // a year picked mid-load is loaded right after
    if (TAX.data && !year && !TAX.err) return;
    TAX.loading = true; TAX.err = ""; drawTax();
    FundAPI.run.withSuccessHandler(function (r) {
      TAX.loading = false; TAX.data = r; TAX.year = r.year; TAX.saved = null; TAX.open = -1;
      try { TAX.pkg = window.FundTax.build(r); } catch (e) { TAX.pkg = null; TAX.err = "Couldn't build the organizer: " + e.message; }
      drawTax();
      if (TAX.want && TAX.want !== r.year) { var w = TAX.want; TAX.want = 0; loadTax(w); } else TAX.want = 0;
    }).withFailureHandler(function (e) { TAX.loading = false; TAX.want = 0; TAX.err = errText(e); drawTax(); }).getTaxData(year || TAX.year || 0);
  }
  // Derrick's email: who it goes to, and the plain-text body (also shown in the preview box to copy).
  function taxMail() {
    var D = TAX.data, who = {}; try { who = JSON.parse(localStorage.getItem("fundOwnerWho")) || {}; } catch (x) {}
    var mine = String(who.email || "").toLowerCase();
    var meRow = (D.team || []).filter(function (m) { return m.email === mine; })[0];
    return {
      to: D.preparer && D.preparer.email || "",
      cc: (D.team || []).filter(function (m) { return m.email && m.email !== mine; }).map(function (m) { return m.email; }),
      subject: TAX.year + " The Fund Worldwide, LLC: organizer for the 1065 and K-1s",
      body: window.FundTax.emailBody(TAX.pkg, { sheet: TAX.saved ? TAX.saved.url : "", pnl: D.pnl && D.pnl.url }, meRow ? meRow.name.split(" ")[0] : (String(who.name || "").split(" ")[0] || "Sam")),
    };
  }
  function drawTax() { var el = $("taxCard"); if (el) el.outerHTML = taxCard(); }
  // A sheet tab's link ("Ops", "Cap", "Owner Properties"…), optionally to one cell. Older P&Ls name tabs differently.
  function taxSheet(name, cell) {
    var L = (TAX.data && TAX.data.links) || {}, u = L[name];
    if (!u) { var k = Object.keys(L).filter(function (n) { return n.toLowerCase().indexOf(String(name).toLowerCase().slice(0, 3)) === 0; })[0]; u = k ? L[k] : ""; }
    if (!u && TAX.data && TAX.data.pnl) u = TAX.data.pnl.url;
    return u ? u + (cell && /#gid=/.test(u) ? "&range=" + encodeURIComponent(cell) : "") : "";
  }
  function taxLink(text, sheet, cell) { var u = taxSheet(sheet, cell); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + text + "</a>" : text; }
  function taxAddForm(pre, attr) {
    pre = pre || {};
    var kinds = (TAX.data && TAX.data.kinds) || [], P = TAX.pkg;
    return '<form class="tax-add" data-tax-add' + (attr || "") + '><select name="kind" aria-label="Kind">' + kinds.map(function (k) { return "<option" + (k === pre.add ? " selected" : "") + ">" + esc(k) + "</option>"; }).join("") + "</select>" +
      '<input name="item" placeholder="What (e.g. Phone, 1213 Oakdale sale closing statement)" aria-label="What" required value="' + esc(pre.item || "") + '">' +
      '<input name="amount" inputmode="decimal" placeholder="Amount" aria-label="Amount">' +
      '<select name="who" aria-label="Who"><option value="">Who (optional)</option>' + P.partners.map(function (x) { return "<option" + (x.name === pre.who ? " selected" : "") + ">" + x.name + "</option>"; }).join("") + "</select>" +
      '<input name="date" type="date" aria-label="Date">' +
      '<input name="link" type="url" placeholder="Link (Drive, statement)" aria-label="Link">' +
      '<input name="note" placeholder="Note for Derrick" aria-label="Note">' +
      '<button type="submit" class="act primary">Add</button></form>';
  }
  // The small form that opens under a "still missing" item.
  function taxFix(m) {
    var g = m.go || {}, P = TAX.pkg, Y = TAX.year, ye = Y + "-12-31";
    var date = '<label class="tax-f"><span>Statement date</span><input type="date" name="asOf" value="' + ye + '"></label>';
    var money2 = function (name, label, val) { return '<label class="tax-f"><span>' + esc(label) + '</span><input name="' + esc(name) + '" inputmode="decimal" placeholder="' + (val != null ? esc(String(Math.round(val))) : "$") + '"></label>'; };
    if (g.add) return taxAddForm(g);
    if (g.fix === "loans") return '<form class="tax-fix" data-tax-fixform="loans">' + date +
      P.loans.filter(function (l) { return (g.names || []).indexOf(l.name) >= 0; }).map(function (l) { return money2("b:" + l.name, l.name + (l.lender ? " (" + l.lender + ")" : ""), l.balance); }).join("") +
      '<button type="submit" class="act primary">Save balances</button><p class="m">From each loan\'s Dec 31 statement (principal balance). The 1098s go in as Documents.</p></form>';
    if (g.fix === "debts") {
      var calc = P.debts.filter(function (r) { return (g.names || []).indexOf(r.item) >= 0 && r.calc; }), typed = P.debts.filter(function (r) { return (g.names || []).indexOf(r.item) >= 0 && !r.calc; });
      return '<form class="tax-fix" data-tax-fixform="debts">' + (typed.length ? date + typed.map(function (r) { return money2("b:" + r.item, r.item, r.amount); }).join("") + '<button type="submit" class="act primary">Save balances</button>' : "") +
        (calc.length ? '<p class="m">' + esc(calc.map(function (r) { return r.item; }).join(", ")) + " follow" + (calc.length === 1 ? "s" : "") + " the Owner Loans tab, so they update on their own; check them there after Dec 31.</p>" : "") + "</form>";
    }
    if (g.fix === "cash") return '<form class="tax-fix" data-tax-fixform="cash">' + money2("amount", "Bippus checking balance on Dec 31") + '<input type="hidden" name="asOf" value="' + ye + '"><button type="submit" class="act primary">Save</button></form>';
    if (g.fix === "sale") return '<form class="tax-fix" data-tax-fixform="sale"><label class="tax-f"><span>Home</span><input name="name" value="' + esc(g.name || "") + '" required></label>' +
      '<label class="tax-f"><span>Closing date</span><input type="date" name="close" required></label>' + money2("price", "Sale price") + money2("agent", "Buyer agent fee") + money2("concessions", "Seller concessions") +
      money2("other", "Other closing costs") + money2("payoff", "Loan payoff") +
      '<button type="submit" class="act primary">Save the sale</button><button type="button" class="act" data-tax-empty="' + esc(g.name || "") + '">It sat empty instead</button>' +
      '<p class="m">From the seller\'s closing statement. Then add the statement itself as a Document with "sale" in its name.</p></form>';
    if (g.fix === "done") return '<div class="tax-fix"><button type="button" class="act primary" data-tax-done="' + esc(g.name) + '">It closed: mark Done</button></div>';
    if (g.fix === "confirm") {
      var rows = P.samLoans ? P.samLoans.paid.filter(function (e) { return e.confirm; }) : [];
      return '<div class="tax-fix"><ul class="tax-mini">' + rows.map(function (e) { return "<li><b>" + esc(e.date) + "</b> " + money(e.amount, true) + ' <span class="m">' + esc(e.note) + "</span></li>"; }).join("") + "</ul>" +
        '<button type="button" class="act primary" data-tax-confirm>Jack confirmed these</button><p class="m">Adds "Confirmed with Jack" and your name to each note on the Owner Loans tab. Fix any wrong amount there first.</p></div>';
    }
    if (g.fix === "person") return '<div class="tax-fix"><button type="button" class="act primary" data-person-new="Accountant" data-name="Derrick Allen">Add Derrick</button></div>';
    if (g.fix === "money") return '<div class="tax-fix"><button type="button" class="act primary" data-tax-tab="money">Open the Money tab</button></div>';
    return "";
  }
  // Sales & gains: the year's "Sales" tab in the P&L, drawn as the sheet shows it (FundTax.sales picks rows by label).
  function salesCard(raw) {
    var head = '<section class="card tax-sales" id="taxSales"><div class="today-head"><div><h2>Sales &amp; gains</h2>';
    if (raw.error) return head + '</div></div><p class="err">Couldn\'t read the Sales tab: ' + esc(raw.error) + "</p></section>";
    var S = window.FundTax.sales(raw);
    if (!S.list.length) return "";
    var row = function (label, k, cls) { return '<tr class="' + (cls || "") + '"><td>' + label + "</td>" + S.list.map(function (s) { return "<td>" + esc(s[k] || "—") + "</td>"; }).join("") + "</tr>"; };
    return head + '<p class="sub"><b class="tax-est">Estimate — Derrick computes final.</b> ' + esc(S.note) + "</p></div>" +
      (S.url ? '<a class="act" href="' + esc(S.url) + '" target="_blank" rel="noopener">Open the Sales tab</a>' : "") + "</div>" +
      '<div class="tbl-wrap"><table><thead><tr><th></th>' + S.list.map(function (s) { return "<th>" + esc(s.name) + (s.type ? '<br><span class="m">' + esc(s.type) + "</span>" : "") + "</th>"; }).join("") + "</tr></thead><tbody>" +
      row("Sale price", "price") + row("Amount realized", "realized") + row("Adjusted basis", "basis") +
      row("Estimated gain", "gain", "pl") + row("Depreciation recapture", "recapture", "indent") + row("Remaining gain", "remaining", "indent") +
      row("Each owner's 50% share", "share", "sum") + row("Sam's 20% set-aside", "setAside") +
      '<tr class="cashback"><td>Cash back (not the gain)</td>' + S.list.map(function (s) { return "<td>Payoff " + esc(s.payoff || "—") + " · cash received " + esc(s.cash || "—") + "</td>"; }).join("") + "</tr>" +
      "</tbody></table></div>" +
      (S.open.length ? '<div class="h3">Open for Derrick</div><ul class="tax-open">' + S.open.map(function (t) { return '<li><span class="box" aria-hidden="true"></span><span>' + esc(t) + "</span></li>"; }).join("") + "</ul>" : "") +
      "</section>";
  }
  function taxCard() {
    var D = TAX.data, P = TAX.pkg;
    var h = '<div id="taxCard">' + (D && D.sales ? salesCard(D.sales) : "");
    var years = D ? D.years : [];
    h += '<section class="card kpi-card tax-head"><div class="today-head"><div><h2>Year-end organizer for Derrick</h2><p class="sub">Our P&amp;L totals as entered, plus the documents and answers Derrick needs for the 1065 and our K-1s. ' +
      "These are bookkeeping totals, not tax figures: Derrick decides how each is treated. Tap any number for the detail.</p></div>" +
      (years.length ? '<label class="tax-year">Tax year <select data-tax-year>' + years.slice().reverse().map(function (y) { return '<option value="' + y + '"' + (y === TAX.year ? " selected" : "") + ">" + y + "</option>"; }).join("") + "</select></label>" : "") + "</div>";
    if (TAX.err) h += '<p class="err">' + esc(TAX.err) + "</p>";
    if (!D || !P) return h + (TAX.err ? "" : '<p class="empty">' + (TAX.loading ? "Reading the " + (TAX.year || "") + " P&amp;L and records…" : "Open this tab to load.") + "</p>") + "</section></div>";
    var T = P.totals, needN = P.missing.filter(function (m) { return m.lvl === "need"; }).length;
    var jump = function (html, id) { return html.replace('<div class="kpi">', '<div class="kpi tax-jump" role="link" tabindex="0" data-tax-jump="' + id + '">'); };
    h += '<section class="kpis">' +
      jump(kpi("Rent (rentals)", money(T.income), P.through), "taxRentals") +
      jump(kpi("Loan payments", money(T.loans), "Principal + interest; the 1098s split them"), "taxRentals") +
      jump(kpi("Other operating costs", money(T.other), "Taxes, insurance, utilities, repairs"), "taxRentals") +
      jump(kpi("Interest paid to Sam", P.samLoans ? money(P.samLoans.interestPaid) : "—", P.samLoans ? P.samLoans.groups.filter(function (g) { return g.count; }).map(function (g) { return money(g.paid) + " on " + g.group; }).join(" · ") : "Owner Loans tab not read"), "taxSam") +
      jump(kpi("Still needed", String(needN), P.missing.length - needN + " more to check"), "taxMissing") +
      "</section>";
    h += '<div class="tax-acts">' +
      '<button type="button" class="act primary" data-tax-save' + (TAX.saving ? " disabled" : "") + ">" + (TAX.saving ? "Saving…" : "Save to the " + TAX.year + " P&amp;L") + "</button>" +
      (TAX.saved ? '<a class="act" href="' + esc(TAX.saved.url) + '" target="_blank" rel="noopener">Open the tab</a><a class="act" href="' + esc(TAX.saved.pdf) + '" target="_blank" rel="noopener">PDF</a><a class="act" href="' + esc(TAX.saved.xlsx) + '" target="_blank" rel="noopener">Excel</a>' : "") +
      '<button type="button" class="act" data-tax-print>Print or save as PDF</button>' +
      '<button type="button" class="act" data-tax-email>Email Derrick</button>' +
      '<button type="button" class="act" data-tax-reload>Refresh</button></div>' +
      '<p class="m">' + taxStatus(P) + " Email Derrick is built fresh from the sheets each time this tab opens; it only opens a Gmail draft, and you send it.</p></section>";
    h += inputsCard(P);
    var mail = taxMail(), gmail = "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(mail.to) + (mail.cc.length ? "&cc=" + encodeURIComponent(mail.cc.join(",")) : "") +
      "&su=" + encodeURIComponent(mail.subject) + "&body=" + encodeURIComponent(mail.body);
    h += '<section class="card" id="taxPreview"><div class="today-head"><div><h2>The email to Derrick</h2><p class="sub">' + taxStatus(P) + " To " + esc(mail.to || "Derrick (add him under People as Accountant)") + (mail.cc.length ? ", cc " + esc(mail.cc.join(", ")) : "") +
      ". P&amp;L totals, sales and gains, interest to Sam, the context notes, then the Inputs: values for what's in, and what's still coming. Plain text.</p></div>" +
      '<div class="acts"><button type="button" class="act" data-tax-copy>Copy</button><a class="act primary" href="' + esc(gmail) + '" target="_blank" rel="noopener"' + (mail.to ? "" : ' aria-disabled="true"') + ">Open in Gmail</a></div></div>" +
      '<textarea id="taxPreviewText" class="tax-preview" readonly rows="16" aria-label="Email to Derrick">' + esc(mail.body) + "</textarea></section>";

    h += '<section class="card" id="taxMissing"><h2>Still missing or to check</h2><p class="sub">Tap Fix to take care of it here. Things that live in the P&amp;L itself open the sheet at the right spot.</p>' + (P.missing.length ? '<ul class="notes tax-missing">' + P.missing.map(function (m, i) {
      var g = m.go || {}, canFix = g.fix || g.add, u = g.sheet ? taxSheet(g.sheet, g.cell) : "";
      return '<li><span class="dot ' + (m.lvl === "need" ? "neg" : "mid") + '"></span><span>' + esc(m.text) +
        '<span class="tax-go">' + (canFix ? '<button type="button" class="act' + (TAX.open === i ? " primary" : "") + '" data-tax-fix="' + i + '" aria-expanded="' + (TAX.open === i) + '">' + (TAX.open === i ? "Close" : "Fix") + "</button>" : "") +
        (u ? '<a class="act" href="' + esc(u) + '" target="_blank" rel="noopener">' + (canFix ? "Open sheet" : "Open " + esc(g.cell ? g.sheet + " " + g.cell : g.sheet)) + "</a>" : "") + "</span>" +
        (TAX.open === i ? taxFix(m) : "") + "</span></li>";
    }).join("") + "</ul>" : '<p class="empty">Nothing. Save it to the P&amp;L and email Derrick.</p>') + "</section>";

    var cell = function (v) { return "<td>" + (v ? money(Math.round(v)) : "—") + "</td>"; };
    h += '<section class="card" id="taxRentals"><h2>Rentals: rent and costs by home</h2><p class="sub">From the ' + (D.pnl ? '<a href="' + esc(D.pnl.url) + '" target="_blank" rel="noopener">' + esc(D.pnl.name) + "</a>" : "P&amp;L") +
      ", as entered. Tap a home to open the Ops tab. Deposits are shown apart from rent.</p><div class=\"tbl-wrap\"><table><thead><tr><th>Home</th><th>Rent</th>" +
      P.opsLabels.map(function (l) { return "<th>" + esc(l) + "</th>"; }).join("") + "<th>Deposits in (out)</th></tr></thead><tbody>" +
      P.homes.map(function (x) { return "<tr><td>" + taxLink(esc(x.name), "Ops") + "</td>" + cell(x.income) + P.opsLabels.map(function (l) { return cell(x.ops[l]); }).join("") + cell(x.deposits) + "</tr>"; }).join("") +
      '<tr class="pl"><td>Total</td>' + cell(T.income) + P.opsLabels.map(function (l) { return cell(P.ops[l]); }).join("") + cell(T.deposits) + "</tr></tbody></table></div>" +
      (P.biz.length ? '<p class="m">' + taxLink("General business detail (Gen Biz tab)", "Gen Biz") + ": " + P.biz.map(function (b) { return esc(b.name) + " " + money(b.amount); }).join(", ") + ".</p>" : "") + "</section>";

    var capHomes = P.homes.filter(function (x) { return Object.keys(x.cap).length; });
    if (capHomes.length) h += '<section class="card"><h2>Rentals: Cap tab by home</h2><p class="sub">As entered on the ' + taxLink("Cap tab", "Cap") + ". Derrick decides what is a repair, an improvement or part of a purchase." +
      (P.samInCap ? " The Cap tab's General Business loan payments (" + money(P.samInCap) + ') are the interest paid to Sam, so they\'re counted once, <a href="#taxSam" data-tax-jump="taxSam">under Interest paid to Sam</a>.' : "") + '</p><div class="tbl-wrap"><table><thead><tr><th>Home</th>' +
      P.capLabels.map(function (l) { return "<th>" + esc(l) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      capHomes.map(function (x) { return "<tr><td>" + taxLink(esc(x.name), "Cap") + "</td>" + P.capLabels.map(function (l) { return cell(x.cap[l]); }).join("") + "</tr>"; }).join("") + "</tbody></table></div></section>";

    if (P.flips.length) h += '<section class="card"><h2>Flips</h2><p class="sub">Homes in ' + taxLink("Owner Projects", "Owner Projects") + ", kept out of the rental totals. Derrick decides how they're taxed.</p><ul class=\"notes\">" +
      P.flips.map(function (x) { var L = Object.keys(x.ops).map(function (l) { return [l, x.ops[l]]; }).concat(Object.keys(x.cap).map(function (l) { return [l, x.cap[l]]; }));
        return '<li><span class="dot"></span><span><b>' + esc(x.name) + "</b><br>" + L.map(function (p) { return esc(p[0]) + " " + money(p[1]); }).join(", ") + (x.income ? ", rent " + money(x.income) : "") + "</span></li>"; }).join("") + "</ul></section>";

    if (P.sales.length || P.purchases.length) {
      h += '<section class="card"><h2>Bought and sold</h2><ul class="notes">' +
        P.sales.map(function (x) { return '<li><span class="dot"></span><span><b>' + taxLink("Sold " + esc(x.name), "Owner Projects") + "</b> on " + esc(x.date) + (x.price ? " for " + money(x.price) : "") +
          '<br><span class="m">Selling costs ' + money(x.costs) + (x.payoff ? ", loan payoff " + money(x.payoff) : "") + " (Owner Projects)</span></span></li>"; }).join("") +
        P.purchases.map(function (x) { return '<li><span class="dot"></span><span><b>' + taxLink("Bought " + esc(x.name), "Owner Properties") + "</b>" + (x.date ? " on " + esc(x.date) : "") + (x.cost ? " for " + money(x.cost) : "") +
          (x.upfront || x.firstRent ? '<br><span class="m">' + (x.upfront ? money(x.upfront) + " cash at closing (Cap tab, part of the price)" : "") + (x.firstRent ? (x.upfront ? ", " : "") + "rent from " + x.firstRent : "") + "</span>" : "") + "</span></li>"; }).join("") + "</ul></section>";
    }

    // Interest paid to Sam, payment by payment
    if (P.samLoans) {
      var S = P.samLoans;
      h += '<section class="card" id="taxSam"><h2>Interest paid to Sam: ' + money(S.interestPaid) + '</h2><p class="sub">Every "Interest paid" row dated ' + TAX.year + " on the " + taxLink("Owner Loans tab", "Owner Loans") +
        ". The Fund deducts this interest and Sam reports it as income. Principal owed to Sam today: " + money(S.principal) + ".</p>" +
        '<div class="tbl-wrap"><table><thead><tr><th>Loans</th><th>Principal</th><th>Payments</th><th>Interest paid</th></tr></thead><tbody>' +
        S.groups.map(function (g) { return "<tr><td>" + esc(g.group) + "</td>" + cell(g.principal) + "<td>" + g.count + "</td><td>" + money(g.paid, true) + "</td></tr>"; }).join("") +
        '<tr class="pl"><td>Total</td>' + cell(S.principal) + "<td>" + S.paid.length + "</td><td>" + money(S.interestPaid, true) + "</td></tr></tbody></table></div>" +
        '<div class="tbl-wrap"><table class="tax-ledger"><thead><tr><th>Date</th><th>Loans</th><th>Amount</th><th>Note</th></tr></thead><tbody>' +
        S.paid.map(function (e) { return "<tr><td>" + esc(e.date) + "</td><td>" + esc(e.group) + '</td><td class="' + (e.amount < 0 ? "neg" : "") + '">' + money(e.amount, true) + "</td><td>" +
          (e.confirm ? '<span class="pill mid">Confirm with Jack</span> ' : "") + '<span class="m">' + esc(e.note) + "</span></td></tr>"; }).join("") + "</tbody></table></div></section>";
    }

    var red = function (ok) { return ok ? "" : "neg"; };
    h += '<section class="card"><h2>Loans and balances</h2><div class="tbl-wrap"><table><thead><tr><th>Loan</th><th>Lender</th><th>Balance</th><th>As of</th></tr></thead><tbody>' +
      P.loans.map(function (l) { return "<tr><td>" + taxLink(esc(l.name), "Owner Properties") + "</td><td>" + esc(l.lender || "") + "</td>" + cell(l.balance) + '<td class="' + red(l.yearEnd) + '">' + esc(l.asOf || "—") + "</td></tr>"; }).join("") +
      P.debts.map(function (r) { return "<tr><td>" + taxLink(esc(r.item), r.calc ? "Owner Loans" : "Owner Balance Sheet") + "</td><td></td>" + cell(r.amount) + '<td class="' + red(!r.amount || window.FundTax.yearEnd(r.asOf, TAX.year)) + '">' + esc(r.asOf || "—") + "</td></tr>"; }).join("") +
      "<tr><td>" + taxLink("Bank balance Dec 31", "Owner Balances") + "</td><td></td>" + (P.cash ? cell(P.cash.amount) + "<td>" + esc(P.cash.asOf) + "</td>" : '<td>—</td><td class="neg">Missing</td>') + "</tr>" +
      (P.depositsEnd != null ? "<tr><td>" + taxLink("Deposits held at year end", "Owner Balance Sheet") + "</td><td></td>" + cell(P.depositsEnd) + '<td><span class="m">' + money(P.depositsStart) + " at the start + " + money(T.deposits) + " in less out</span></td></tr>" : "") +
      "</tbody></table></div><p class=\"m\">Red dates aren't Dec 31: Derrick needs Dec 31 balances (a January statement shows them). Fix them from the list above. Partners " +
      P.partners.map(function (x) { return x.name + " " + x.share * 100 + "%"; }).join(", ") + ".</p></section>";

    h += '<section class="card" id="taxAdded"><h2>Added by hand</h2><p class="sub">What the P&amp;L can\'t show: costs you paid yourselves, contractors for 1099s, money put in or taken out, debt forgiven, notes for Derrick, and documents (paste a Drive link; put "sale" or "purchase" in a closing statement\'s name). Kept on the ' + taxLink("Owner Tax Items tab", "Owner Tax Items") + ".</p>" +
      (P.items.length ? '<ul class="notes tax-items">' + P.items.map(function (i) {
        return '<li><span class="dot"></span><span><b>' + esc(i.kind) + ":</b> " + esc(i.item) + (i.amount != null ? " " + money(i.amount, true) : "") + (i.who ? " (" + esc(i.who) + ")" : "") + (i.date ? ", " + esc(i.date) : "") +
          (i.link ? ' <a href="' + esc(i.link) + '" target="_blank" rel="noopener">link</a>' : "") + (i.note ? '<br><span class="m">' + esc(i.note) + "</span>" : "") +
          '</span><button type="button" class="act tax-del" data-tax-del="' + esc(i.ref) + '" aria-label="Remove ' + esc(i.item) + '">Remove</button></li>';
      }).join("") + "</ul>" : '<p class="empty">Nothing added for ' + TAX.year + " yet.</p>") + taxAddForm({}) + "</section>";
    return h + "</div>";
  }
  // "Ready to send" or "N items still coming", with a mark so it doesn't rest on color alone.
  function taxStatus(P) {
    var s = window.FundTax.inputStatus(P);
    return '<span class="tax-status ' + (s.ready ? "ready" : "open") + '" role="status"><span aria-hidden="true">' + (s.ready ? "✓" : "○") + "</span> " + esc(s.text) + ".</span>";
  }
  // Inputs: what Derrick still needs from us and the bank (Owner Tax Items rows of kind Input). Waiting ones first.
  function inputsCard(P) {
    var D = TAX.data, list = P.inputs.slice().sort(function (a, b) { return (a.status === "Waiting" ? 0 : 1) - (b.status === "Waiting" ? 0 : 1); });
    var pill = { Waiting: "mid", Received: "pos", "N/A": "plain" };
    var val = function (v) { return v === "" || v == null ? "" : typeof v === "number" ? v.toFixed(2) : String(v); };
    return '<section class="card" id="taxInputs"><div class="today-head"><div><h2>Inputs</h2><p class="sub">What Derrick needs from us and the bank. Mark each one Received with its value, or N/A. ' +
      "Only rows not Received show under Still coming in the email. Kept on the " + taxLink("Owner Tax Items tab", "Owner Tax Items") + " (Kind = Input).</p></div>" + taxStatus(P) + "</div>" +
      (D.seedError ? '<p class="err">Couldn\'t set up the Inputs list: ' + esc(D.seedError) + "</p>" : "") +
      (list.length ? '<ul class="tax-inputs">' + list.map(function (i) {
        return '<li><form class="ti-row" data-tax-input="' + esc(i.ref) + '"><div class="ti-main"><b>' + esc(i.item) + '</b><span class="m"><span class="pill ' + (pill[i.status] || "mid") + '">' + (i.status === "Received" ? "✓ " : "") + esc(i.status) + "</span> " +
          esc(i.who || "") + (i.note ? " · " + esc(i.note) : "") + (i.link ? ' · <a href="' + esc(i.link) + '" target="_blank" rel="noopener">source</a>' : "") + "</span></div>" +
          '<div class="ti-edit"><label>Status<select name="status">' + ["Waiting", "Received", "N/A"].map(function (s) { return "<option" + (s === i.status ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>" +
          '<label>Value<input type="text" name="value" value="' + esc(val(i.value)) + '" autocomplete="off" placeholder="Amount or answer"></label>' +
          '<button type="submit" class="act">Save</button></div></form></li>';
      }).join("") + "</ul>" : '<p class="empty">No inputs for ' + TAX.year + ". Add rows of kind Input on the Owner Tax Items tab.</p>") + "</section>";
  }
  function taxDone(msg) { toast(msg); TAX.open = -1; TAX.data = null; loadTax(TAX.year); }
  // A failed save says so in the form itself (and a toast), so it can't pass unnoticed.
  function taxFail(btn, err) {
    if (btn) btn.disabled = false;
    var msg = "Didn't save: " + errText(err);
    toast(msg);
    var box = btn && btn.closest("form, .tax-fix");
    if (!box) return;
    var p = box.querySelector(".tax-err");
    if (!p) { p = document.createElement("p"); p.className = "err tax-err"; p.setAttribute("role", "alert"); box.appendChild(p); }
    p.textContent = msg;
  }
  function taxRun(btn, name, args, msg) {
    if (btn) { if (btn.disabled) return; btn.disabled = true; }
    try {
      var call = FundAPI.run.withSuccessHandler(function () { taxDone(msg); }).withFailureHandler(function (err) { taxFail(btn, err); });
      call[name].apply(call, args);
    } catch (err) { taxFail(btn, err); }
  }
  document.addEventListener("change", function (e) { if (e.target.matches && e.target.matches("[data-tax-year]")) loadTax(+e.target.value); });
  window.addEventListener("afterprint", function () { document.body.classList.remove("print-tax"); });
  function taxJump(id) { var el = $(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
  document.addEventListener("keydown", function (e) { var j = e.target.closest && e.target.closest("[data-tax-jump]"); if (j && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); taxJump(j.getAttribute("data-tax-jump")); } });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target;
    if (!t) return;
    var j = t.closest("[data-tax-jump]");
    if (j) { e.preventDefault(); taxJump(j.getAttribute("data-tax-jump")); return; }
    var fx = t.closest("[data-tax-fix]");
    if (fx) { var i = +fx.getAttribute("data-tax-fix"); TAX.open = TAX.open === i ? -1 : i; drawTax(); var f = document.querySelector(".tax-missing .tax-fix input, .tax-missing .tax-add input[name=item]"); if (f && TAX.open >= 0) f.focus(); return; }
    var dn = t.closest("[data-tax-done]");
    if (dn) { taxRun(dn, "setProjectDone", [dn.getAttribute("data-tax-done")], "Marked Done."); return; }
    if (t.closest("[data-tax-confirm]")) { taxRun(t.closest("[data-tax-confirm]"), "confirmSamInterest", [TAX.year], "Marked as confirmed with Jack."); return; }
    var em = t.closest("[data-tax-empty]");
    if (em) { var li = em.closest(".tax-fix"); li.outerHTML = taxAddForm({ add: "Note for Derrick", item: em.getAttribute("data-tax-empty") + " sat empty (not sold)" }); return; }
    var tb = t.closest("[data-tax-tab]");
    if (tb) { showTab(tb.getAttribute("data-tax-tab")); return; }
    if (t.closest("[data-tax-reload]")) { TAX.data = null; loadTax(TAX.year); return; }
    if (t.closest("[data-tax-print]")) { document.body.classList.add("print-tax"); window.print(); return; }
    if (t.closest("[data-tax-save]") && TAX.pkg) {
      TAX.saving = true; drawTax();
      var S = window.FundTax.sheetRows(TAX.pkg, { at: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }), pnl: TAX.data.pnl && TAX.data.pnl.name });
      FundAPI.run.withSuccessHandler(function (r) { TAX.saving = false; TAX.saved = r; drawTax(); toast("Saved to the " + TAX.year + " P&L's \"Tax package " + TAX.year + "\" tab."); })
        .withFailureHandler(function (err) { TAX.saving = false; drawTax(); toast(errText(err)); }).saveTaxPackage(TAX.year, S.rows, S.heads);
      return;
    }
    if (t.closest("[data-tax-email]") && TAX.pkg) { taxJump("taxPreview"); return; } // the preview is the email: copy it or open it in Gmail
    if (t.closest("[data-tax-copy]")) {
      var ta = $("taxPreviewText"), done = function () { toast("Copied. Paste it into Gmail."); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value).then(done, function () { ta.select(); document.execCommand("copy"); done(); });
      else { ta.select(); document.execCommand("copy"); done(); }
      return;
    }
    var del = t.closest("[data-tax-del]");
    if (del && window.confirm("Remove this item?")) taxRun(del, "removeTaxItem", [+del.getAttribute("data-tax-del")], "Removed.");
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest && e.target.closest("[data-tax-add], [data-tax-fixform], [data-tax-input]");
    if (!f) return;
    e.preventDefault();
    var b = f.querySelector("button[type=submit]");
    try { taxSubmit(f, b); } catch (err) { taxFail(b, err); }
  });
  function taxSubmit(f, b) {
    // namedItem, not elements[n]: a field named "item" would return the collection's item() method instead.
    var g = function (n) { var el = f.elements.namedItem(n); return el ? el.value.trim() : ""; };
    if (f.hasAttribute("data-tax-input")) {
      // Keeps the page up while it reloads, so the list doesn't blank out under your thumb.
      b.disabled = true; b.textContent = "Saving…";
      FundAPI.run.withSuccessHandler(function () { toast("Saved. The email is updated."); loadTax(TAX.year); })
        .withFailureHandler(function (err) { b.textContent = "Save"; taxFail(b, err); })
        .setTaxInput({ ref: +f.getAttribute("data-tax-input"), status: g("status"), value: g("value") });
      return;
    }
    if (f.hasAttribute("data-tax-add")) return taxRun(b, "addTaxItem", [{ year: TAX.year, kind: g("kind"), item: g("item"), amount: g("amount"), who: g("who"), date: g("date"), link: g("link"), note: g("note") }], "Added.");
    var kind = f.getAttribute("data-tax-fixform");
    var list = [].filter.call(f.elements, function (el) { return /^b:/.test(el.name) && el.value.trim(); }).map(function (el) { return { name: el.name.slice(2), item: el.name.slice(2), balance: el.value.trim(), amount: el.value.trim() }; });
    if (kind === "loans") return taxRun(b, "setLoanBalances", [list, g("asOf")], "Loan balances saved.");
    if (kind === "debts") return taxRun(b, "setDebtBalances", [list, g("asOf")], "Balances saved.");
    if (kind === "cash") return taxRun(b, "addBalance", [g("amount"), g("asOf")], "Dec 31 balance saved.");
    if (kind === "sale") return taxRun(b, "saveSale", [{ name: g("name"), close: g("close"), price: g("price"), agent: g("agent"), concessions: g("concessions"), other: g("other"), payoff: g("payoff") }], "Sale saved and marked Done.");
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-refresh-values]");
    if (!b) return;
    b.disabled = true; b.textContent = "Pulling comps…";
    FundAPI.run.withSuccessHandler(function (r) {
      var why = r.skipped.filter(function (x) { return !/single-family|\(pulled /.test(x); });
      var fresh = r.skipped.filter(function (x) { return /\(pulled /.test(x); }).length;
      toast((r.pulled.length ? "Pulled comps for " + r.pulled.join(", ") + " (" + r.added + " new sales). " : "No lookups used. ") +
        (fresh ? fresh + " home" + (fresh === 1 ? " was" : "s were") + " checked in the last 80 days. " : "") +
        (why.length ? "Skipped: " + why.join("; ") + ". " : "") + r.used + " of " + r.limit + " RentCast lookups used this month.");
      load();
    }).withFailureHandler(function (err) { b.disabled = false; b.textContent = "Refresh values"; toast(errText(err)); }).refreshHomeComps(false);
  });

  function expensesPanel(d) {
    var U = d.utilities || {}, bills = U.bills || [], accts = U.accounts || [], cols = U.columns || [];
    var waiting = bills.filter(function (b) { return !b.status; });
    var colSel = function (name, val) { return '<select name="' + name + '" aria-label="House">' + '<option value="">House…</option>' + cols.map(function (c) { return "<option" + (c === val ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select>"; };
    var h = '<section class="card" id="billsCard"><div class="today-head"><div><h2>Utility bills</h2><p class="sub">Each bill is matched to a house by its account number. Posting one adds it to that house\'s cell in the Ops tab\'s utilities block (for the bill\'s month) and leaves a note on the cell.</p></div>' +
      '<div class="acts"><button type="button" class="act" data-scan>Scan Gmail now</button><button type="button" class="act" data-billadd aria-expanded="' + billAddOpen + '" aria-controls="billAddCard">Add a bill by hand</button></div></div>';
    if (U.error) h += '<p class="err">Couldn\'t load bills: ' + esc(U.error) + "</p>";
    h += '<p class="m scanline">' + (U.scanOn ? "Gmail is scanned every morning." : "The daily Gmail scan isn't on yet: run <b>installDailyBillScan</b> once in Apps Script (README).") +
      (U.lastScan ? " Last scan " + esc(U.lastScan) + ": " + esc(U.lastScanResult || "") + "." : "") + "</p>";
    if (!U.error && !U.blockFound) h += '<p class="err" style="margin:10px 0">Couldn\'t find a utilities block on the Ops tab (a header like "Operating Utilities" with a column per house), so bills can\'t be posted yet.</p>';

    h += '<div class="h3">Waiting (' + waiting.length + ")</div>";
    h += waiting.length ? waiting.map(function (b) {
      if (!b.column) {
        return '<form class="bill unmatched" data-bill-map="' + b.row + '"><div class="ti-main"><span class="k">Account not on your list</span><b>' + esc(b.utility || "Utility") + (b.amount ? " · " + cents(b.amount) : "") + "</b>" +
          '<span class="m">' + [b.date ? fmtDate(parseDate(b.date)) : "", b.subject].filter(Boolean).map(esc).join(" · ") + "</span></div>" +
          '<div class="bill-acts"><input type="text" name="account" value="' + esc(b.account) + '" placeholder="Full account #" aria-label="Account number">' + colSel("column", "") +
          '<input type="hidden" name="utility" value="' + esc(b.utility) + '"><button type="submit" class="act primary">Save account</button><button type="button" class="act" data-bill-ignore="' + b.row + '">Not ours</button></div></form>';
      }
      return '<div class="bill"><div class="ti-main"><span class="k">' + esc(b.utility) + " · " + (b.date ? fmtDate(parseDate(b.date)) : "") + "</span><b>" + esc(b.column) + "</b>" +
        '<span class="m">' + [b.account ? "Acct " + b.account : "", b.source, b.subject].filter(Boolean).map(esc).join(" · ") + "</span></div>" +
        '<div class="bill-acts"><span class="money"><span>$</span><input type="text" inputmode="decimal" data-bill-amt="' + b.row + '" value="' + (b.amount == null ? "" : b.amount.toFixed(2)) + '" placeholder="Amount" aria-label="Amount"></span>' +
        '<button type="button" class="act primary" data-bill-post="' + b.row + '">Post to P&amp;L</button><button type="button" class="act" data-bill-ignore="' + b.row + '">Ignore</button></div></div>';
    }).join("") : '<p class="empty">Nothing waiting.</p>';

    // This month and last, by house: what's posted or waiting.
    var now = new Date(), keys = [0, 1].map(function (k) { var x = new Date(now.getFullYear(), now.getMonth() - k, 1); return x.toISOString().slice(0, 7); });
    var by = {};
    bills.forEach(function (b) { if (b.status === "Ignored" || !b.column || b.amount == null) return; var i = keys.indexOf(b.date.slice(0, 7)); if (i < 0) return; (by[b.column] = by[b.column] || [0, 0])[i] += b.amount; });
    var houses = Object.keys(by).sort();
    if (houses.length) {
      var mName = function (k) { return MONTHS[+k.slice(5) - 1]; };
      h += '<div class="h3">By house</div><div class="tbl-wrap"><table><thead><tr><th></th><th>' + mName(keys[0]) + "</th><th>" + mName(keys[1]) + "</th></tr></thead><tbody>" +
        houses.map(function (c) { return "<tr><td>" + esc(c) + "</td><td>" + (by[c][0] ? cents(by[c][0]) : "—") + "</td><td>" + (by[c][1] ? cents(by[c][1]) : "—") + "</td></tr>"; }).join("") + "</tbody></table></div>";
    }

    var posted = bills.filter(function (b) { return b.status; });
    if (posted.length) h += '<details class="paste"><summary class="linkbtn">Posted &amp; ignored (' + posted.length + ")</summary>" + posted.map(function (b) {
      return '<div class="rnote log"><span>' + esc([b.date, b.utility, b.column || b.account, b.amount != null ? cents(b.amount) : ""].filter(Boolean).join(" · ")) + '<span class="m">' + esc(b.status + (b.postedOn ? " " + b.postedOn : "")) + "</span></span>" +
        (b.status === "Ignored" ? '<button type="button" class="act" data-bill-unignore="' + b.row + '">Undo</button>' : "") + "</div>";
    }).join("") + "</details>";
    h += "</section>";

    h += '<section class="card bill-add" id="billAddCard"' + (billAddOpen ? "" : " hidden") + '><div class="today-head"><div><h2>Add a bill by hand</h2><p class="sub">For paper bills, or autopays you only see on the bank statement.</p></div><button type="button" class="act" data-billadd>Close</button></div>' +
      (accts.length ? '<form class="fields" id="billAdd"><label class="wide">Account<select name="account">' + accts.map(function (a) { return '<option value="' + esc(a.account) + '">' + esc((a.column || "No house") + " · " + (a.utility || "") + " · " + a.account) + "</option>"; }).join("") + "</select></label>" +
        '<label>Amount<input type="text" name="amount" inputmode="decimal" autocomplete="off"></label><label>Bill date<input type="date" name="date"></label><label>&nbsp;<button type="submit" class="act primary" style="justify-content:center">Add bill</button></label></form>'
        : '<p class="empty">Add an account first.</p>') + "</section>";
    h += '<section class="card"><h2>Utility accounts</h2><p class="sub">Account number → house. The account number is all the scan needs to split a bill. Saved in the P&amp;L\'s <b>Owner Utility Accounts</b> tab.</p>' +
      (accts.length ? '<div class="units">' + accts.map(function (a) { return '<div class="unit"><span><b>' + esc(a.utility || "Utility") + '</b><br><span class="m">Acct ' + esc(a.account) + "</span></span>" + '<span class="r">' + (a.column ? esc(a.column) : '<span class="pill mid">No house</span>') + "</span></div>"; }).join("") + "</div>" : '<p class="empty">No accounts yet.</p>') +
      '<form class="fields" id="acctAdd" style="margin-top:14px"><label>Account #<input type="text" name="account" autocomplete="off"></label><label>Utility<input type="text" name="utility" placeholder="City Utilities" autocomplete="off"></label><label>House' + colSel("column", "") + '</label><label>&nbsp;<button type="submit" class="act primary" style="justify-content:center">Save account</button></label></form>' +
      '<p class="m">Same account number again updates it. Bills already found for it get the house filled in.</p></section>';
    return h;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-billadd]");
    if (!b) return;
    billAddOpen = !billAddOpen;
    var c = $("billAddCard"); if (!c) return;
    c.hidden = !billAddOpen;
    [].forEach.call(document.querySelectorAll("[data-billadd][aria-expanded]"), function (x) { x.setAttribute("aria-expanded", String(billAddOpen)); });
    if (billAddOpen) { c.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }); var f = c.querySelector("select, input"); if (f) f.focus({ preventScroll: true }); }
    else { var o = document.querySelector("[data-billadd][aria-expanded]"); if (o) o.focus(); }
  });
  var busy = function (b, txt) { var was = b.textContent; b.disabled = true; b.textContent = txt; return function () { b.disabled = false; b.textContent = was; }; };
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    var sc = t.closest("[data-scan]");
    if (sc) {
      var undo = busy(sc, "Scanning…");
      FundAPI.run.withSuccessHandler(function (r) { undo(); window.alert(r.message || "Done."); load(); }).withFailureHandler(function (err) { undo(); window.alert(errText(err)); }).scanBillsNow();
      return;
    }
    var bp = t.closest("[data-bill-post]");
    if (bp) {
      var row = +bp.getAttribute("data-bill-post"), inp = document.querySelector('[data-bill-amt="' + row + '"]');
      var amt = inp ? numIn(inp.value, true) : +bp.getAttribute("data-amount");
      if (!(amt > 0)) { window.alert("Type the amount first."); if (inp) inp.focus(); return; }
      var u2 = busy(bp, "Posting…");
      FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { u2(); window.alert(errText(err)); }).postBillToPnl(row, amt);
      return;
    }
    var bi = t.closest("[data-bill-ignore], [data-bill-unignore]");
    if (bi) {
      var ign = bi.hasAttribute("data-bill-ignore"), u3 = busy(bi, "…");
      FundAPI.run.withSuccessHandler(load).withFailureHandler(function (err) { u3(); window.alert(errText(err)); }).setBillStatus(+(bi.getAttribute("data-bill-ignore") || bi.getAttribute("data-bill-unignore")), ign ? "Ignored" : "");
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target, id = f.id;
    if (id !== "acctAdd" && id !== "billAdd" && !f.hasAttribute("data-bill-map")) return;
    e.preventDefault();
    var g = function (n) { return f.elements[n] ? f.elements[n].value.trim() : ""; };
    var b = f.querySelector("button[type=submit]"), undo = busy(b, "Saving…");
    var bad = function (err) { undo(); window.alert(errText(err)); };
    if (id === "billAdd") FundAPI.run.withSuccessHandler(load).withFailureHandler(bad).addUtilBill(g("account"), g("amount").replace(/[$,]/g, ""), g("date"));
    else {
      if (!g("column") && !window.confirm("Save without a house? Bills for it won't be postable until it has one.")) { undo(); return; }
      FundAPI.run.withSuccessHandler(load).withFailureHandler(bad).addUtilAccount(g("account"), g("utility"), g("column"));
    }
  });


  // ---------- Tenant hub + People (light CRM) ----------
  // One profile window for anyone: a tenant (conversation on the business line, lease, repairs, log) or a
  // contact (prospect, vendor, agent, wholesaler, lender) with a stage, a follow-up date and a log.
  var PEOPLE = { d: null, units: [], key: null, filter: "all", q: "", tq: "" };
  var ten10 = function (p) { var x = String(p || "").replace(/\D/g, ""); return x.length >= 10 ? x.slice(-10) : ""; };
  var prettyPhone = function (p) { var x = ten10(p); return x ? "(" + x.slice(0, 3) + ") " + x.slice(3, 6) + "-" + x.slice(6) : String(p || ""); };
  var todayYmd = function () { var t = new Date(); return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0"); };
  var whenTxt = function (iso) { if (!iso) return ""; var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };

  function tenantPeople(d) {
    var unitBy = {}; (d.portfolio && d.portfolio.units || []).forEach(function (u) { unitBy[u.id] = u; });
    var inbox = d.tenantInbox || [], log = d.contactLog || [];
    return (d.tenants || []).filter(function (t) { return t.name || t.phone; }).map(function (t) {
      var k = ten10(t.phone), u = unitBy[t.unitId] || {};
      var msgs = k ? inbox.filter(function (m) { return ten10(m.phone) === k; }) : [];
      var lastLog = k ? log.filter(function (l) { return l.id === "tenant:" + k; })[0] : null;
      var last = [msgs[0] && msgs[0].when, lastLog && lastLog.when].filter(Boolean).sort().pop() || "";
      return { kind: "tenant", key: "t:" + (k || t.unitId), id: "tenant:" + k, name: t.name || "Tenant", phone: t.phone, email: t.email, unitId: t.unitId,
        unit: u.address || t.unit, unitName: t.unit, rent: t.rent, dueDay: t.dueDay, lease: t.lease, leaseEnds: u.leaseEnds, notes: t.notes,
        unread: msgs.filter(function (m) { return m.status !== "Handled"; }).length, last: last, msgs: msgs };
    });
  }
  function contactPeople(d) {
    return (d.contacts || []).map(function (c) { return Object.assign({ kind: "contact", key: "c:" + c.id }, c); });
  }
  function findPerson(key) {
    var d = PEOPLE.d; if (!d || !key) return null;
    return tenantPeople(d).concat(contactPeople(d)).filter(function (p) { return p.key === key; })[0] || null;
  }

  function tenantHubCard(d) {
    var ts = tenantPeople(d).sort(function (a, b) { return (b.unread - a.unread) || String(b.last).localeCompare(String(a.last)) || a.name.localeCompare(b.name); });
    return '<section class="card th"><div class="th-head"><div><h2>Tenant hub</h2><p class="sub">Everyone renting from The Fund. Tap a name for their texts on the business line, lease, repairs and notes.</p></div>' +
      '<input type="search" class="th-search" id="thSearch" placeholder="Search tenants" aria-label="Search tenants" value="' + esc(PEOPLE.tq) + '"></div>' +
      (ts.length ? '<div class="th-list' + (PEOPLE.tq || PEOPLE.thAll ? "" : " idle") + '" id="thList">' + ts.map(function (p) {
        return '<button type="button" class="th-row' + (p.unread ? " has-new" : "") + '" data-person="' + esc(p.key) + '" data-search="' + esc((p.name + " " + p.unit + " " + p.phone).toLowerCase()) + '">' +
          '<span class="th-av">' + esc(firstName(p.name).charAt(0) || "?") + "</span>" +
          '<span class="th-main"><b>' + esc(p.name) + "</b><span class=\"m\">" + esc(p.unit || "") + (p.phone ? " · " + esc(prettyPhone(p.phone)) : "") + "</span></span>" +
          '<span class="th-side">' + (p.unread ? '<span class="pill neg">' + p.unread + " new</span>" : "") + (p.last ? '<span class="m">' + esc(new Date(p.last).toLocaleDateString("en-US", { month: "short", day: "numeric" })) + "</span>" : "") + "</span></button>";
      }).join("") + '</div><button type="button" class="linkbtn th-all" data-th-all>' + (PEOPLE.thAll ? "Hide the list" : "Show all " + ts.length + " tenants") + "</button>" : '<p class="empty">No tenants entered yet. Add them in the P&amp;L\'s <b>Owner Tenants</b> tab.</p>') + "</section>";
  }

  var DEAL_TYPES = ["Agent", "Wholesaler", "Seller", "Lender", "Contractor", "Vendor", "Other"];
  function dueBlock(cs) {
    var today = todayYmd();
    var due = cs.filter(function (c) { return c.followUp && c.followUp <= today && c.stage !== "Lost"; }).sort(function (a, b) { return a.followUp.localeCompare(b.followUp); });
    return due.length ? '<div class="pp-due"><div class="h3">Follow up</div>' + due.map(function (c) {
      var late = c.followUp < today;
      return '<div class="pp-due-row"><button type="button" class="linkbtn" data-person="' + esc(c.key) + '"><b>' + esc(c.name) + "</b></button>" +
        '<span class="m">' + esc(c.type === "Prospect" ? (c.stage || "New") : c.type) + (c.property ? " · " + esc(c.property) : "") + ' · <span class="' + (late ? "late" : "") + '">' + (late ? "was due " : "due ") + fmtDate(parseDate(c.followUp)) + "</span></span>" +
        '<span class="pp-due-acts">' + (c.phone ? '<a class="act" href="tel:' + esc(digits(c.phone)) + '">' + IC.call + "Call</a>" : "") + '<button type="button" class="act" data-followup-done="' + esc(c.id) + '" data-name="' + esc(c.name) + '">Done</button></span></div>';
    }).join("") + "</div>" : "";
  }
  function contactRow(c) {
    var fu = c.followUp ? "Follow up " + fmtDate(parseDate(c.followUp)).replace(/, \d{4}$/, "") : "";
    return '<button type="button" class="th-row" data-person="' + esc(c.key) + '" data-search="' + esc((c.name + " " + c.type + " " + c.property + " " + c.tags + " " + c.phone).toLowerCase()) + '">' +
      '<span class="th-av t-' + esc(String(c.type).toLowerCase()) + '">' + esc(c.name.charAt(0)) + "</span>" +
      '<span class="th-main"><b>' + esc(c.name) + '</b><span class="m">' + esc([c.type === "Prospect" ? "" : c.type, c.property, c.tags].filter(Boolean).join(" · ")) + "</span>" +
      (fu ? '<span class="m">' + esc(fu) + "</span>" : "") + "</span></button>";
  }

  // Tenants tab: people applying for a unit, as a pipeline. When one signs, "Move to tenants" puts them on Owner Tenants.

  // Deals tab: agents, wholesalers, sellers, lenders, contractors. The Property field ties them to a deal.
  function dealPeopleCard(d) {
    var cs = contactPeople(d).filter(function (c) { return c.type !== "Prospect"; });
    var counts = {}; cs.forEach(function (c) { counts[c.type] = (counts[c.type] || 0) + 1; });
    if (PEOPLE.filter !== "all" && !counts[PEOPLE.filter]) PEOPLE.filter = "all";
    var h = '<section class="card pp"><div class="th-head"><div><h2>Deal contacts</h2><p class="sub">Agents, wholesalers, sellers, lenders and contractors. Put the house in <b>Property</b> and they show on that deal.</p></div>' +
      '<button type="button" class="act primary" data-person-new="Agent">Add a contact</button></div>' + dueBlock(cs);
    if (!cs.length) return h + '<p class="empty">No one yet. Add the wholesaler who sends you deals, your lender, your GC…</p></section>';
    h += '<div class="pp-tools"><div class="seg" role="group" aria-label="Show">' + [["all", "Everyone", cs.length]].concat(DEAL_TYPES.filter(function (t) { return counts[t]; }).map(function (t) { return [t, t + "s", counts[t]]; })).map(function (f) {
      return '<button type="button" data-pfilter="' + esc(f[0]) + '" aria-pressed="' + (PEOPLE.filter === f[0]) + '">' + esc(f[1]) + " " + f[2] + "</button>";
    }).join("") + '</div><input type="search" class="th-search" id="ppSearch" placeholder="Search contacts" aria-label="Search contacts" value="' + esc(PEOPLE.q) + '"></div>';
    var list = cs.filter(function (c) { return PEOPLE.filter === "all" || c.type === PEOPLE.filter; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    return h + '<div class="th-list">' + list.map(contactRow).join("") + "</div></section>";
  }

  // Contacts whose Property matches a deal's address (first part, before the city).
  function dealContacts(addr) {
    var key = String(addr || "").split(",")[0].trim().toLowerCase();
    if (!key || !PEOPLE.d) return [];
    return contactPeople(PEOPLE.d).filter(function (c) { var p = String(c.property || "").split(",")[0].trim().toLowerCase(); return c.type !== "Prospect" && p && (p === key || p.indexOf(key) === 0 || key.indexOf(p) === 0); });
  }

  // ----- the profile window -----
  function dlg() {
    var x = $("personDlg");
    if (!x) { x = document.createElement("dialog"); x.id = "personDlg"; x.className = "pdlg"; x.setAttribute("aria-label", "Person"); document.body.appendChild(x); }
    return x;
  }
  function openPerson(key) {
    var p = findPerson(key); if (!p) return;
    PEOPLE.key = key;
    var x = dlg(); x.innerHTML = personHtml(p); if (!x.open) x.showModal();
    if (p.phone) loadThread(p);
  }
  function refreshPerson() {
    var x = $("personDlg"); if (!x || !x.open || !PEOPLE.key) return;
    var p = findPerson(PEOPLE.key); if (!p) { x.close(); return; }
    var thread = $("pdThread") ? $("pdThread").innerHTML : "";
    var draft = $("pdText") ? $("pdText").value : "";
    x.innerHTML = personHtml(p);
    if ($("pdThread") && thread) $("pdThread").innerHTML = thread;
    if ($("pdText")) $("pdText").value = draft;
  }

  function logHtml(id) {
    var xs = ((PEOPLE.d && PEOPLE.d.contactLog) || []).filter(function (l) { return l.id === id; });
    return xs.length ? '<ul class="pd-log">' + xs.slice(0, 40).map(function (l) {
      return '<li><span class="pill plain">' + esc(l.kind) + "</span> " + esc(l.note) + '<span class="m">' + esc([l.by, whenTxt(l.when)].filter(Boolean).join(" · ")) + "</span></li>";
    }).join("") + "</ul>" : '<p class="m">Nothing logged yet.</p>';
  }
  function logForm(p, withFollow) {
    var kinds = ((PEOPLE.d && PEOPLE.d.crm && PEOPLE.d.crm.kinds) || ["Note", "Call", "Text", "Email", "Showing"]).filter(function (k) { return k !== "Follow-up"; });
    return '<form class="pd-logform" data-pd-log="' + esc(p.id) + '" data-name="' + esc(p.name) + '"><select name="kind" aria-label="What happened">' + kinds.map(function (k) { return "<option>" + k + "</option>"; }).join("") + "</select>" +
      '<input name="note" maxlength="1500" placeholder="' + (p.kind === "tenant" ? "Called about the leak, plumber Tuesday…" : "Left a voicemail, wants a Saturday showing…") + '" aria-label="Note">' +
      (withFollow ? '<label class="pd-fu">Next follow-up <input type="date" name="followUp" value="' + esc(p.followUp || "") + '"></label>' : "") +
      '<button type="submit" class="act primary">Save</button></form>';
  }

  function personHtml(p) {
    var phone = digits(p.phone), h = '<div class="pd-in"><header class="pd-head"><div><h2>' + esc(p.name) + "</h2>" +
      '<p class="m">' + esc(p.kind === "tenant" ? (p.unit || p.unitName || "") : [p.type === "Prospect" ? "Applicant" : p.type, p.stage && p.type === "Prospect" ? p.stage : "", p.property].filter(Boolean).join(" · ")) + "</p></div>" +
      '<button type="button" class="pd-x" data-pd-close aria-label="Close">×</button></header>';
    h += '<div class="acts">' + (phone ? '<a class="act primary" href="tel:' + esc(phone) + '">' + IC.call + "Call " + esc(prettyPhone(p.phone)) + "</a>" : "") +
      (p.kind === "tenant" && phone ? '<button type="button" class="act" data-pd-focus>' + IC.text + "Text from the business line</button>" : phone ? '<a class="act" href="' + esc(smsHref([phone], "")) + '">' + IC.text + "Text</a>" : "") +
      (p.email ? '<a class="act" href="mailto:' + esc(p.email) + '">' + IC.mail + "Email</a>" : "") +
      (p.lease ? '<a class="act" href="' + esc(p.lease) + '" target="_blank" rel="noopener">' + IC.doc + "Lease</a>" : "") + "</div>";

    if (p.kind === "tenant") {
      var facts = [p.rent ? money(p.rent) + "/mo, due the " + ordinal(p.dueDay || 1) : "", p.leaseEnds === "month-to-month" ? "Month-to-month" : p.leaseEnds ? "Lease ends " + fmtDate(parseDate(p.leaseEnds)) : "", p.email || "", p.notes || ""].filter(Boolean);
      if (facts.length) h += '<p class="pd-facts">' + facts.map(esc).join(" · ") + "</p>";
      h += '<div class="h3">Conversation on (260) 254-8558</div><div class="pd-thread" id="pdThread">' + (p.phone ? '<p class="m">Loading…</p>' : '<p class="m">Add a phone number in Owner Tenants to see texts.</p>') + "</div>";
      if (p.phone) h += '<form class="pd-send" data-pd-send="' + esc(p.phone) + '" data-name="' + esc(p.name) + '"><textarea id="pdText" rows="2" maxlength="1200" placeholder="Text ' + esc(firstName(p.name)) + ' from the business line" aria-label="Text message"></textarea><button type="submit" class="act primary">Send</button></form>' +
        '<p class="m pd-note">Goes out from (260) 254-8558 and lands in the same conversation. Sign it however you like, for example "- Sam, The Fund".</p>';
      var notes = ((PEOPLE.d && PEOPLE.d.rentalNotes) || []).filter(function (n) { return n.unitId === p.unitId && (n.status === "Open" || n.status === "Scheduled"); });
      h += '<div class="h3">Open repairs and notes at ' + esc(p.unit || "this unit") + "</div>" + (notes.length ? notes.map(noteRow).join("") : '<p class="m">Nothing open.</p>');
      h += '<div class="h3">Calls and notes</div>' + logForm(p, false) + logHtml(p.id);
    } else {
      var crm = (PEOPLE.d && PEOPLE.d.crm) || {};
      if (p.type === "Prospect") {
        h += '<div class="pd-stage"><label>Stage <select data-pd-stage="' + esc(p.id) + '">' + (crm.stages || []).map(function (s) { return "<option" + (s === (p.stage || "New") ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>" +
          '<label>Move to tenants at <select id="pdUnit"><option value="">Pick a unit…</option>' + PEOPLE.units.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(u.name || u.address) + "</option>"; }).join("") + '</select></label><button type="button" class="act" data-pd-tenant="' + esc(p.id) + '">Move</button></div>';
      }
      var facts2 = [p.phone ? prettyPhone(p.phone) : "", p.email, p.tags, p.source ? "From " + p.source : ""].filter(Boolean);
      if (facts2.length) h += '<p class="pd-facts">' + facts2.map(esc).join(" · ") + "</p>";
      if (p.notes) h += '<p class="pd-notes">' + esc(p.notes) + "</p>";
      if (p.phone) h += '<div class="h3">Conversation on (260) 254-8558</div><div class="pd-thread" id="pdThread"><p class="m">Loading…</p></div>' +
        '<p class="m pd-note"><a href="https://braun-hub.web.app/#/inbox/' + encodeURIComponent("+1" + digits(p.phone).slice(-10)) + '" target="_blank" rel="noopener">Reply in the Braun hub</a> (texting applicants from here comes with the carrier approval).</p>';
      else h += '<p class="m pd-note">Add their phone under <b>Edit details</b> to see your texts with them on (260) 254-8558.</p>';
      h += '<div class="h3">Log</div>' + logForm(p, true) + logHtml(p.id);
      h += '<p style="margin-top:16px"><button type="button" class="linkbtn" data-pd-edit="' + esc(p.key) + '">Edit details</button></p>';
    }
    return h + "</div>";
  }

  function contactForm(c, newType, property, name) {
    var crm = (PEOPLE.d && PEOPLE.d.crm) || { stages: ["New"] };
    c = c || { type: newType || "Agent", property: property || "", name: name || "" };
    var applicant = c.type === "Prospect";
    var f = function (nm, label, val, type, extra) { return '<label>' + label + '<input name="' + nm + '" type="' + (type || "text") + '" value="' + esc(val || "") + '"' + (extra || "") + "></label>"; };
    var places = PEOPLE.units.map(function (u) { return u.address; }).concat(((DEALS && DEALS.list) || []).map(function (x) { return String(x.address || "").split(",")[0]; })).filter(Boolean);
    var x = dlg();
    x.innerHTML = '<div class="pd-in"><header class="pd-head"><h2>' + (c.id ? "Edit " + esc(c.name) : applicant ? "Add an applicant" : "Add a deal contact") + '</h2><button type="button" class="pd-x" data-pd-close aria-label="Close">×</button></header>' +
      '<form class="pd-form" id="pdForm" data-id="' + esc(c.id || "") + '">' + f("name", "Name", c.name, "text", " required maxlength=\"120\"") +
      (applicant
        ? '<input type="hidden" name="type" value="Prospect"><div class="pd-2"><label>Stage<select name="stage">' + crm.stages.map(function (st) { return "<option" + (st === (c.stage || "New") ? " selected" : "") + ">" + st + "</option>"; }).join("") + "</select></label>" + f("followUp", "Next follow-up", c.followUp, "date") + "</div>" + f("showing", "Showing (goes on the Rentals calendar)", c.showing, "datetime-local")
        : '<div class="pd-2"><label>Role<select name="type">' + DEAL_TYPES.map(function (t) { return "<option" + (t === c.type ? " selected" : "") + ">" + t + "</option>"; }).join("") + "</select></label>" + f("followUp", "Next follow-up", c.followUp, "date") + "</div>") +
      '<div class="pd-2">' + f("phone", "Phone", c.phone, "tel") + f("email", "Email", c.email, "email") + "</div>" +
      '<label>' + (applicant ? "Unit they want" : "Property (ties them to a deal)") + '<input name="property" list="pdUnits" value="' + esc(c.property || "") + '" placeholder="' + (applicant ? "Which unit" : "Which house, if any") + '"></label>' +
      '<datalist id="pdUnits">' + places.map(function (a) { return '<option value="' + esc(a) + '">'; }).join("") + "</datalist>" +
      '<div class="pd-2">' + f("tags", "Tags", c.tags, "text", applicant ? ' placeholder="2 kids, dog, Section 8…"' : ' placeholder="cash buyer, roofer…"') + f("source", "Where they came from", c.source, "text", ' placeholder="Zillow, referral, Facebook…"') + "</div>" +
      '<label>Notes<textarea name="notes" rows="3" maxlength="2000">' + esc(c.notes || "") + "</textarea></label>" +
      '<button type="submit" class="act primary">Save</button></form></div>';
    PEOPLE.key = c.id ? "c:" + c.id : null;
    if (!x.open) x.showModal();
  }

  function loadThread(p) {
    var box = $("pdThread"); if (!box) return;
    FundAPI.run.withSuccessHandler(function (r) {
      var b = $("pdThread"); if (!b || PEOPLE.key !== p.key) return;
      var items = (r && r.items) || [];
      b.innerHTML = items.length ? items.map(function (m) {
        var out = m.dir === "out";
        var label = m.dir === "voicemail" ? "Voicemail" : m.dir === "call" ? "Call" : m.dir === "summary" ? "Message taken" : "";
        return '<div class="bub ' + (out ? "out" : "in") + (label ? " sys" : "") + '">' + (label ? "<b>" + label + ":</b> " : "") + esc(m.text) +
          '<span class="m">' + esc([out ? senderName(m.by) : m.from || firstName(p.name), m.group, whenTxt(m.at)].filter(Boolean).join(" · ")) + "</span></div>";
      }).join("") : '<p class="m">No texts or calls yet.</p>';
      b.scrollTop = b.scrollHeight;
    }).withFailureHandler(function (err) {
      var b = $("pdThread"); if (!b) return;
      var fallback = (p.msgs || []).slice().reverse();
      b.innerHTML = '<p class="m">Couldn\'t load the full conversation (' + esc(errText(err)) + ")." + (fallback.length ? " Their recent messages:" : "") + "</p>" +
        fallback.map(function (m) { return '<div class="bub in">' + esc(m.text) + '<span class="m">' + esc(whenTxt(m.when)) + "</span></div>"; }).join("");
    }).tenantThread(p.phone);
  }

  // "sam.ahlersmeyer" from the hub → "Sam", using the owners list.
  function senderName(by) {
    if (!by) return "Sent";
    var o = ((PEOPLE.d && PEOPLE.d.portfolio && PEOPLE.d.portfolio.owners) || []).filter(function (x) { return String(x.email || "").split("@")[0].toLowerCase() === String(by).toLowerCase(); })[0];
    return o ? firstName(o.name) : by;
  }
  function setBusy(btn, on, label) { if (!btn) return; btn.disabled = on; if (label) btn.textContent = label; }
  function afterWrite() { load(); }

  document.addEventListener("input", function (e) {
    if (e.target.id === "thSearch" || e.target.id === "ppSearch") {
      var q = e.target.value.trim().toLowerCase();
      if (e.target.id === "thSearch") { PEOPLE.tq = q; var tl = $("thList"); if (tl) tl.classList.toggle("idle", !q && !PEOPLE.thAll); } else PEOPLE.q = q;
      var scope = e.target.closest(".card");
      [].forEach.call(scope.querySelectorAll("[data-search]"), function (r) { r.hidden = q && r.getAttribute("data-search").indexOf(q) < 0; });
    }
  });
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    var pb = t.closest("[data-person]");
    if (pb) { e.preventDefault(); openPerson(pb.getAttribute("data-person")); return; }
    var ta = t.closest("[data-th-all]");
    if (ta) { PEOPLE.thAll = !PEOPLE.thAll; var tl2 = $("thList"); if (tl2) tl2.classList.toggle("idle", !PEOPLE.thAll && !PEOPLE.tq); ta.textContent = PEOPLE.thAll ? "Hide the list" : "Show all " + tl2.children.length + " tenants"; return; }
    var pn = t.closest("[data-person-new]");
    if (pn) { e.preventDefault(); contactForm(null, pn.getAttribute("data-person-new") || "Agent", pn.getAttribute("data-property") || "", pn.getAttribute("data-name") || ""); return; }
    var pf = t.closest("[data-pfilter]");
    if (pf) { PEOPLE.filter = pf.getAttribute("data-pfilter"); if (LAST) render(LAST); return; }
    if (t.closest("[data-pd-close]")) { dlg().close(); PEOPLE.key = null; return; }
    if (t.matches && t.matches("dialog.pdlg")) { t.close(); PEOPLE.key = null; return; } // tap outside
    if (t.closest("[data-pd-focus]")) { var ta = $("pdText"); if (ta) ta.focus(); return; }
    var ed = t.closest("[data-pd-edit]");
    if (ed) { var c = findPerson(ed.getAttribute("data-pd-edit")); if (c) contactForm(c); return; }
    var fd = t.closest("[data-followup-done]");
    if (fd) { setBusy(fd, true, "…"); FundAPI.run.withSuccessHandler(afterWrite).withFailureHandler(function (err) { setBusy(fd, false, "Done"); window.alert(errText(err)); }).addContactLog(fd.getAttribute("data-followup-done"), fd.getAttribute("data-name"), "Follow-up", "Followed up", ""); return; }
    var mt = t.closest("[data-pd-tenant]");
    if (mt) {
      var unit = $("pdUnit") && $("pdUnit").value;
      if (!unit) { window.alert("Pick the unit they're renting first."); return; }
      if (!window.confirm("Add them to Owner Tenants for this unit and mark them Leased?")) return;
      setBusy(mt, true, "Moving…");
      FundAPI.run.withSuccessHandler(function () { dlg().close(); PEOPLE.key = null; load(); }).withFailureHandler(function (err) { setBusy(mt, false, "Move"); window.alert(errText(err)); }).makeTenant(mt.getAttribute("data-pd-tenant"), unit);
    }
  });
  document.addEventListener("change", function (e) {
    var st = e.target.closest && e.target.closest("[data-pd-stage]");
    if (!st) return;
    var c = findPerson("c:" + st.getAttribute("data-pd-stage")); if (!c) return;
    FundAPI.run.withSuccessHandler(afterWrite).withFailureHandler(function (err) { window.alert(errText(err)); }).saveContact(Object.assign({}, c, { stage: st.value }));
  });
  document.addEventListener("submit", function (e) {
    var f = e.target;
    if (f.matches("[data-pd-send]")) {
      e.preventDefault();
      var ta = $("pdText"), text = ta.value.trim(); if (!text) return;
      var btn = f.querySelector("button"); setBusy(btn, true, "Sending…");
      FundAPI.run.withSuccessHandler(function () { ta.value = ""; setBusy(btn, false, "Send"); var p = findPerson(PEOPLE.key); if (p) loadThread(p); load(); })
        .withFailureHandler(function (err) { setBusy(btn, false, "Send"); window.alert("Not sent: " + errText(err)); }).tenantText(f.getAttribute("data-pd-send"), text, f.getAttribute("data-name"));
    } else if (f.matches("[data-pd-log]")) {
      e.preventDefault();
      var fdv = new FormData(f), btn2 = f.querySelector("button");
      setBusy(btn2, true, "…");
      var follow = f.querySelector("[name=followUp]") ? fdv.get("followUp") : undefined;
      FundAPI.run.withSuccessHandler(function () { setBusy(btn2, false, "Save"); afterWrite(); }).withFailureHandler(function (err) { setBusy(btn2, false, "Save"); window.alert(errText(err)); })
        .addContactLog(f.getAttribute("data-pd-log"), f.getAttribute("data-name"), fdv.get("kind"), fdv.get("note"), follow);
    } else if (f.id === "pdForm") {
      e.preventDefault();
      var v = {}; new FormData(f).forEach(function (val, k) { v[k] = String(val); });
      v.id = f.getAttribute("data-id") || "";
      var b3 = f.querySelector("button[type=submit]"); setBusy(b3, true, "Saving…");
      FundAPI.run.withSuccessHandler(function (id) { PEOPLE.key = "c:" + id; PEOPLE.reopen = true; load(); })
        .withFailureHandler(function (err) { setBusy(b3, false, "Save"); window.alert(errText(err)); }).saveContact(v);
    }
  });

  // ----- Texts tab: scheduled texts, automatic replies and group texts on (260) 254-8558 -----
  var TEXTS = { data: null, loading: false, err: "", group: "", unit: "" };
  var TX_ROWS = [
    ["rentReminder", "Rent reminder", "days before rent is due", "{first} {amount} {unit} {due}"],
    ["rentDue", "Rent due today", "", "{first} {amount} {unit}"],
    ["renewal", "Lease renewal", "days before the lease ends", "{first} {unit} {leaseEnd}"],
  ];
  var AUTO_ROWS = [
    ["ack", "Instant reply", "A tenant texts, calls or leaves a voicemail. Goes back to them right away."],
    ["repair", "Repair follow-up", "The message sounds like a repair. Sent instead of the instant reply, asking for photos and times."],
    ["urgent", "Urgent reply", "The message sounds urgent (flooding, gas, no heat). Goes to the tenant, and the alert below goes to your cell."],
  ];
  var KIND_NAME = { ack: "Instant reply", repair: "Repair follow-up", urgent: "Urgent reply", alert: "Alert to your cell", digest: "Weekly digest", unit: "Group text", announcement: "Group text" };
  function loadTexts() {
    if (TEXTS.loading) return;
    TEXTS.loading = true; TEXTS.err = "";
    FundAPI.run.withSuccessHandler(function (r) { TEXTS.loading = false; TEXTS.data = r; paintTexts(); })
      .withFailureHandler(function (err) { TEXTS.loading = false; TEXTS.err = errText(err); paintTexts(); }).getTexts();
  }
  function paintTexts() { var b = $("textsBox"); if (b) b.innerHTML = textsHtml(); }
  window.FundTexts = { open: function () { if (!TEXTS.data) loadTexts(); } };

  function textsHtml() {
    var r = TEXTS.data;
    if (!r) return '<section class="card"><h2>Texts</h2>' + (TEXTS.err ? '<p class="err">Couldn\'t load the texts: ' + esc(TEXTS.err) + '</p><button type="button" class="act" data-tx-reload>Try again</button>' : '<p class="m">Loading…</p>') + "</section>";
    var hub = r.hub || {}, st = r.settings || {}, live = hub.tenantMode === "live";
    var tpl = hub.templates || {};
    var h = "";
    h += '<section class="card tx-mode ' + (live ? "live" : "") + '"><div><h2>' + (live ? "Live" : "Test mode") + "</h2>" +
      '<p class="sub">' + (hub.error ? '<span class="err">Couldn\'t reach the texting line: ' + esc(hub.error) + "</span>" :
        live ? "Scheduled texts and automatic replies are going to tenants from (260) 254-8558."
          : "Nothing automatic goes to tenants. Scheduled texts are written to the log as <b>Test (not sent)</b> and automatic replies show under Recent as <b>Not sent</b>, so you can check the wording first.") +
      " Texts you send yourself (from a tenant's page or a group text) always go out.</p></div>" +
      (hub.error ? "" : '<button type="button" class="act ' + (live ? "" : "primary") + '" data-tx-mode="' + (live ? "preview" : "live") + '">' + (live ? "Back to test mode" : "Go live…") + "</button>") + "</section>";

    // Coming up
    var up = r.upcoming || [];
    h += '<section class="card"><h2>Coming up</h2><p class="sub">Scheduled texts for the next month, sent around ' + hourTxt(st.hour) + " on the day. " + (r.withPhone || 0) + (r.withPhone === 1 ? " tenant has" : " tenants have") + " a cell on file." +
      (r.scheduleOn ? "" : ' <b>The daily send isn\'t switched on yet. Tap Save texts below once to start it.</b>') + "</p>" +
      (up.length ? '<ul class="tx-list">' + up.map(function (x) {
        return '<li><div class="tx-meta"><b>' + esc(fmtDate(parseDate(x.date)).replace(/, \d{4}$/, "")) + "</b> · " + esc(x.label) + " · " + esc(x.tenant || x.phone) + '</div><div class="tx-msg">' + esc(x.text) + "</div></li>";
      }).join("") + "</ul>" : '<p class="empty">Nothing scheduled in the next month.</p>') + "</section>";

    // Settings
    h += '<form class="card tx-form" id="txForm"><h2>Scheduled texts</h2><p class="sub">Words in braces fill in for each tenant: {first} first name, {amount} " of $1,150" when rent is on file, {unit} the address, {due} the due date, {leaseEnd} the lease end date.</p>';
    h += TX_ROWS.map(function (row) {
      var x = st[row[0]] || {};
      return '<div class="tx-row"><label class="tx-on"><input type="checkbox" name="' + row[0] + '.on"' + (x.on ? " checked" : "") + "> <b>" + row[1] + "</b></label>" +
        (row[2] ? '<label class="tx-days"><input type="number" min="1" max="120" name="' + row[0] + '.days" value="' + esc(x.days) + '"> ' + row[2] + "</label>" : "") +
        '<textarea name="' + row[0] + '.text" rows="3" maxlength="600" aria-label="' + row[1] + ' message">' + esc(x.text || "") + "</textarea>" +
        '<button type="button" class="linkbtn tx-test" data-tx-test="' + row[0] + '.text">Text me a test</button></div>';
    }).join("");
    h += '<label class="tx-hour">Send at <select name="hour">' + [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(function (n) { return '<option value="' + n + '"' + (n === st.hour ? " selected" : "") + ">" + hourTxt(n) + "</option>"; }).join("") + "</select></label>";
    h += '<h2 style="margin-top:24px">Automatic replies</h2><p class="sub">When a tenant on Owner Tenants texts or calls the line. Each tenant gets at most one automatic reply every 12 hours (urgent ones every 2). {first} first name, {unit} their unit, {name} full name, {text} what they wrote, {link} the hub link.</p>';
    if (hub.error) h += '<p class="m">Shown once the texting line answers.</p>';
    else {
      h += AUTO_ROWS.map(function (row) {
        return '<div class="tx-row"><label class="tx-on"><input type="checkbox" name="hub.' + row[0] + '"' + (hub[row[0]] ? " checked" : "") + "> <b>" + row[1] + '</b></label><p class="m">' + row[2] + "</p>" +
          '<textarea name="tpl.' + row[0] + '" rows="' + (row[0] === "repair" ? 6 : 3) + '" maxlength="1000" aria-label="' + row[1] + ' message">' + esc(tpl[row[0]] || "") + "</textarea>" +
          '<button type="button" class="linkbtn tx-test" data-tx-test="tpl.' + row[0] + '">Text me a test</button></div>';
      }).join("");
      h += '<div class="tx-row"><b>Alert to your cell</b><p class="m">Sent to you with an urgent reply.</p><textarea name="tpl.alert" rows="2" maxlength="1000" aria-label="Alert message">' + esc(tpl.alert || "") + "</textarea></div>";
      h += '<div class="tx-row"><label class="tx-on"><input type="checkbox" name="hub.digest"' + (hub.digest ? " checked" : "") + '> <b>Weekly digest</b></label><p class="m">Mondays at 8:05am to your cell: open repairs and tenants waiting 2+ days for an answer.</p></div>';
    }
    h += '<div class="acts"><button type="submit" class="act primary">Save texts</button>' + (hub.defaults ? '<button type="button" class="act" data-tx-defaults>Reset replies to the original wording</button>' : "") + "</div></form>";

    // Group text
    var units = (PEOPLE.units || []).filter(function (u) { return (PEOPLE.d && PEOPLE.d.tenants || []).some(function (t) { return t.unitId === u.id && t.phone; }); });
    h += '<form class="card" id="txGroup"><h2>Group text</h2><p class="sub">One message to every tenant, or one unit. Each tenant gets their own text with {first} filled in. This sends right away, even in test mode.</p>' +
      '<label class="tx-hour">To <select name="unit"><option value="">Every tenant with a cell</option>' + units.map(function (u) { return '<option value="' + esc(u.id) + '"' + (TEXTS.unit === u.id ? " selected" : "") + ">" + esc(u.name || u.address) + "</option>"; }).join("") + "</select></label>" +
      '<textarea name="text" rows="3" maxlength="1000" placeholder="Hi {first}, the water will be off Tuesday 9am to noon for a repair. - The Fund" aria-label="Group text">' + esc(TEXTS.group) + "</textarea>" +
      '<div class="acts"><button type="submit" class="act primary">Send</button><button type="button" class="act" data-tx-test-group>Text me a test first</button></div></form>';

    // Recent
    var recent = (r.log || []).map(function (l) { return { at: l.when, title: l.kind, to: l.tenant || l.phone, status: l.status, text: l.text }; })
      .concat((r.outbox || []).map(function (o) { return { at: o.at, title: KIND_NAME[o.kind] || o.kind, to: o.toLabel, status: o.status === "preview" ? "Not sent (test mode)" : o.status === "sent" ? "Sent" : o.status === "skipped" ? "Skipped: " + o.error : "Failed: " + o.error, text: o.text, said: o.said }; }))
      .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, 40);
    h += '<section class="card"><h2>Recent</h2><p class="sub">Scheduled texts, group texts and automatic replies, newest first. The full log is the <b>Owner Text Log</b> tab.</p>' +
      (recent.length ? '<ul class="tx-list">' + recent.map(function (x) {
        var cls = /^Sent/.test(x.status) ? "pos" : /^(Failed|Skipped)/.test(x.status) ? "neg" : "plain";
        return '<li><div class="tx-meta"><span class="pill ' + cls + '">' + esc(x.status) + "</span> <b>" + esc(x.title) + "</b> to " + esc(x.to || "") + " · " + esc(whenTxt(x.at)) + "</div>" +
          (x.said ? '<div class="m">They said: “' + esc(x.said) + "”</div>" : "") + '<div class="tx-msg">' + esc(x.text) + "</div></li>";
      }).join("") + "</ul>" : '<p class="empty">Nothing yet.</p>') + "</section>";
    return h;
  }
  // Every tenant text, call and voicemail on the line, newest first. Reply opens their conversation.
  // Zillow leads: applicants the server files from Zillow's emails (Source "Zillow"), newest message first.
  // A short reply for a lead on a home that's already rented. Zillow relays mail sent to the lead's convo address.
  // It only opens a draft: whoever taps it reads it and sends it.
  function rentedReply(c) {
    var first = String(c.name || "").split(" ")[0], first2 = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : "";
    var street = String(c.property || "").split(",")[0].trim();
    return "mailto:" + encodeURIComponent(c.email) + "?subject=" + encodeURIComponent("Re: " + (street || "Your message")) + "&body=" + encodeURIComponent(
      "Hi" + (first2 ? " " + first2 : "") + ", thanks for reaching out" + (street ? " about " + street : "") + ". It's rented now, so it's no longer available. Sorry about that! " +
      "If you'd like, we can let you know when another home opens up.");
  }
  // Handled on a lead card: marks it Contacted, so it leaves Today (Today only shows Stage New).
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-lead-done]");
    if (!b || b.disabled) return;
    b.disabled = true; b.textContent = "Saving…";
    FundAPI.run.withSuccessHandler(function () { toast("Marked Contacted."); load(); })
      .withFailureHandler(function (err) { b.disabled = false; b.textContent = "Handled"; toast("Didn't save: " + errText(err)); }).setLeadStage(b.getAttribute("data-lead-done"), "Contacted");
  });
  function zillowLeads(d) {
    var log = d.contactLog || [];
    return (d.contacts || []).filter(function (c) { return c.type === "Prospect" && c.source === "Zillow"; }).map(function (c) {
      var msgs = log.filter(function (l) { return l.id === c.id && l.by === "Zillow"; });
      return Object.assign({}, c, { lastMsg: msgs[0] || null, msgCount: msgs.length });
    }).sort(function (a, b) { return String((b.lastMsg || {}).when || b.updated).localeCompare(String((a.lastMsg || {}).when || a.updated)); });
  }
  // ----- Rentals calendar: repair visits and showings, from now through the next five weeks -----
  function calItems(d) {
    var unitBy = {}; ((d.portfolio && d.portfolio.units) || []).forEach(function (u) { unitBy[u.id] = u; });
    var out = [], untimed = [];
    (d.rentalNotes || []).filter(function (n) { return n.status === "Open" || n.status === "Scheduled"; }).forEach(function (n) {
      var u = unitBy[n.unitId] || {}, it = { kind: "Repair", title: n.text, where: u.name || u.address || n.unitId, who: n.pro || "", when: n.visit, note: n };
      if (isWhen(n.visit)) out.push(it); else if (n.status === "Scheduled") untimed.push(it);
    });
    (d.contacts || []).filter(function (c) { return c.type === "Prospect" && c.stage !== "Lost" && c.stage !== "Leased"; }).forEach(function (c) {
      var it = { kind: "Showing", title: c.name, where: c.property, who: "", when: c.showing, key: "c:" + c.id };
      if (isWhen(c.showing)) out.push(it); else if (c.stage === "Showing set") untimed.push(it);
    });
    return { timed: out.sort(function (a, b) { return a.when.localeCompare(b.when); }), untimed: untimed };
  }
  function calToday(d) { var t = todayYmd(); return calItems(d).timed.filter(function (x) { return x.when.slice(0, 10) === t; }).length; }
  function calendarCard(d) {
    var c = calItems(d), t = todayYmd();
    var end = new Date(); end.setDate(end.getDate() + 35);
    var endYmd = end.getFullYear() + "-" + String(end.getMonth() + 1).padStart(2, "0") + "-" + String(end.getDate()).padStart(2, "0");
    var past = c.timed.filter(function (x) { return x.when.slice(0, 10) < t; });
    var soon = c.timed.filter(function (x) { return x.when.slice(0, 10) >= t && x.when.slice(0, 10) <= endYmd; });
    var later = c.timed.filter(function (x) { return x.when.slice(0, 10) > endYmd; }).length;
    var tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
    var tmrYmd = tmr.getFullYear() + "-" + String(tmr.getMonth() + 1).padStart(2, "0") + "-" + String(tmr.getDate()).padStart(2, "0");
    var dayName = function (ymd) { return ymd === t ? "Today" : ymd === tmrYmd ? "Tomorrow" : parseDate(ymd).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }); };
    var row = function (x, showDay) {
      var open = x.key ? ' data-person="' + esc(x.key) + '"' : "";
      return '<li class="cal-row"><span class="cal-time">' + (showDay ? esc(fmtWhen(x.when)) : esc(fmtTime(x.when))) + '</span><span class="pill ' + (x.kind === "Showing" ? "mid" : "pos") + '">' + x.kind + "</span>" +
        '<span class="cal-what">' + (x.key ? '<button type="button" class="linkbtn"' + open + "><b>" + esc(x.title) + "</b></button>" : "<b>" + esc(x.title) + "</b>") +
        '<span class="m">' + [x.where, x.who ? "Pro: " + x.who : ""].filter(Boolean).map(esc).join(" · ") + "</span></span></li>";
    };
    var h = '<section class="card cal"><h2>Calendar</h2><p class="sub">Showings and repair visits for the next five weeks. Set a showing time on an applicant (<b>Edit details</b>), and a repair time on its row under <b>Homes</b> or on Joe\'s repairs page.</p>';
    if (past.length) h += '<div class="cal-day late"><h3>Already passed, still open</h3><ul>' + past.map(function (x) { return row(x, true); }).join("") + "</ul></div>";
    if (!soon.length) h += '<p class="empty">Nothing on the calendar' + (later ? " in the next five weeks (" + later + " later)" : "") + ".</p>";
    var day = "";
    soon.forEach(function (x, i) {
      var ymd = x.when.slice(0, 10);
      if (ymd !== day) { h += (day ? "</ul></div>" : "") + '<div class="cal-day' + (ymd === t ? " today" : "") + '"><h3>' + esc(dayName(ymd)) + "</h3><ul>"; day = ymd; }
      h += row(x, false);
      if (i === soon.length - 1) h += "</ul></div>";
    });
    if (soon.length && later) h += '<p class="m">' + later + " more after that.</p>";
    if (c.untimed.length) h += '<div class="cal-day"><h3>Needs a time</h3><ul>' + c.untimed.map(function (x) {
      return '<li class="cal-row"><span class="cal-time">—</span><span class="pill ' + (x.kind === "Showing" ? "mid" : "pos") + '">' + x.kind + '</span><span class="cal-what">' +
        (x.key ? '<button type="button" class="linkbtn" data-person="' + esc(x.key) + '"><b>' + esc(x.title) + "</b></button>" : "<b>" + esc(x.title) + "</b>") +
        '<span class="m">' + [x.where, x.when ? "Said: " + x.when : x.kind === "Showing" ? "Showing set, no time yet" : "Scheduled, no time yet"].filter(Boolean).map(esc).join(" · ") + "</span></span></li>";
    }).join("") + "</ul></div>";
    return h + "</section>";
  }

  function leadsCard(d) {
    var z = d.zillow || {}, all = zillowLeads(d);
    var active = all.filter(function (c) { return c.stage !== "Lost" && c.stage !== "Leased"; });
    var list = LEADS_ALL ? all : active;
    var h = '<section class="card ib"><div class="th-head"><div><h2>Zillow leads</h2><p class="sub">Every renter who messages or applies on Zillow, read from your Gmail every 15 minutes. Zillow doesn\'t share phone numbers: once you have one, add it under <b>Edit details</b>.</p></div>' +
      '<div class="seg" role="group" aria-label="Show"><button type="button" data-leads-all="0" aria-pressed="' + !LEADS_ALL + '">Active ' + active.length + '</button><button type="button" data-leads-all="1" aria-pressed="' + LEADS_ALL + '">All</button></div></div>';
    h += '<div class="acts" style="margin:0 0 12px"><button type="button" class="act" data-zillow-scan>Check Zillow now</button><a class="act" href="https://www.zillow.com/rental-manager/inbox" target="_blank" rel="noopener">Zillow inbox</a>' +
      (z.lastScan ? '<span class="m" style="align-self:center">Last checked ' + esc(whenTxt(z.lastScan)) + (z.result ? " · " + esc(z.result) : "") + "</span>" : "") + "</div>";
    if (!list.length) return h + '<p class="empty">' + (all.length ? "No active leads. Tap All to see past ones." : "No Zillow leads yet. They show up here within 15 minutes of reaching your Gmail.") + "</p></section>";
    return h + '<ul class="tx-list">' + list.map(function (c) {
      var last = c.lastMsg || {}, fresh = c.stage === "New";
      return '<li class="ib-row' + (fresh ? " new" : "") + '"><div class="tx-meta">' + '<span class="pill ' + (fresh ? "mid" : "plain") + '">' + esc(c.stage || "New") + "</span> <b>" + esc(c.name) + "</b>" +
        (c.property ? " · " + esc(c.property) : "") + (last.when ? " · " + esc(whenTxt(last.when)) : "") + (c.msgCount > 1 ? " · " + c.msgCount + " messages" : "") + "</div>" +
        (last.note ? '<div class="tx-msg">' + esc(last.note) + "</div>" : "") + (c.tags ? '<p class="m">' + esc(c.tags) + "</p>" : "") +
        '<div class="acts"><button type="button" class="act primary" data-person="c:' + esc(c.id) + '">Open</button>' +
        (c.phone ? '<a class="act" href="tel:' + esc(digits(c.phone)) + '">' + IC.call + "Call</a>" : "") +
        (c.email ? '<a class="act" href="mailto:' + esc(c.email) + '">' + IC.mail + "Reply by email</a>" : "") + "</div></li>";
    }).join("") + "</ul></section>";
  }

  function inboxCard(d) {
    var unitBy = {}; (d.portfolio && d.portfolio.units || []).forEach(function (u) { unitBy[u.id] = u; });
    var all = (d.tenantInbox || []).slice().sort(function (a, b) { return String(b.when).localeCompare(String(a.when)); });
    var waiting = all.filter(function (m) { return m.status !== "Handled"; });
    var showAll = TEXTS.inboxAll;
    var list = showAll ? all.slice(0, 60) : waiting;
    var people = tenantPeople(d).concat(contactPeople(d));
    var h = '<section class="card ib"><div class="th-head"><div><h2>To handle</h2><p class="sub">Each new text, call or voicemail from a tenant, applicant or contractor, until you mark it <b>Handled</b> or turn it into a repair.</p></div>' +
      '<div class="seg" role="group" aria-label="Show"><button type="button" data-ib-all="0" aria-pressed="' + !showAll + '">Waiting ' + waiting.length + '</button><button type="button" data-ib-all="1" aria-pressed="' + !!showAll + '">All</button></div></div>';
    if (!list.length) return h + '<p class="empty">' + (showAll ? "No tenant messages yet." : "You're caught up. Nobody is waiting on an answer.") + "</p></section>";
    return h + '<ul class="tx-list">' + list.map(function (m) {
      var p = people.filter(function (x) { return ten10(x.phone) && ten10(x.phone) === ten10(m.phone); })[0];
      var u = unitBy[m.unitId] || {};
      var open = m.status !== "Handled";
      return '<li class="ib-row' + (open ? " new" : "") + '"><div class="tx-meta">' + (m.urgent ? '<span class="pill neg">Urgent</span> ' : open ? '<span class="pill mid">New</span> ' : "") +
        "<b>" + esc(m.tenant || prettyPhone(m.phone)) + "</b> · " + esc(u.name || u.address || m.unit || "Not a tenant") + " · " + esc(m.kind || "Text") + " · " + esc(whenTxt(m.when)) + "</div>" +
        '<div class="tx-msg">' + esc(m.text || (m.kind === "Call" ? "Called" : "")) + "</div>" +
        '<div class="acts">' + (p ? '<button type="button" class="act primary" data-person="' + esc(p.key) + '">Reply</button>' : m.link ? '<a class="act primary" href="' + esc(m.link) + '" target="_blank" rel="noopener">Reply in Braun hub</a>' : "") +
        (open && m.unitId ? '<button type="button" class="act" data-inbox-repair="' + esc(m.row) + '">Make it a repair</button>' : "") +
        (open ? '<button type="button" class="act" data-inbox-done="' + esc(m.row) + '">Handled</button>' : "") + "</div></li>";
    }).join("") + "</ul></section>";
  }
  // Sample values for test texts: you as the tenant, the first rental's address.
  function sampleVars() {
    var me = (PEOPLE.d && PEOPLE.d.team && PEOPLE.d.team.me) || "Sam";
    var t = ((PEOPLE.d && PEOPLE.d.tenants) || [])[0] || {};
    var u = (PEOPLE.units || []).filter(function (x) { return x.id === t.unitId; })[0] || (PEOPLE.units || [])[0] || {};
    var due = new Date(); due.setMonth(due.getMonth() + 1, Math.min(t.dueDay || 1, 28));
    return { first: me, name: me, amount: t.rent ? " of $" + Math.round(t.rent).toLocaleString("en-US") : " of $1,150", unit: u.address || "your rental",
      due: due.toLocaleDateString("en-US", { month: "short", day: "numeric" }), leaseEnd: "January 31", text: "The disposal is jammed again", link: "https://braun-hub.web.app" };
  }
  function fillSample(tpl) { var v = sampleVars(); return String(tpl || "").replace(/\{(\w+)\}/g, function (_, k) { return v[k] == null ? "" : v[k]; }); }
  function hourTxt(n) { n = Number(n) || 10; return (n > 12 ? n - 12 : n) + (n >= 12 ? "pm" : "am"); }
  function txCollect(f, extra) {
    var g = function (n) { var el = f.elements[n]; return el ? (el.type === "checkbox" ? el.checked : el.value) : undefined; };
    var out = { hour: Number(g("hour")) };
    TX_ROWS.forEach(function (row) { out[row[0]] = { on: g(row[0] + ".on"), days: g(row[0] + ".days"), text: g(row[0] + ".text") }; });
    if (f.elements["hub.ack"]) {
      out.hub = { ack: g("hub.ack"), repair: g("hub.repair"), urgent: g("hub.urgent"), digest: g("hub.digest"), templates: {} };
      ["ack", "repair", "urgent", "alert"].forEach(function (k) { out.hub.templates[k] = g("tpl." + k); });
    }
    return Object.assign(out, extra || {});
  }
  function saveTextsNow(payload, btn, label) {
    setBusy(btn, true, "Saving…");
    FundAPI.run.withSuccessHandler(function (r) { TEXTS.data = r; paintTexts(); })
      .withFailureHandler(function (err) { setBusy(btn, false, label); window.alert("Not saved: " + errText(err)); }).saveTexts(payload);
  }
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t.closest) return;
    if (t.closest("[data-tx-reload]")) { loadTexts(); paintTexts(); return; }
    var ib = t.closest("[data-ib-all]");
    if (ib) { TEXTS.inboxAll = ib.getAttribute("data-ib-all") === "1"; render(LAST); return; }
    var tt = t.closest("[data-tx-test]"), tg = t.closest("[data-tx-test-group]");
    if (tt || tg) {
      var el = tt ? $("txForm").elements[tt.getAttribute("data-tx-test")] : $("txGroup").elements.text;
      var msg = fillSample(el && el.value);
      if (!msg.trim()) { toast("Type the message first."); return; }
      var btn = tt || tg, lbl = btn.textContent; setBusy(btn, true, "Sending…");
      FundAPI.run.withSuccessHandler(function (r) { setBusy(btn, false, lbl); toast("Test sent to " + ((r && r.to) || "your cell") + "."); })
        .withFailureHandler(function (err) { setBusy(btn, false, lbl); toast("Test not sent: " + errText(err)); }).testText(msg);
      return;
    }
    var m = t.closest("[data-tx-mode]");
    if (m) {
      var to = m.getAttribute("data-tx-mode");
      if (to === "live" && !window.confirm("Go live? Rent reminders, renewal texts and automatic replies will start going to tenants from (260) 254-8558. Texts only reach phones once the carrier registration is approved.")) return;
      saveTextsNow({ hub: { tenantMode: to } }, m, m.textContent);
      return;
    }
    var dft = t.closest("[data-tx-defaults]");
    if (dft && TEXTS.data && TEXTS.data.hub && TEXTS.data.hub.defaults) {
      var f = $("txForm"); var dd = TEXTS.data.hub.defaults;
      ["ack", "repair", "urgent", "alert"].forEach(function (k) { if (f.elements["tpl." + k] && dd[k]) f.elements["tpl." + k].value = dd[k]; });
      return;
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target;
    if (f.id === "txForm") { e.preventDefault(); var b = f.querySelector("button[type=submit]"); saveTextsNow(txCollect(f), b, "Save texts"); }
    else if (f.id === "txGroup") {
      e.preventDefault();
      var text = f.elements.text.value.trim(), unit = f.elements.unit.value; TEXTS.group = text; TEXTS.unit = unit;
      if (!text) { window.alert("Type the message first."); return; }
      var n = ((PEOPLE.d && PEOPLE.d.tenants) || []).filter(function (t) { return t.phone && (!unit || t.unitId === unit); }).length;
      if (!window.confirm("Text " + n + " tenant" + (n === 1 ? "" : "s") + " now from (260) 254-8558?\n\n" + text)) return;
      var b2 = f.querySelector("button[type=submit]"); setBusy(b2, true, "Sending…");
      FundAPI.run.withSuccessHandler(function (r) {
        TEXTS.group = ""; window.alert("Sent to " + r.sent + "." + (r.failed.length ? "\n\nDidn't go:\n" + r.failed.join("\n") : "")); TEXTS.data = null; loadTexts(); paintTexts();
      }).withFailureHandler(function (err) { setBusy(b2, false, "Send"); window.alert("Not sent: " + errText(err)); }).groupText(text, unit);
    }
  });

  // A refresh after a save keeps your place on the page instead of jumping to the top.
  function paint(d) { var y = window.scrollY; render(d); if (tab === "deals" && dealsSub === "market") openMarket(); if (tab === "money") loadHist(); if (tab === "growth") loadHealth(); if (tab === "taxes") loadTax(); if (autoOpen) window.FundTexts.open(); window.scrollTo(0, y); if (!painted) { painted = true; if (tab === "money") restoreMScroll(); } }
  var painted = false;

  // The page opens on the numbers saved from the last visit while fresh ones load, so it's never
  // blank and a dropped connection doesn't lock you out. Saved numbers are look-only: rows may have moved.
  var CACHE = "fundDash", stale = false;
  function setStale(msg, retry) {
    stale = !!msg;
    var b = $("staleBar");
    if (!msg) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("div"); b.id = "staleBar"; b.className = "stale-bar"; b.setAttribute("role", "status"); document.body.appendChild(b); }
    b.innerHTML = "<span>" + esc(msg) + "</span>" + (retry ? '<button type="button" id="staleRetry">Try again</button>' : "");
  }
  function blockStale(e) {
    if (!stale) return;
    var t = e.target.closest && e.target.closest("button, select, input[type=checkbox], form");
    if (!t) return;
    if (t.id === "staleRetry") { load(); return; }
    // View-only switches (tabs, sub-tabs, filters) still work while the fresh numbers load; anything that saves waits.
    if (e.type === "click" && (t.tagName === "FORM" || t.closest(".tabs, [data-sub], [data-dsub], [data-msub], [data-plmode], [data-fview], [data-rentview], [data-who], [data-leads-all], [data-ib-all], [data-mkv-view], [data-econ-tab], [data-st-goal], .me"))) return;
    e.preventDefault(); e.stopPropagation();
    toast("One sec. Getting the latest numbers before any changes.");
  }
  document.addEventListener("click", blockStale, true);
  document.addEventListener("submit", blockStale, true);

  function load(force) {
    var wait = "Saved numbers. Getting the latest…";
    if (stale) setStale(wait);
    else if (!LAST && FundAPI.signedIn()) {
      try { var c = JSON.parse(localStorage.getItem(CACHE)); if (c && c.summary) { paint(c); setStale(wait); } } catch (e) {}
    }
    FundAPI.run.withSuccessHandler(function (d) {
      setStale("");
      try { paint(d); } catch (e) { return fail(e); }
      firePulse();
      try { localStorage.setItem(CACHE, JSON.stringify(d)); } catch (e) {}
    }).withFailureHandler(function (e) {
      if (stale && !(e && e.auth)) return setStale("Can't reach the server. Showing your last saved numbers.", true);
      fail(e);
    }).getDashboardData(!!force);
  }
  var autoOpen = false;
  document.addEventListener("toggle", function (e) {
    if (e.target && e.target.id === "autoBox") { autoOpen = e.target.open; if (autoOpen && window.FundTexts) window.FundTexts.open(); }
  }, true);
  // Pulse to confirm: every save repaints the page, so the thing just saved gets a brass pulse once the fresh numbers land.
  var pulseNext = "";
  function pulseAfter(sel) { pulseNext = sel; }
  function firePulse() {
    var el = pulseNext && document.querySelector(pulseNext); pulseNext = "";
    if (!el) return;
    el.classList.add("pulse");
    el.addEventListener("animationend", function () { el.classList.remove("pulse"); }, { once: true });
  }

  // Cards grow open (and shrink closed) in place instead of snapping, so you keep your place in the list.
  var GROW = ".rent, .deal, .lead-card, details.lv-fold, details.paid-fold, details.auto-box";
  var still = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; };
  document.addEventListener("click", function (e) {
    var s = e.target.closest && e.target.closest("summary"), d = s && s.parentNode;
    if (!d || !d.matches(GROW) || s !== d.querySelector(":scope > summary") || d.getAnimations().length || still()) return;
    if (e.target.closest("a, button, input, select, textarea, label") && e.target !== s) return;
    e.preventDefault();
    var closing = d.open, shut = s.offsetHeight + (d.offsetHeight - d.clientHeight), from = d.offsetHeight;
    d.open = true;
    var to = closing ? shut : d.offsetHeight;
    var a = d.animate([{ height: from + "px", overflow: "clip" }, { height: to + "px", overflow: "clip" }], { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" });
    if (closing) a.onfinish = function () { d.open = false; };
  });

  // Phone pop-ups are bottom sheets: pull the top down to close; pulling up stretches a little and springs back.
  var sheet = null;
  document.addEventListener("touchstart", function (e) {
    var d = e.target.closest && e.target.closest("dialog.pdlg[open]");
    if (!d || window.innerWidth > 640 || d.scrollTop > 0 || e.target.closest("input, textarea, select")) return;
    if (e.touches[0].clientY - d.getBoundingClientRect().top > 72) return; // only the top of the sheet is a handle
    sheet = { d: d, y: e.touches[0].clientY, dy: 0 };
    d.style.transition = "none";
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!sheet) return;
    var dy = e.touches[0].clientY - sheet.y;
    sheet.dy = dy > 0 ? dy : -(0.55 * -dy * 120) / (120 + 0.55 * -dy); // rubber band: the further up, the less it gives
    sheet.d.style.transform = "translateY(" + sheet.dy + "px)";
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  document.addEventListener("touchend", function () {
    if (!sheet) return;
    var d = sheet.d, gone = sheet.dy > 110; sheet = null;
    d.style.transition = "transform .28s cubic-bezier(.2,.7,.2,1)";
    d.style.transform = gone ? "translateY(100%)" : "";
    setTimeout(function () { d.style.transition = ""; if (gone) { d.close(); d.style.transform = ""; } }, 280);
  });

  window.FundDash = { load: load };
})();

// iOS Safari only shows :active press states when the page listens for touches.
document.addEventListener("touchstart", function () {}, { passive: true });
