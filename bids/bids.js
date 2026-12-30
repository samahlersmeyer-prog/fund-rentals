/* The contractor's list: every house sent to him, the ones that need his numbers first. Each opens its bid page. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var money = function (n) { return "$" + Math.round(n).toLocaleString("en-US"); };

  function draw(D) {
    var card = function (b) {
      var todo = b.status === "Sent to GC";
      var about = [b.bedsBaths ? b.bedsBaths.replace("/", " bed / ") + " bath" : "", b.sqft ? Number(b.sqft).toLocaleString("en-US") + " sq ft" : "", b.asking ? "asking " + money(b.asking) : ""].filter(Boolean).join(" · ");
      return '<a class="card bid" href="../bid/?bid=' + encodeURIComponent(b.id) + "&k=" + encodeURIComponent(b.k) + (b.desk ? "&desk=1" : "") + (D.owner ? "&preview=1" : "") + '">' +
        '<span><p class="addr">' + esc(b.address) + '</p><p class="m">' + esc(about) + "</p>" +
        (todo ? "" : '<p class="m">' + (b.status === "Bid in" ? "" : esc(b.status) + " · ") + (b.bidUpdated ? "you sent this " + esc(b.bidUpdated.slice(0, 10)) : "") + "</p>") + "</span>" +
        (todo ? '<b class="todo">' + (b.desk ? "Quick look" : "Bid") + "</b>" : "<b>" + money(b.total) + "</b>") + "</a>";
    };
    var part = function (title, list, none) { return "<h2>" + title + " (" + list.length + ")</h2>" + (list.map(card).join("") || '<p class="empty">' + none + "</p>"); };
    $("app").innerHTML = '<div class="wrap rp"><h1>Hi ' + esc(D.me) + '</h1><p class="m">' + (D.owner ? "This is what " + esc(D.gc) + " sees. Bids open as a preview." : "Tap a house to put in your numbers. Your price list is already in there.") + "</p>" +
      part("Needs your numbers", D.bids.filter(function (b) { return b.status === "Sent to GC"; }), "Nothing waiting on you.") +
      part("Sent", D.bids.filter(function (b) { return b.status !== "Sent to GC"; }), "No bids sent yet.") + "</div>";
  }
  function load() {
    FundAPI.call("getGcBids").then(draw, function (e) {
      $("app").innerHTML = '<div class="wrap rp"><p class="warnbox">' + esc(e.message || e) + '</p><p><button class="big plain" onclick="location.reload()">Try again</button></p></div>';
    });
  }
  // Coming back from a bid with the Back button: get the list again, so a bid he sent moves to Sent.
  window.addEventListener("pageshow", function (e) { if (e.persisted) load(); });
  window.FundDash = { load: load };
})();
document.addEventListener("touchstart", function () {}, { passive: true }); // iPhone Safari only shows :active when the page listens for touches
