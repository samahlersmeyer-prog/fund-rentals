/*
 * Joe's repairs page. New repairs wait for "I'll take it" or "Pass"; jobs he took get who's doing it, when and the cost.
 * Over his limit, a job is saved but waits for Sam or Jack's OK before it can be scheduled.
 */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  // A repair's visit is "2026-12-04T14:00" (it lands on the owners' Rentals calendar); older ones are free text.
  var isWhen = function (v) { return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v || "")); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var digits = function (p) { var x = String(p || "").replace(/\D/g, ""); if (x.length === 10) x = "1" + x; return x ? "+" + x : ""; };
  var money = function (n) { return "$" + Math.round(n).toLocaleString("en-US"); };
  var ago = function (day) {
    var d = day ? new Date(day.slice(0, 10) + "T12:00:00") : null, n = d ? Math.round((Date.now() - d) / 864e5) : 0;
    return n <= 0 ? "today" : n === 1 ? "yesterday" : n + " days ago";
  };
  var D = null;

  function tenantLinks(r) {
    return r.tenants.filter(function (t) { return t.phone; }).map(function (t) {
      var first = t.name.split(" ")[0], p = digits(t.phone);
      var body = encodeURIComponent("Hi " + first + ", this is " + D.me + " with The Fund about the repair at " + r.address + ". When's a good time to come by?");
      return '<a class="big plain" href="tel:' + esc(p) + '">Call ' + esc(first) + '</a><a class="big plain" href="sms:' + esc(p) + "&body=" + body + '">Text ' + esc(first) + "</a>";
    }).join("");
  }
  function head(r) {
    var urgent = /^URGENT/.test(r.text);
    return '<p class="addr">' + esc(r.address) + "</p>" +
      '<p class="m">' + (urgent ? '<span class="tag urgent">Urgent</span>' : "") + (r.trade ? '<span class="tag">' + esc(r.trade) + "</span>" : "") + "Came in " + ago(r.added) + "</p>" +
      '<p class="what">' + esc(r.text.replace(/^URGENT:\s*/, "")) + "</p>" +
      (r.details ? '<p class="m">' + esc(r.details) + "</p>" : "") +
      (r.tenants.length ? '<p class="m">Tenant: ' + esc(r.tenants.map(function (t) { return t.name; }).join(" & ")) + "</p>" : "");
  }

  function draw() {
    var asked = D.repairs.filter(function (r) { return r.helper === "Asked" && r.status !== "Done"; });
    var mine = D.repairs.filter(function (r) { return (r.helper === "Taking it" || r.helper === "Needs OK") && r.status !== "Done"; });
    var done = D.repairs.filter(function (r) { return r.status === "Done"; });
    var s = '<div class="wrap rp"><h1>Hi ' + esc(D.me) + "</h1>" +
      '<p class="m">' + (D.owner ? "You're signed in as an owner, seeing what " + esc(D.helper) + " sees." : "New repairs land here first. Take the ones you want; pass the rest and Sam and Jack will find someone.") + "</p>";

    s += "<h2>New, waiting on you (" + asked.length + ")</h2>";
    s += asked.length ? asked.map(function (r) {
      return '<div class="card job">' + head(r) + '<div class="row">' +
        '<button class="big go" data-take="' + r.row + '">I\'ll take it</button>' +
        '<button class="big no" data-pass="' + r.row + '">Pass</button></div></div>';
    }).join("") : '<p class="empty">Nothing new right now.</p>';

    s += "<h2>Your jobs (" + mine.length + ")</h2>";
    s += mine.length ? mine.map(function (r) {
      var over = r.helper === "Needs OK";
      return '<div class="card job">' + head(r) +
        (tenantLinks(r) ? '<div class="row">' + tenantLinks(r) + "</div>" : "") +
        '<form class="f" data-row="' + r.row + '">' +
        '<label>Who\'s doing it<input name="pro" maxlength="200" value="' + esc(r.pro) + '" placeholder="Me, or the plumber\'s name and number"></label>' +
        '<label>When' + (r.visit && !isWhen(r.visit) ? ' <span class="m">(was "' + esc(r.visit) + '")</span>' : "") +
          '<input name="visit" type="datetime-local" value="' + (isWhen(r.visit) ? esc(r.visit) : "") + '" data-old="' + esc(r.visit || "") + '"></label>' +
        '<label>Cost (parts and labor)<input name="cost" inputmode="decimal" value="' + (r.cost || "") + '" placeholder="$"></label>' +
        '<label>Status<select name="status">' + ["Open", "Scheduled", "Done"].map(function (st) { return "<option" + (st === r.status ? " selected" : "") + ">" + st + "</option>"; }).join("") + "</select></label>" +
        (over ? '<p class="warnbox">Over ' + money(D.limit) + ": saved, and Sam or Jack needs to OK it before it's scheduled.</p>" : '<p class="m">Up to ' + money(D.limit) + " you can go ahead. Over that, Sam or Jack OKs it first.</p>") +
        '<div class="row"><button class="big go" type="submit">Save</button><button class="big no" type="button" data-pass="' + r.row + '">Hand it back</button></div>' +
        "</form></div>";
    }).join("") : '<p class="empty">No jobs yet.</p>';

    if (done.length) s += '<details style="margin-top:24px"><summary class="linkbtn">Done in the last 30 days (' + done.length + ")</summary>" +
      done.map(function (r) { return '<div class="card job" style="margin-top:10px"><p class="addr">' + esc(r.address) + '</p><p class="m">' + esc(r.text) + (r.cost ? " · " + money(r.cost) : "") + "</p></div>"; }).join("") + "</details>";
    $("app").innerHTML = s + "</div>";
  }

  function load() {
    FundAPI.call("getRepairs").then(function (d) { D = d; draw(); }, function (e) {
      $("app").innerHTML = '<div class="wrap rp"><p class="warnbox">' + esc(e.message || e) + '</p><p><button class="big plain" onclick="location.reload()">Try again</button></p></div>';
    });
  }
  function act(btn, p) {
    btn.disabled = true;
    p.then(load, function (e) { window.alert(e.message || e); load(); });
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-take],[data-pass]");
    if (!t) return;
    var take = t.hasAttribute("data-take");
    if (!take && !window.confirm("Pass on this one? Sam and Jack will find someone else.")) return;
    act(t, FundAPI.call("repairHelper", [+t.getAttribute(take ? "data-take" : "data-pass"), take ? "take" : "pass"]));
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest && e.target.closest("form[data-row]");
    if (!f) return;
    e.preventDefault();
    var b = f.querySelector("button[type=submit]");
    act(b, FundAPI.call("updateRepair", [+f.getAttribute("data-row"), { pro: f.pro.value, visit: f.visit.value || f.visit.getAttribute("data-old"), cost: f.cost.value.replace(/[$,\s]/g, ""), status: f.status.value }]).then(function (r) {
      if (r && r.helper === "Needs OK") window.alert("Saved. It's over " + money(D.limit) + ", so Sam or Jack will OK it before it's scheduled.");
    }));
  });

  window.FundDash = { load: load };
})();

// iOS Safari only shows :active press states when the page listens for touches.
document.addEventListener("touchstart", function () {}, { passive: true });
