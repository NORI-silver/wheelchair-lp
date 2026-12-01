/* 上で選んでさがす箱（#wSearch）と、地域ページの各社カードの絞り込み（.w-filter） */
(function () {
  var SYMPTOM = { all: "/repair/#areas", tire: "/repair/tire/", puncture: "/repair/puncture/", brake: "/repair/brake/",
    caster: "/repair/caster/", electric: "/repair/electric/" };
  var go = document.getElementById("wGo");
  if (go) go.addEventListener("click", function () {
    var need = document.getElementById("wNeed").value, pref = document.getElementById("wPref").value, url;
    if (need === "rental") url = "/guide/rental/";
    else if (need === "cost") url = "/guide/repair-cost/";
    else if (!pref) url = SYMPTOM[need] || "/repair/";
    else if (pref === "other-areas") url = "/repair/other-areas/";
    else url = "/repair/" + pref + "/" + (need === "all" ? "" : "?need=" + need) + "#list";
    if (window.gtag) gtag("event", "search_box", { need: need, pref: pref || "all" });
    location.href = url;
  });

  var bar = document.querySelector(".w-filter");
  if (!bar) return;
  var cards = document.querySelectorAll(".provider[data-tags]"), empty = document.querySelector(".w-empty");
  function apply(f) {
    var shown = 0;
    bar.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.f === f ? "true" : "false"); });
    cards.forEach(function (c) {
      var t = " " + c.dataset.tags + " ";
      var ok = f === "all" || t.indexOf(" " + f + " ") >= 0 || (f === "tire" && t.indexOf(" puncture ") >= 0);
      c.hidden = !ok; if (ok) shown++;
    });
    if (empty) empty.hidden = shown > 0;
  }
  bar.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-f]"); if (b) apply(b.dataset.f);
  });
  var need = new URLSearchParams(location.search).get("need");
  if (need === "puncture") need = "tire";
  if (need && bar.querySelector('[data-f="' + need + '"]')) apply(need);
})();
