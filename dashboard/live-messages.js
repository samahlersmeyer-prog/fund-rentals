/* Rentals → Messages: every Fund conversation on (260) 254-8558, read live from the Braun hub's database.
   Tenants, applicants, contractors and group texts they're in. Joe's listing threads stay in the hub.
   Signs in once with Google on the hub (Sam, Jack and Emily are on its team list); after that it's instant
   and updates on its own. dashboard.js calls FundLive.data(d) after each render with the portal's data. */
(function () {
  var SDK = "https://www.gstatic.com/firebasejs/11.0.2";
  var CONFIG = {
    apiKey: "AIzaSyAxQiMr5DTFRahAdDP-ONEgwzQaLyvS_Y4", authDomain: "braun-hub.firebaseapp.com", projectId: "braun-hub",
    appId: "1:703242060180:web:15b9a23f85a859aeebcf81",
  };
  var HUB = "https://braun-hub.web.app/#/inbox/";
  var S = { fb: null, user: undefined, convos: null, err: "", open: null, acts: [], stopActs: null, filter: "all", d: null, people: {}, fundSet: {} };

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var key10 = function (p) { var x = String(p || "").replace(/\D/g, ""); return x.length >= 10 ? x.slice(-10) : ""; };
  var pretty = function (p) { var x = key10(p); return x ? "(" + x.slice(0, 3) + ") " + x.slice(3, 6) + "-" + x.slice(6) : String(p || ""); };
  var toDate = function (t) { return t && t.toDate ? t.toDate() : t ? new Date(t) : null; };
  var when = function (t) {
    var d = toDate(t); if (!d || isNaN(d)) return "";
    var today = new Date(); today.setHours(0, 0, 0, 0);
    return d >= today ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };

  // Who's who, from the portal: tenants (with their home) and applicants/contractors.
  function index(d) {
    var units = {}; ((d.portfolio && d.portfolio.units) || []).forEach(function (u) { units[u.id] = u; });
    var people = {};
    (d.contacts || []).forEach(function (c) { var k = key10(c.phone); if (k) people[k] = { name: c.name, sub: c.type === "Prospect" ? "Applicant" + (c.property ? " · " + String(c.property).split(",")[0] : "") : c.type, key: "c:" + c.id }; });
    (d.tenants || []).forEach(function (t) { var k = key10(t.phone); if (k) people[k] = { name: t.name || "Tenant", sub: "Tenant · " + ((units[t.unitId] || {}).address || t.unit || ""), key: "t:" + k }; });
    S.people = people;
  }
  function isFund(c) {
    if (c.group) return (c.members || []).some(function (m) { return S.people[key10(m)]; }) || c.fund === true;
    return !!S.people[key10(c.phone)] || c.fund === true;
  }
  function nameOf(c) {
    if (c.group) return (c.members || []).map(function (m) { var p = S.people[key10(m)]; return p ? p.name.split(" ")[0] : pretty(m); }).join(", ");
    var p = S.people[key10(c.phone)]; return p ? p.name : c.name || c.phonePretty || pretty(c.phone);
  }
  function subOf(c) {
    if (c.group) return "Group text";
    var p = S.people[key10(c.phone)]; return p ? p.sub : "Not in the portal yet";
  }

  function load() {
    if (S.fb) return S.fb;
    S.fb = Promise.all([import(SDK + "/firebase-app.js"), import(SDK + "/firebase-auth.js"), import(SDK + "/firebase-firestore.js")]).then(function (m) {
      var app = m[0].initializeApp(CONFIG, "fund-live"), auth = m[1], fs = m[2];
      var a = auth.getAuth(app), db = fs.getFirestore(app);
      S.api = { auth: auth, a: a, fs: fs, db: db };
      auth.onAuthStateChanged(a, function (u) { S.user = u; if (u) listen(); else { S.convos = null; paint(); } });
      return S.api;
    }).catch(function (e) { S.err = "Couldn't load the business line (" + (e && e.message || e) + ")."; paint(); });
    return S.fb;
  }
  function listen() {
    var x = S.api, q = x.fs.query(x.fs.collection(x.db, "contacts"), x.fs.orderBy("lastActivityAt", "desc"), x.fs.limit(200));
    if (S.stop) S.stop();
    S.stop = x.fs.onSnapshot(q, function (snap) {
      S.err = ""; S.convos = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }); paint();
    }, function (e) {
      S.err = e.code === "permission-denied" ? "This Google account isn't on the business line's team list. Sign in with your own account (Sam, Jack or Emily)." : "Couldn't load messages: " + e.message;
      paint();
    });
  }
  function openThread(id) {
    if (S.stopActs) { S.stopActs(); S.stopActs = null; }
    S.open = S.open === id ? null : id; S.acts = [];
    if (S.open) {
      var x = S.api, q = x.fs.query(x.fs.collection(x.db, "contacts", id, "activity"), x.fs.orderBy("at", "desc"), x.fs.limit(80));
      S.stopActs = x.fs.onSnapshot(q, function (snap) { S.acts = snap.docs.map(function (d) { return d.data(); }).reverse(); paint(); }, function () {});
    }
    paint();
  }

  function threadHtml(c) {
    var kinds = { "text-in": "in", "text-out": "out", voicemail: "Voicemail", call: "Call", summary: "Message taken", "call-out": "Call" };
    var items = S.acts.filter(function (a) { return kinds[a.kind]; });
    var h = '<div class="pd-thread lm-thread">' + (items.length ? items.map(function (a) {
      var dir = kinds[a.kind], out = dir === "out" || a.kind === "call-out", sys = dir !== "in" && dir !== "out";
      var who = out ? String(a.sentBy || "").replace(/^auto:.*/, "Automatic reply").replace(/@.*/, "") : c.group && a.from ? (S.people[key10(a.from)] || {}).name || pretty(a.from) : nameOf(c).split(" ")[0];
      return '<div class="bub ' + (out ? "out" : "in") + (sys ? " sys" : "") + '">' + (sys ? "<b>" + dir + ":</b> " : "") + esc(a.text || a.transcript || (a.missed ? "Missed call" : "")) +
        '<span class="m">' + esc([who, when(a.at)].filter(Boolean).join(" · ")) + "</span></div>";
    }).join("") : '<p class="m">Loading…</p>') + "</div>";
    return h + '<p class="lm-acts"><a class="act primary" href="' + HUB + encodeURIComponent(c.id) + '" target="_blank" rel="noopener">Reply in the Braun hub</a>' +
      (!c.group && S.people[key10(c.phone)] ? ' <button type="button" class="act" data-person="' + esc(S.people[key10(c.phone)].key) + '">Their card</button>' : "") + "</p>";
  }

  function html() {
    var h = '<div class="th-head"><div><h2>Conversations</h2><p class="sub">Every text and call with tenants, applicants and contractors on (260) 254-8558, live from the business line. Joe\'s listing threads stay in the Braun hub.</p></div>';
    if (S.err) return h + "</div>" + '<p class="warnbox">' + esc(S.err) + "</p>" + (S.user ? "" : '<p><button type="button" class="act primary" data-lm-signin>Connect the business line</button></p>');
    if (S.user === undefined) return h + '</div><p class="m">Connecting…</p>';
    if (!S.user) return h + '</div><p class="m">One-time step: sign in with your Google account so this page can read the business line directly.</p><p><button type="button" class="act primary" data-lm-signin>Connect the business line</button></p>';
    if (!S.convos) return h + '</div><p class="m">Loading…</p>';
    var list = S.convos.filter(isFund);
    var waiting = list.filter(function (c) { return c.needsReply; });
    h += '<div class="seg" role="group" aria-label="Show"><button type="button" data-lm-filter="waiting" aria-pressed="' + (S.filter === "waiting") + '">Needs a reply ' + waiting.length + '</button><button type="button" data-lm-filter="all" aria-pressed="' + (S.filter === "all") + '">All ' + list.length + "</button></div></div>";
    var show = S.filter === "waiting" ? waiting : list;
    if (!show.length) return h + '<p class="empty">' + (S.filter === "waiting" ? "Nobody is waiting on an answer." : "No conversations yet.") + "</p>";
    return h + '<ul class="lm-list">' + show.map(function (c) {
      var open = S.open === c.id;
      return '<li class="lm-row' + (c.needsReply ? " new" : "") + (open ? " open" : "") + '"><button type="button" class="lm-head" data-lm-open="' + esc(c.id) + '" aria-expanded="' + open + '">' +
        '<span class="lm-who"><b>' + esc(nameOf(c)) + "</b>" + (c.needsReply ? ' <span class="pill mid">Needs a reply</span>' : "") + (c.urgent ? ' <span class="pill neg">Urgent</span>' : "") +
        '<span class="m">' + esc(subOf(c)) + "</span></span>" +
        '<span class="lm-prev">' + esc(c.lastPreview || "") + '</span><span class="lm-when">' + esc(when(c.lastActivityAt)) + "</span></button>" +
        (open ? threadHtml(c) : "") + "</li>";
    }).join("") + "</ul>";
  }
  // Rent rows ask for a tenant's last text with data-lm-last="phone10,phone10" (their 1:1 or a group they're in).
  function fillLast() {
    if (!S.convos) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-lm-last]"), function (el) {
      var keys = el.getAttribute("data-lm-last").split(",");
      var c = S.convos.filter(function (c) { return c.group ? (c.members || []).some(function (m) { return keys.indexOf(key10(m)) >= 0; }) : keys.indexOf(key10(c.phone)) >= 0; })[0];
      el.textContent = c && c.lastPreview ? "Last text " + when(c.lastActivityAt) + ": " + c.lastPreview : "";
    });
  }
  function paint() {
    fillLast();
    var box = document.getElementById("liveMsgs");
    if (!box) return;
    box.innerHTML = html();
    var t = box.querySelector(".lm-thread"); if (t) t.scrollTop = t.scrollHeight;
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-lm-signin],[data-lm-open],[data-lm-filter]");
    if (!t) return;
    if (t.hasAttribute("data-lm-signin")) {
      load().then(function (x) { if (!x) return; var p = new x.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
        return x.auth.signInWithPopup(x.a, p); }).catch(function (err) { S.err = "Sign-in didn't finish: " + (err && err.message || err); paint(); });
    } else if (t.hasAttribute("data-lm-open")) openThread(t.getAttribute("data-lm-open"));
    else { S.filter = t.getAttribute("data-lm-filter"); paint(); }
  });

  window.FundLive = {
    data: function (d) { S.d = d; index(d); load(); paint(); },
  };
})();
