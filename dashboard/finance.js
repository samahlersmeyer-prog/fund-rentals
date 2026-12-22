/*
 * The Fund · returns, debt and reserves math for the owner dashboard. Pure functions, no DOM.
 * Loaded in the page as window.FundFinance; tested in node (tests/finance.test.js).
 *
 * Inputs come from getDashboardData:
 *   properties  P&L "Totals Rental Ops": year-to-date income, costs (loans + other), loans, and the year's property tax per home
 *   holdings    the "Owner Properties" tab: value, balance, rate, payment, cash in per home
 *   months      how many months of rent are entered this year (YTD → a year is × 12 / months)
 *   insuranceYtd  portfolio insurance this year; the P&L books it to General Business, so it's spread by rent share here
 */
(function (root) {
  var RULES = {
    RESERVE_MONTHS: 3,      // months of all-in costs (loans, tax, insurance, utilities, repairs) kept in the bank
    RESERVE_PER_DOOR: 1500, // plus this per unit for big-ticket replacements (roof, furnace, water heater)
    STALE_DAYS: 183,        // a value or loan balance older than this is flagged for an update
    MAX_COMPS_GAP: 0.15,    // a comps estimate further than this from the grown appraisal is flagged, not used
    MARKET_GROWTH: 0.03,    // a year, for growing an appraisal to today. Fort Wayne ran +2.6% (Zillow, Jun 2026) to
                            // +4.2% (Redfin, spring 2026) a year; the low end keeps borrowing decisions safe.
    // Strategy (Growth tab): the plan runs to the year Sam turns 50.
    TARGET_YEAR: 2040,
    RENT_GROWTH: 0.03, COST_GROWTH: 0.035,
    REPAIRS_EXTRA: 0.05,    // of rent, on top of booked repairs: older homes run 8–10% of rent over time
    // A typical buy in our buy box: 25% down + closing, a 20-year bank loan at 7.25%.
    // opexPct: tax, insurance, repairs, capex and turnover on an older home; 40% is what lenders and the team used.
    BUY: { price: 130000, cashPct: 0.28, loanPct: 0.75, rent: 1450, opexPct: 0.4, rate: 0.0725, years: 20, valuePct: 1.1 },
    // No cash out of pocket: buy under value, rehab, refi at 75% of the appraisal so the new loan
    // repays everything we put in. `bridge` (of value) is cash we front for purchase + rehab until the refi; it comes back.
    // The bank sizes the refi loan to the lower of ltv × value and what the rent carries at `dscr` (NOI ÷ payment), so
    // with Bippus some cash usually stays in the house.
    NCOOP: { ltv: 0.75, bridge: 0.3, perYear: 0.5, dscr: 1.25 },
    // Bippus's 20-year commercial notes reprice every 5 years (5-year FHLB rate + 3%).
    RESET: { every: 5, rate: 0.0725 },
    // Two kinds of risk (today's dollars, grown with costs or values):
    //   Portfolio: every home we own carries a yearly expected cost of big problems (eviction, lawsuit, casualty) plus
    //   our time; each home we add raises that rate `climb` for every home, the ones we have too.
    //   Project: each buy has a chance the rehab or appraisal leaves cash in the house (`overPct` × `overAmt`, stays as
    //   equity) and a chance a contractor walks with money (`theftPct` × `theftAmt`, gone). Expected values per buy.
    RISK: { perHome: 1000, climb: 0.05 },
    PROJECT: { overPct: 0.25, overAmt: 20000, theftPct: 0.05, theftAmt: 30000 },
    // Managing other owners' homes (owners.html pricing). Rent, split, hours and costs are planning guesses, not quotes.
    // hrs: our hours a door a year; staff: who we pay once we're past the doors two people with day jobs can carry.
    MGMT: { pct: 0.07, place: 399, rent: 1300, occ: 0.95, turnYears: 2.5, split: 0.2, fixed: 3000, perDoor: 25, hrs: 15,
      staff: [[40, 30000, 0.4], [90, 55000, 0.15]] }, // [from doors, pay a year, share of the hours still ours]
  };

  // Yearly fees, costs, net and our hours for managing `doors` homes for other owners.
  function mgmt(doors, m) {
    m = m || RULES.MGMT;
    var fees = doors * (m.rent * 12 * m.occ * m.pct + m.place / m.turnYears), keep = fees * (1 - m.split);
    var hire = m.staff.filter(function (x) { return doors >= x[0]; }).pop(), pay = hire ? hire[1] : 0;
    var hours = doors * m.hrs * (hire ? hire[2] : 1), net = keep - m.fixed - doors * m.perDoor - pay;
    return { doors: doors, fees: fees, keep: keep, staff: pay, net: net, hours: hours, perHour: hours ? net / hours : null };
  }

  function num(x) { return typeof x === "number" && isFinite(x) ? x : null; }
  function days(fromYmd, now) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromYmd || "");
    if (!m) return null;
    return Math.floor((now - new Date(+m[1], +m[2] - 1, +m[3])) / 864e5);
  }

  /** Monthly payment on a fully amortizing loan. */
  function pmt(balance, annualRate, months) {
    if (!balance || !months) return 0;
    var r = annualRate / 12;
    return r ? balance * r / (1 - Math.pow(1 + r, -months)) : balance / months;
  }

  /** The rate that makes `payment` pay off `balance` in `months` (bisection). null if it can't. */
  function impliedRate(balance, payment, months) {
    if (!(balance > 0 && payment > 0 && months > 0) || payment * months <= balance) return null;
    var lo = 0, hi = 0.5;
    for (var i = 0; i < 100; i++) {
      var mid = (lo + hi) / 2;
      if (pmt(balance, mid, months) < payment) lo = mid; else hi = mid;
    }
    return Math.round(((lo + hi) / 2) * 10000) / 10000;
  }

  /** Months from `now` to a maturity given as a year ("2045") or a date ("2045-02-18"). */
  function monthsTo(maturity, now) {
    var s = String(maturity || ""), m = /^(\d{4})(?:-(\d{2}))?/.exec(s);
    if (!m) return null;
    var y = +m[1], mo = m[2] ? +m[2] - 1 : now.getMonth();
    return Math.max(0, (y - now.getFullYear()) * 12 + (mo - now.getMonth()));
  }

  /**
   * Per-home returns and debt, plus portfolio totals and what data is missing.
   * Returns { homes: [...], total: {...}, missing: [...], unmatched: [...] }.
   */
  function returns(properties, holdings, months, insuranceYtd, now, rentByUnit) {
    now = now || new Date();
    var P = properties || {}, H = (holdings && holdings.rows) || [];
    var names = P.names || [];
    var k = months > 0 ? 12 / months : 0;
    var idx = {}; names.forEach(function (n, i) { idx[n.toLowerCase()] = i; });
    // Insurance sits in General Business on the P&L; spread it over the homes by their share of rent.
    var rentHomes = H.map(function (h) { var i = idx[h.name.toLowerCase()]; return i == null ? 0 : (P.income || [])[i] || 0; });
    var rentAll = rentHomes.reduce(function (a, b) { return a + b; }, 0);

    var homes = H.map(function (h, j) {
      var i = idx[h.name.toLowerCase()], has = i != null;
      var inc = has ? (P.income || [])[i] || 0 : 0;
      var loansYtd = has ? (P.loans || [])[i] || 0 : 0;
      var other = has ? ((P.costs || [])[i] || 0) - loansYtd : 0;
      var tax = has ? (P.taxes || [])[i] || 0 : 0; // already the whole year's bill
      var ins = rentAll ? (insuranceYtd || 0) * rentHomes[j] / rentAll : 0;
      var noi = has ? (inc - other - ins) * k - tax : null;
      var payment = num(h.payment) || (loansYtd && months ? loansYtd / months : null);
      var ds = payment ? payment * 12 : (h.balance ? null : 0);
      var left = monthsTo(h.maturity, now);
      var rate = num(h.rate), rateEst = false;
      if (rate == null && h.balance > 0 && payment && left) { rate = impliedRate(h.balance, payment, left); rateEst = rate != null; }
      var x = {
        name: h.name, units: h.units, lender: h.lender, notes: h.notes, inPnl: has, marketRent: num(h.marketRent), nextTax: num(h.nextTax), nextTaxYear: num(h.nextTaxYear),
        income: has ? inc * k : null, other: has ? other * k : null, insurance: ins * k, tax: has ? tax : null,
        noi: noi, debtService: ds, cashFlow: noi != null && ds != null ? noi - ds : null,
        value: num(h.value), balance: num(h.balance), cashIn: num(h.cashIn), cost: num(h.cost),
        rate: rate, rateEst: rateEst, payment: payment, monthsLeft: left,
        valueAge: days(h.valueAsOf, now), balanceAge: days(h.balanceAsOf, now),
      };
      // Fully rented: today's rents for a whole year in place of what actually came in (other costs, tax, loan unchanged).
      var roll = (h.units || []).reduce(function (a, u) { return a + ((rentByUnit || {})[u] || 0); }, 0) * 12;
      x.rentRoll = roll || null;
      x.vacancy = roll && x.income != null ? Math.max(0, roll - x.income) : null;
      x.fullNoi = roll && x.noi != null ? x.noi + (roll - x.income) : null;
      x.fullCashFlow = x.fullNoi != null && ds != null ? x.fullNoi - ds : null;
      x.fullDscr = x.fullNoi != null && ds ? x.fullNoi / ds : null;
      x.cap = x.noi != null && x.value ? x.noi / x.value : null;
      x.dscr = x.noi != null && x.debtService ? x.noi / x.debtService : null;
      x.coc = x.cashFlow != null && x.cashIn ? x.cashFlow / x.cashIn : null;
      x.equity = x.value != null && x.balance != null ? x.value - x.balance : null;
      x.ltv = x.value && x.balance != null ? x.balance / x.value : null;
      x.flags = [];
      if (!has) x.flags.push("not found in the P&L's Ops summary (check the name)");
      if (x.value == null) x.flags.push("value");
      else if (x.valueAge > RULES.STALE_DAYS) x.flags.push("value is " + Math.round(x.valueAge / 30) + " months old");
      if (x.balance == null) x.flags.push("loan balance");
      else if (x.balanceAge > RULES.STALE_DAYS) x.flags.push("balance is " + Math.round(x.balanceAge / 30) + " months old");
      if (x.balance > 0 && num(h.rate) == null) x.flags.push(rateEst ? "rate (estimated from payment)" : "rate");
      if (x.cashIn == null) x.flags.push("cash in");
      return x;
    });

    var t = { income: 0, noi: 0, debtService: 0, cashFlow: 0, value: 0, balance: 0, cashIn: 0, valueNoi: 0, cocFlow: 0, fullCashFlow: 0, vacancy: 0 };
    homes.forEach(function (x) {
      t.fullCashFlow += x.fullCashFlow != null ? x.fullCashFlow : x.cashFlow || 0;
      t.vacancy += x.vacancy || 0;
      if (x.noi != null) { t.income += x.income; t.noi += x.noi; }
      if (x.debtService != null) t.debtService += x.debtService;
      if (x.cashFlow != null) t.cashFlow += x.cashFlow;
      if (x.value != null) { t.value += x.value; if (x.noi != null) t.valueNoi += x.noi; }
      if (x.balance != null && x.value != null) t.balance += x.balance;
      if (x.cashIn != null && x.cashFlow != null) { t.cashIn += x.cashIn; t.cocFlow += x.cashFlow; }
    });
    t.cap = t.value ? t.valueNoi / t.value : null;
    t.dscr = t.debtService ? t.noi / t.debtService : null;
    t.ltv = t.value ? t.balance / t.value : null;
    t.equity = t.value - t.balance;
    t.coc = t.cashIn ? t.cocFlow / t.cashIn : null;
    t.homesWithValue = homes.filter(function (x) { return x.value != null; }).length;
    t.homesWithCash = homes.filter(function (x) { return x.cashIn != null; }).length;

    var missing = {};
    homes.forEach(function (x) { x.flags.forEach(function (f) { (missing[f] = missing[f] || []).push(x.name); }); });
    var held = H.map(function (h) { return h.name.toLowerCase(); });
    var unmatched = names.filter(function (n, i) {
      return !/general business/i.test(n) && held.indexOf(n.toLowerCase()) < 0 && ((P.income || [])[i] || 0) > 0;
    });
    return { homes: homes, total: t, missing: Object.keys(missing).map(function (f) { return { what: f, homes: missing[f] }; }), unmatched: unmatched };
  }

  /**
   * Highest rate first (avalanche); ties go to the smaller balance. Loans without a balance are left out.
   * `others` are the balance sheet's other debts (cards, partner loans, notes), so a 29% card outranks a 7% mortgage.
   */
  function payoffOrder(homes, others) {
    var loans = (homes || []).filter(function (x) { return x.balance > 0; }).map(function (x) {
      return { name: x.name, lender: x.lender, balance: x.balance, rate: x.rate, rateEst: x.rateEst, payment: x.payment };
    }).concat((others || []).filter(function (r) { return r.kind === "debt" && r.amount > 0; }).map(function (r) {
      return { name: r.item, lender: "", balance: r.amount, rate: r.rate, rateEst: false, payment: null, other: true };
    }));
    loans.forEach(function (o) { o.interestPerMonth = o.rate != null ? o.balance * o.rate / 12 : null; });
    return loans.sort(function (a, b) {
      if (a.rate == null && b.rate == null) return a.balance - b.balance;
      if (a.rate == null) return 1;
      if (b.rate == null) return -1;
      return b.rate - a.rate || a.balance - b.balance;
    });
  }

  /**
   * Balance sheet: what the Fund owns and owes today (homes at market value) next to the 2025 return (cost less
   * depreciation). Rows come from the Owner Balance Sheet tab. A row left without an Amount is filled in: "cash"
   * from the latest bank balance, "home"/"propert" from Owner Properties values, "mortgage" from their balances.
   */
  function balanceSheet(sheet, homes, cash) {
    var rows = (sheet && sheet.rows) || [];
    var sum = function (k) { return (homes || []).reduce(function (a, x) { return a + (x[k] || 0); }, 0); };
    var fill = function (r) {
      if (r.amount != null) return { now: r.amount, auto: false };
      if (/cash|bank/i.test(r.item)) return { now: cash, auto: true };
      if (/home|propert/i.test(r.item)) return { now: sum("value"), auto: true };
      if (/mortgage/i.test(r.item)) return { now: sum("balance"), auto: true };
      return { now: null, auto: false };
    };
    var out = { assets: [], debts: [], deposits: [] };
    rows.forEach(function (r) {
      var f = fill(r), line = { item: r.item, now: f.now, auto: f.auto, book: r.book, rate: r.rate, asOf: r.asOf, notes: r.notes };
      (r.kind === "asset" ? out.assets : r.kind === "deposit" ? out.deposits : out.debts).push(line);
    });
    var tot = function (list, k) { return list.reduce(function (a, x) { return a + (x[k] || 0); }, 0); };
    var owe = out.debts.concat(out.deposits);
    out.total = { assets: tot(out.assets, "now"), owed: tot(owe, "now"), assetsBook: tot(out.assets, "book"), owedBook: tot(owe, "book") };
    out.total.equity = out.total.assets - out.total.owed;
    out.total.equityBook = out.total.assetsBook - out.total.owedBook;
    out.total.debtRatio = out.total.assets ? out.total.owed / out.total.assets : null;
    out.missing = out.assets.concat(owe).filter(function (x) { return x.now == null; }).map(function (x) { return x.item; });
    return out;
  }

  /**
   * How much cash to keep and how much is free to use.
   * monthlyCosts: everything going out in a normal month, with property tax spread over 12.
   */
  function reserves(cash, monthlyCosts, doors, rules) {
    rules = rules || RULES;
    var operating = monthlyCosts * rules.RESERVE_MONTHS, capex = doors * rules.RESERVE_PER_DOOR, target = operating + capex;
    return { cash: cash, operating: operating, capex: capex, target: target, free: cash == null ? null : cash - target,
      months: cash == null || !monthlyCosts ? null : cash / monthlyCosts };
  }

  /**
   * Today's value of a home. `appraised` + `asOf` = the Owner Properties value and its date; `est` = the comps estimate
   * ({ value, comps, miss }) or null. Returns the appraisal grown by the market since its date ("indexed"), the estimate,
   * the value to use (the estimate when it rests on 3+ comps, a likely miss of 10% or less, and lands within
   * MAX_COMPS_GAP of the indexed value; else indexed; null with no appraisal) and the lower of the two for borrowing.
   */
  function valueNow(appraised, asOf, est, now, rules, pick) {
    rules = rules || RULES;
    pick = String(pick || "").toLowerCase();
    if (appraised == null && !(est && est.value)) return null;
    var age = days(asOf, now), years = age == null ? 0 : Math.max(0, age) / 365.25;
    var indexed = appraised == null ? null : Math.round(appraised * Math.pow(1 + rules.MARKET_GROWTH, years) / 1000) * 1000;
    var good = !!(est && est.value && est.comps >= 3 && est.miss <= 0.1);
    // Comps that land far from the appraisal usually mean the comps missed something (a full renovation in a cheaper
    // block, a duplex priced as a house): keep the appraisal and flag it rather than swing the books.
    var off = good && indexed != null && Math.abs(est.value / indexed - 1) > rules.MAX_COMPS_GAP;
    var source = indexed == null ? "unappraised" : good && !off ? "comps" : off ? "disagree" : "indexed";
    // The owners' call on the Owner Properties tab ("Use value") wins over the automatic choice.
    if (pick === "appraisal" && indexed != null) source = "picked appraisal";
    if (pick === "comps" && est && est.value) source = "picked comps";
    // A home with no appraisal shows its estimate but stays out of the totals until someone checks it.
    var use = source === "comps" || source === "picked comps" ? est.value : indexed;
    var low = [indexed, est && est.value].filter(function (v) { return v != null; });
    // Borrowing: the lower of the two, unless the owners picked one (they've seen both).
    var low2 = /^picked/.test(source) ? use : use == null ? null : Math.min.apply(null, low);
    return { appraised: appraised, asOf: asOf, indexed: indexed, est: est && est.value || null, good: good, value: use,
      low: low2, source: source };
  }

  /**
   * The open month projected to its end, for the P&L table's "(projected)" column. Shown only, never saved.
   *   Rent: what's in so far plus each lease's unpaid balance. "In so far" is the Ops tab's postings or the rent log's
   *     payments, whichever is more: Ops is posted by hand and lags the log, and mixing Ops postings with balances owed
   *     against the log drops every payment that's logged but not posted yet.
   *   Loans and insurance: last closed month's amount when this month's isn't in yet. Utilities and repairs: the
   *     recent average when this month's is lower. Property tax: as entered. Nothing comes in under what's in already.
   * part {income, loans, taxes, insurance, utilities, expenses}: this month on the Ops tab. leases [{due, paid}]: the
   * rent roll this month. known {loans, insurance, utilities, expenses}: what a full month usually runs.
   * Returns the table's lines: [income, loans, tax, other, insurance, utilities, repairs, total out, profit].
   */
  function projectMonth(part, leases, known) {
    var paid = 0, owed = 0, up = function (a, b) { return Math.max(a || 0, b || 0); };
    (leases || []).forEach(function (x) { paid += x.paid || 0; if (x.due - x.paid >= 1) owed += x.due - x.paid; });
    var inc = up(part.income, paid) + owed, ln = up(part.loans, known.loans), ins = up(part.insurance, known.insurance);
    var ut = up(part.utilities, known.utilities), ex = up(part.expenses, known.expenses), tx = part.taxes || 0;
    var r = function (n) { return Math.round(n * 100) / 100; }, other = ins + ut + ex, out = ln + tx + other;
    return [inc, ln, tx, other, ins, ut, ex, out, inc - out].map(r);
  }

  /**
   * Year-by-year plan for the business: what free cash does each year and where that leaves the Fund in `toYear`.
   * s: { year, income, opex (both a year, today), cash (above reserves), loans: [{ name, balance, rate, payment, months }],
   *      rentGrowth, costGrowth, value (today, all homes), appreciation,
   *      buy: { price, cashPct (down + closing + rehab, of price), loanPct, rent (a month), opexPct (of rent), rate, years, valuePct } }
   *   A bought home's price, rent and costs grow with the rest from the year it's bought.
   *   A loan with no payment is interest-only (the owner loans) until paid off by hand.
   *   flip: profit a year from flips, added to cash every year (0 = no flips).
   *   tax, ins: today's property tax and insurance a year (left out of opex), growing at taxGrowth and insGrowth.
   *   cashRate: what cash held in the bank earns a year.
   *   resetRate: the rate a loan with `resets` (years it reprices, from s.loans) moves to; its payment re-amortizes over
   *     the months it has left.
   *   vacancy: share of a bought home's rent lost to empty months and turnover (today's homes come in with it applied).
   *   risk: { perHome, climb, homes0 } portfolio risk: with `homes0` homes today and n bought, a year costs
   *     (homes0 + n) × perHome × (1 + climb × n), grown with costs, out of free cash.
   *   project: { overPct, overAmt, theftPct, theftAmt } per buy: overPct × overAmt of extra cash goes in (the loan is that
   *     much smaller) and theftPct × theftAmt is lost, both grown with values.
   *   ncoop: { ltv, bridge, perYear } for "ncoop" buys: a home worth buy.price bought and rehabbed for ltv of its value,
   *     refinanced at ltv so no cash stays in. Needs bridge × price on hand to start one; perYear can be 0.5 (one every 2 years).
   * plan: { grow: "none" | "paydown" | "buy" | "buy-then-paydown" | "ncoop", until (last year of reinvesting), buyUntil (hybrid),
   *         draw (paid to the owners each year before reinvesting), keepUntil (no payouts through this year: cash is held),
   *         maxHomes (stop buying after this many), cashGoal (once every loan is paid off, buy homes with cash
   *         until a year's free cash reaches this, in start-year dollars, grown 3% a year), park (true: while saving up to buy, cash sits on the highest-rate interest-only line, so it
   *         saves that line's rate instead of earning cashRate; we draw it back to buy), buyYears (loan term on homes bought, default buy.years), order ("rate": highest rate first; default: most payment freed per
   *         dollar), keepOwner (leave interest-only owner loans alone), bump (one-time rent raise to market, share of rent,
   *         phased in over the first year) }
   *   While reinvesting, each year's free cash goes to the plan; after `until` it's all paid out to the owners.
   *   "ncoop" buys at its pace and puts cash above the bridge on the loans (pay-down rules below).
   *   Pay-down goes to the loan that frees the most monthly payment per dollar (payment ÷ balance), so cash flow rises
   *   fastest; interest-only loans count their interest as the payment.
   * Returns { years: [{ year, income, noi, debtService, freeCash, paidOut, debt, value, equity, homesBought }], at: (last row) }.
   */
  function strategy(s, plan, toYear) {
    plan = plan || {};
    var loans = (s.loans || []).map(function (l) { return { name: l.name, start: l.balance, balance: l.balance, rate: l.rate, payment: l.payment || 0, io: !l.payment, off: null, left: l.months || 0, resets: l.resets || [] }; });
    var income = s.income * (1 + (plan.bump || 0)), opex = s.opex, value = s.value, cash = s.cash || 0, bought = 0, out = [];
    var tax = s.tax || 0, ins = s.ins || 0, taxG = s.taxGrowth != null ? s.taxGrowth : s.costGrowth, insG = s.insGrowth != null ? s.insGrowth : s.costGrowth;
    var B = s.buy || {}, F = s.refi, N = s.ncoop || RULES.NCOOP, credit = Math.max(0, 1 - N.perYear); // first buy lands in year one
    var addHome = function (y, loan, price, rent) {
      loans.push({ name: "Home bought " + y, start: loan, balance: loan, rate: B.rate, payment: pmt(loan, B.rate, (plan.buyYears || B.years) * 12), io: false, off: null, bought: y });
      // Bought at year end: its first rent lands next year, after this year's growth step below.
      income += rent * 12 * (1 - (s.vacancy || 0)) / (1 + s.rentGrowth); opex += rent * 12 * B.opexPct / (1 + s.costGrowth); value += price / (1 + s.appreciation);
    };
    var payDown = function (ev, keep) {
      loans.filter(function (l) { return l.balance > 0 && !(plan.keepOwner && l.io); })
        .sort(function (a, b) { return plan.order === "rate" ? b.rate - a.rate || a.balance - b.balance : payPower(b) - payPower(a) || b.rate - a.rate; })
        .forEach(function (l) { var x = Math.min(cash - keep, l.balance); if (x > 0) { ev.extra.push({ name: l.name, amount: x }); l.balance -= x; cash -= x; } });
    };
    // Debt-free: buy homes outright with the cash until the year's free cash reaches the goal.
    var cashBuys = 0, cashBuy = function (ev, y, free) {
      if (!plan.cashGoal || free >= plan.cashGoal * Math.pow(1.03, y - s.year)) return;
      if (loans.some(function (l) { return l.balance > 0; })) return;
      var price = B.price * Math.pow(1 + s.appreciation, y - s.year), rent = B.rent * Math.pow(1 + s.rentGrowth, y - s.year);
      var allIn = price * (1 + (B.cashPct || 0.28) - (1 - (B.loanPct || 0.75))); // price plus the same closing and rehab a 25%-down buy carries
      while (cash >= allIn) { cash -= allIn; bought++; cashBuys++; ev.buys++; ev.cash = (ev.cash || 0) + 1; addHome(y, 0, price * (B.valuePct || 1), rent); }
    };
    for (var y = s.year; y <= toYear; y++) {
      // Refinance: every amortizing loan at or above `min` moves to the new rate over a fresh term.
      if (F && F.year === y) loans.forEach(function (l) {
        if (!l.io && l.balance > 0 && l.rate >= F.min) { l.rate = F.rate; l.payment = pmt(l.balance, F.rate, (F.years || 20) * 12); l.refi = true; }
      });
      // A commercial note reprices on its reset year and its payment re-amortizes over what's left of the term.
      if (s.resetRate) loans.forEach(function (l) {
        if (!l.io && l.balance > 0 && l.left > 0 && l.resets.indexOf(y) >= 0) { l.rate = s.resetRate; l.payment = pmt(l.balance, l.rate, l.left); l.reset = y; }
      });
      var interest = Math.max(0, cash) * (s.cashRate || 0);
      // Saving up to buy: park the cash on the interest-only line (a line of credit we can draw back), so it saves that rate.
      var saving = plan.park && y <= (plan.until || 0) && !(bought >= plan.maxHomes) && (plan.grow === "buy" || plan.grow === "ncoop");
      if (saving && cash > 0) {
        var line = loans.filter(function (l) { return l.io && l.balance > 0; }).sort(function (a, b) { return b.rate - a.rate; })[0];
        if (line) { var on = Math.min(cash, line.balance); interest = on * line.rate + (cash - on) * (s.cashRate || 0); }
      }
      var noi = income - opex - tax - ins, ds = 0, ev = { extra: [], buys: 0, off: [] };
      for (var m = 0; m < 12; m++) loans.forEach(function (l) {
        if (l.balance <= 0) return;
        var int = l.balance * l.rate / 12, pay = l.io ? int : Math.min(l.payment, l.balance + int);
        l.balance -= pay - int; ds += pay;
        if (l.balance < 0.01) l.balance = 0;
      });
      loans.forEach(function (l) { l.left = Math.max(0, l.left - 12); });
      var Rk = s.risk || { perHome: 0, climb: 0 }, doors = (Rk.homes0 || 0) + bought;
      var risk = doors ? doors * Rk.perHome * (1 + Rk.climb * bought) * Math.pow(1 + s.costGrowth, y - s.year) : 0;
      var Pj = s.project || {}, grow = Math.pow(1 + s.appreciation, y - s.year);
      var overrun = (Pj.overPct || 0) * (Pj.overAmt || 0) * grow, stolen = (Pj.theftPct || 0) * (Pj.theftAmt || 0) * grow;
      var free = noi - ds - risk + interest, paid = 0, mode = y > (plan.until || 0) ? "none"
        : plan.grow === "buy-then-paydown" ? (y <= (plan.buyUntil || 0) ? "buy" : "paydown") : plan.grow || "none";
      cash += free + (s.flip || 0);
      // A set yearly draw for the owners comes out first, even while reinvesting.
      if (mode !== "none" && plan.draw > 0 && cash > 0) { paid = Math.min(cash, plan.draw); cash -= paid; }
      if (mode === "buy") {
        var price = B.price * Math.pow(1 + s.appreciation, y - s.year), rent = B.rent * Math.pow(1 + s.rentGrowth, y - s.year);
        var need = price * B.cashPct;
        while (need > 0 && cash >= need + overrun + stolen && !(bought >= plan.maxHomes)) {
          cash -= need + overrun + stolen; bought++; ev.buys++; ev.project = (ev.project || 0) + overrun + stolen;
          addHome(y, price * B.loanPct, price * (B.valuePct || 1), rent);
        }
        if (bought >= plan.maxHomes) { payDown(ev, 0); cashBuy(ev, y, free); } // done buying: cash goes on the loans, then (if set) buys outright
      } else if (mode === "ncoop") {
        var worth = B.price * Math.pow(1 + s.appreciation, y - s.year), bridge = worth * N.bridge;
        credit += N.perYear;
        var nrent = B.rent * Math.pow(1 + s.rentGrowth, y - s.year), allIn = worth * N.ltv;
        // What the rent carries: a year's NOI over the DSCR, as a loan at today's buy rate and term.
        var carry = N.dscr ? nrent * 12 * (1 - (s.vacancy || 0)) * (1 - B.opexPct) / N.dscr / (pmt(1, B.rate, B.years * 12) * 12) : Infinity;
        var nloan = Math.max(0, Math.min(allIn - overrun, carry)), stays = allIn - nloan; // our cash left in the house (overrun included)
        while (credit >= 1 && cash >= Math.max(bridge, stays + stolen) && !(bought >= plan.maxHomes)) {
          credit--; bought++; ev.buys++; cash -= stays + stolen; ev.project = (ev.project || 0) + stays + stolen;
          addHome(y, nloan, worth, nrent);
        }
        payDown(ev, bridge);
      } else if (mode === "paydown") {
        payDown(ev, 0); cashBuy(ev, y, free);
        if (cash > 0 && !(plan.keepUntil >= y)) { paid += cash; cash = 0; } // nothing left to pay off; held instead while we take nothing out
      } else if (mode === "none" && cash > 0 && !(plan.keepUntil >= y)) { paid += cash; cash = 0; } // while we take nothing out, it piles up in the bank
      loans.forEach(function (l) { if (l.balance <= 0 && l.off == null) { l.off = y; ev.off.push(l.name); } });
      var debt = loans.reduce(function (a, l) { return a + l.balance; }, 0);
      out.push({ year: y, mode: mode, income: income, noi: noi, debtService: ds, risk: risk, freeCash: free, paidOut: paid, debt: debt, value: value, held: cash,
        equity: value - debt + Math.max(0, cash), homesBought: bought, cashBuys: cashBuys, loansLeft: loans.filter(function (l) { return l.balance > 0; }).length, ev: ev });
      income *= 1 + s.rentGrowth; opex *= 1 + s.costGrowth; value *= 1 + s.appreciation; tax *= 1 + taxG; ins *= 1 + insG;
    }
    return { years: out, at: out[out.length - 1], loans: loans, paidTotal: out.reduce(function (a, r) { return a + r.paidOut; }, 0) };
  }
  // Monthly payment freed per dollar paid off; an interest-only loan frees its interest.
  function payPower(l) { return l.io ? l.rate / 12 : l.payment / l.balance; }

  /**
   * Every plan worth comparing, scored to the year `T` (Sam at 50) and ten years on. `draw` applies to all of them.
   * goal: "income" (most a year at T), "cash" (most paid out by T + 10), "equity" (most equity at T) or "target":
   *   reach `target` (free cash a year at T, future dollars), and among plans that do, pay out the most before T.
   *   Plans that miss rank below every plan that hits, by how close they get.
   * payFrom: the first year we may pay ourselves out of free cash (draw aside). A plan that starts paying out sooner is
   *   marked `early` and ranks after every plan that doesn't; it stays in the list for comparison. 0 = any year.
   *   Until then every plan holds what it doesn't spend, so coasting means cash piling up in the bank.
   * Returns the plans best first: { plan, r, atT, outT, out10, debtFree, hits, early, score }.
   */
  function plans(s, T, goal, draw, target, payFrom) {
    var list = [{ grow: "none" }], y0 = s.year;
    for (var y = y0; y <= T; y++) list.push({ grow: "paydown", until: y });
    for (var b = y0; b < T; b++) list.push({ grow: "buy-then-paydown", until: T, buyUntil: b });
    for (var u = y0 + 2; u <= T; u++) list.push({ grow: "buy", until: u }, { grow: "ncoop", until: u });
    return list.map(function (p) {
      p.draw = draw || 0;
      if (payFrom > 0) p.keepUntil = payFrom - 1;
      var r = strategy(s, p, T + 10), at = function (yr) { return r.years.filter(function (x) { return x.year === yr; })[0]; };
      var by = function (yr) { return r.years.reduce(function (a, x) { return a + (x.year <= yr ? x.paidOut : 0); }, 0); };
      var free = r.years.filter(function (x) { return x.debt < 1; })[0];
      var o = { plan: p, r: r, atT: at(T), outT: by(T), out10: by(T + 10), debtFree: free ? free.year : null };
      o.hits = target > 0 && o.atT.freeCash >= target;
      // Coasting (buy nothing, normal payments) is the baseline: it banks its cash while we take nothing out, so it's never early.
      o.early = payFrom > 0 && p.grow !== "none" && p.until < payFrom - 1;
      o.score = goal === "cash" ? o.out10 : goal === "equity" ? o.atT.equity : goal === "target" ? (o.hits ? 1e12 + o.outT : o.atT.freeCash) : o.atT.freeCash;
      return o;
    }).sort(function (a, b) { return (a.early - b.early) || (b.score - a.score) || (b.atT.freeCash - a.atT.freeCash); });
  }


  /**
   * The end game: what the paid-off homes pay us from 50 on under each way to use them, after tax, and what's left for the kids.
   * e (the whole Fund, dollars at 50): { noi (a year, after risk), value, cash, basis (adjusted), depTaken, depYear (still
   *   deductible a year), depLeft (years of it left), rate, years (refi term), ltv (small refi), dscr (bank's coverage),
   *   draw (share of invested cash we spend a year), invest (what invested cash earns a year), buyCap (NOI ÷ price of a home
   *   bought with cash), buyRisk (risk + hassle a year per $1 of homes bought, so more homes cost more), ordTax, cgTax, recapTax (rates), sellCost (share of value), qbi (true: 20% off rent tax),
   *   growth (NOI a year), appreciation, infl, span (years to run, e.g. 30 for 50 → 80),
   *   owed: [{ balance, rate, payment (a month; 0 = interest-only) }] still owed at 50: kept when we hold, paid off by a refi or a sale }
   * Every option runs year by year: rent grows, the refi loan amortizes on a fixed payment, depreciation runs out, the
   * invested cash grows and we spend `draw` of it. Money after year one is turned into dollars at 50 with `infl`.
   * Returns [{ key, loan, income (year one), cash, taxNow, keep (at 50), dscr, constant, series (income a year, dollars at
   *   50), total (sum of series), kids (net worth at the end, dollars at 50) }] for hold, small, max, spend, buy and sell.
   */
  function endgame(e) {
    var k = pmt(1, e.rate, e.years * 12) * 12, q = e.qbi ? 0.8 : 1, span = e.span || 1, infl = e.infl || 0;
    var g = e.growth || 0, app = e.appreciation || 0, inv = e.invest || 0, depLeft = e.depLeft == null ? span : e.depLeft;
    // shortcut: the whole draw on invested cash is taxed at the gains rate (safe side); a real portfolio mixes principal in.
    // spend: the borrowed cash is spent evenly over the loan's term (a level draw; what's not yet spent earns `invest`).
    var level = inv ? 1 / ((1 - Math.pow(1 + inv, -e.years)) / inv) : 1 / e.years;
    var owed = (e.owed || []).filter(function (l) { return l.balance > 0; }), O = owed.reduce(function (a, l) { return a + l.balance; }, 0);
    var run = function (key, loan, lump, homes, taxNow, spend) {
      // Holding keeps today's loans on their own payments; a refi or a sale pays them off first.
      var old = key === "hold" ? owed.map(function (l) { return { b: l.balance, r: l.rate, p: l.payment || l.balance * l.rate / 12 }; }) : [];
      var bal = loan, pay = loan * k, cash = lump, extra = homes ? lump * (e.buyCap - (e.buyRisk || 0)) : 0, newDep = homes ? lump * 0.8 / 27.5 : 0;
      if (homes) cash = 0;
      var series = [], value = e.value + (homes ? lump : 0) - (key === "sell" ? e.value : 0);
      for (var t = 0; t < span; t++) {
        var grow = Math.pow(1 + g, t), rent = key === "sell" ? 0 : (e.noi + extra) * grow, int = 0, paid = 0;
        for (var m = 0; m < 12 && bal > 0; m++) { var i = bal * e.rate / 12, p = Math.min(pay / 12, bal + i); bal -= p - i; int += i; paid += p; }
        if (bal < 0.01) bal = 0;
        old.forEach(function (l) { for (var m = 0; m < 12 && l.b > 0; m++) { var i = l.b * l.r / 12, p = Math.min(l.p, l.b + i); l.b -= p - i; int += i; paid += p; } });
        var dep = (t < depLeft ? e.depYear : 0) + (t < 27 ? newDep : 0), taxable = Math.max(0, rent - int - dep);
        var earn = cash * inv, take = spend ? Math.min(cash + earn, lump * level) : cash * e.draw; cash = cash + earn - take;
        // Spending borrowed cash isn't taxed; only what it earns while it waits is (at the gains rate).
        var after = spend ? take - earn * e.cgTax : take * (1 - e.cgTax);
        series.push((rent - paid - taxable * q * e.ordTax + after) / Math.pow(1 + infl, t));
      }
      var end = (value * Math.pow(1 + app, span) - bal - old.reduce(function (a, l) { return a + Math.max(0, l.b); }, 0) + cash) / Math.pow(1 + infl, span);
      return { key: key, loan: loan, income: series[0], cash: lump, taxNow: taxNow || 0, keep: key === "sell" ? lump : e.value + e.cash,
        dscr: pay ? e.noi / pay : null, constant: k, series: series, total: series.reduce(function (a, b) { return a + b; }, 0), kids: end };
    };
    var max = Math.max(0, Math.min(0.75 * e.value, e.noi / e.dscr / k)), small = Math.min(max, e.ltv * e.value);
    var net = e.value * (1 - e.sellCost), gain = Math.max(0, net - e.basis), recap = Math.min(gain, e.depTaken);
    var tax = recap * e.recapTax + (gain - recap) * e.cgTax, lump = net - tax + e.cash - O;
    var out = function (L) { return Math.max(0, L - O); }; // cash in hand after the refi pays off what we owe
    var hold = run("hold", 0, 0); hold.kids += e.cash / Math.pow(1 + infl, span) * Math.pow(1 + inv, span);
    return [hold, run("small", small, out(small)), run("max", max, out(max)), run("spend", max, out(max), false, 0, true),
      run("buy", max, out(max), true), run("sell", 0, lump, false, tax)];
  }

  var api = { RULES: RULES, mgmt: mgmt, strategy: strategy, plans: plans, endgame: endgame, payPower: payPower, projectMonth: projectMonth, pmt: pmt, impliedRate: impliedRate, monthsTo: monthsTo, returns: returns, payoffOrder: payoffOrder, balanceSheet: balanceSheet, valueNow: valueNow, reserves: reserves };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FundFinance = api;
})(this);
