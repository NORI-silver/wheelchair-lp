/* トップの「条件を入れて修理業者をさがす」フォーム（#finder）。
   assets/finder.json（公開情報だけ）をブラウザで照合して、合う順に各社カードを出す。入力内容はどこにも送らない
   （GA には選んだ項目の種類だけを送る。名前・電話番号などは聞かない）。
   順番の決め方：対応地域（市区町村を名指し＞都道府県全域）、車いすの種類・修理内容・当日/土日対応を公式サイトに明記しているか、提携事業者。
   はっきり「対応しない」と書いてある業者は出さない。書いていないだけの項目は「要確認」として表示する。 */
(function () {
  var form = document.getElementById("finder");
  if (!form) return;
  var out = document.getElementById("finderResults");
  var pref = document.getElementById("fPref"), city = document.getElementById("fCity");
  var DATA = null, loading = null;

  function load() {
    if (DATA) return Promise.resolve(DATA);
    if (!loading) loading = fetch("/assets/finder.json?v=" + (form.dataset.v || "1")).then(function (r) { return r.json(); })
      .then(function (d) { DATA = d; return d; });
    return loading;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function val(name) { var x = form.querySelector('input[name="' + name + '"]:checked'); return x ? x.value : ""; }
  function vals(name) { return [].map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), function (x) { return x.value; }); }
  function setVal(name, v) { var x = form.querySelector('input[name="' + name + '"][value="' + v + '"]'); if (x) x.checked = true; }

  function fillCities(keep) {
    var p = DATA && DATA.prefs.filter(function (x) { return x.n === pref.value; })[0];
    city.innerHTML = '<option value="">市区町村（一覧にない・わからない）</option>';
    if (!p || !p.c.length) { city.hidden = true; return; }
    p.c.forEach(function (c) { var o = document.createElement("option"); o.value = o.textContent = c; city.appendChild(o); });
    city.hidden = false;
    if (keep) city.value = keep;
  }
  form.addEventListener("change", function (e) {
    var t = e.target; if (t.name !== "need" || !t.checked) return;
    form.querySelectorAll('input[name="need"]').forEach(function (x) {
      if (x !== t && (t.value === "check" || x.value === "check")) x.checked = false;
    });
  });
  pref.addEventListener("change", function () { load().then(function () { fillCities(); }); });

  var NEED = { puncture: ["puncture", "tire"], tire: ["tire", "puncture"], brake: ["brake"], caster: ["caster"],
    power: ["battery", "motor", "electrical"], seat: ["seat"] };
  var NEED_LABEL = { puncture: "パンク修理", tire: "タイヤ交換", brake: "ブレーキの修理", caster: "キャスター（前輪）の修理",
    power: "電動部分（バッテリー・モーター・配線）の修理", seat: "座面・背もたれの修理" };

  // 1社を条件と照らし合わせる。合わなければ null、合えば {score, ok:[合う点], ask:[確かめること]}
  function judge(x, q) {
    var ok = [], ask = [], score = 0, area = null;
    x.a.forEach(function (a) {
      if (a[0] !== q.pref) return;
      var hit = null;
      if (q.city && a[2].indexOf(q.city) >= 0) hit = { s: 30, t: q.city + "を対応地域に明記" };
      else if (a[1]) hit = { s: 22, t: q.pref + "全域が対応地域" };
      else if (!q.city && a[2].length) hit = { s: 10, t: q.pref + "の一部が対応地域", warn: "ご自宅の市区町村が対応地域に入るか" };
      else if (!a[2].length) hit = { s: 4, t: q.pref + "に拠点", warn: "ご自宅まで来てくれるか（対応地域）" };
      if (hit && (!area || hit.s > area.s)) area = hit;
    });
    if (!area) return null;
    score += area.s; ok.push(area.t); if (area.warn) ask.push(area.warn);

    var p = x.p, r = x.r, c = x.c;
    if (q.type === "electric" || q.type === "scooter") {
      var key = q.type === "electric" ? "electric_wheelchair" : "mobility_scooter";
      var name = q.type === "electric" ? "電動車いす" : "シニアカー";
      if (p[key] === "no") return null;
      if (p[key] === "yes") { score += 22; ok.push(name + "に対応"); }
      else if (q.type === "scooter" && p.electric_wheelchair === "yes") { score += 8; ok.push("電動車いすに対応"); ask.push("シニアカーも見てもらえるか"); }
      else { score -= 15; ask.push(name + "を見てもらえるか（公式サイトに記載なし）"); }
    } else if (q.type === "manual") {
      if (p.manual_wheelchair === "no") return null;
      if (p.manual_wheelchair === "yes") score += 6;
    }

    // 困っていること（複数選べる）：明記している数が多いほど上に
    var sel = q.needs.filter(function (k) { return NEED[k]; }), hit = [], miss = [], refuse = [];
    sel.forEach(function (k) {
      var lv = NEED[k].map(function (code) { return r[code]; });
      if (lv.indexOf("yes") >= 0) hit.push(k);
      else if (lv.every(function (v) { return v === "no"; })) refuse.push(k);
      else miss.push(k);
    });
    if (sel.length && refuse.length === sel.length) return null;
    score += hit.length * 22 - refuse.length * 30;
    var lab = function (k) { return NEED_LABEL[k]; };
    if (hit.length) ok.push(hit.map(lab).join("・") + "の記載あり" + (sel.length > 1 ? "（" + hit.length + "/" + sel.length + "）" : ""));
    if (miss.length) ask.push(miss.map(lab).join("・") + "ができるか（公式サイトに記載なし）");
    if (refuse.length) ask.push(refuse.map(lab).join("・") + "はしないと記載あり");

    if (q.when === "today") {
      if (c.same_day === "yes" || c.emergency === "yes") { score += 18; ok.push(c.same_day === "yes" ? "当日対応ありと記載" : "緊急対応ありと記載"); }
      else ask.push("今日来られるか");
    } else if (q.when === "weekend") {
      if (c.weekend === "yes") { score += 18; ok.push("土日も対応と記載"); }
      else if (c.weekend === "no") { score -= 40; ask.push("土日は休み・対応外と記載あり"); }
      else ask.push("土日に来られるか");
    } else if (q.when === "soon") {
      if (c.same_day === "yes" || c.emergency === "yes") { score += 6; ok.push("急ぎの対応ありと記載"); }
      ask.push("何日に来られるか");
    }
    if (c.individual === "yes") { score += 5; ok.push("個人宅OK"); }
    if (x.pt) score += 8;
    var fee = DATA.fees[x.s + "|" + q.pref + "|" + q.city];
    if (fee) ok.push(q.city + "への出張費 " + fee.replace(/<[^>]*>/g, ""));
    return { score: score, ok: ok, ask: ask, hits: hit.length };
  }

  function block(x, j, i) {
    var okl = j.ok.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
    var askl = j.ask.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
    return '<div class="f-hit"><div class="f-why"><span class="f-rank">' + (i + 1) + '</span>' +
      (okl ? '<ul class="f-ok" aria-label="合う点">' + okl + "</ul>" : "") +
      (askl ? '<ul class="f-ask" aria-label="電話で確かめること">' + askl + "</ul>" : "") + "</div>" + x.h + "</div>";
  }

  function render(q) {
    var main = [], maybe = [];
    DATA.providers.forEach(function (x) {
      var j = judge(x, q);
      if (j) (x.g === "main" && x.a.some(function (a) { return a[0] === q.pref && a[3]; }) ? main : maybe).push({ x: x, j: j });
    });
    // 全国の窓口（販売店・メーカー経由）は「要確認」の最後に
    DATA.providers.forEach(function (x) {
      if (x.a.some(function (a) { return a[0] === "全国"; }) && !maybe.some(function (m) { return m.x === x; }) && !main.some(function (m) { return m.x === x; }))
        maybe.push({ x: x, j: { score: -99, ok: ["全国の販売店・メーカー窓口から受付"], ask: ["ご自宅の地域に来てもらえるか"] } });
    });
    function by(a, b) { return b.j.score - a.j.score || b.x.pt - a.x.pt || (a.x.n < b.x.n ? -1 : 1); }
    main.sort(by); maybe.sort(by);
    var where = q.pref + (q.city ? q.city : "");
    var page = DATA.pages[q.pref];
    var h = '<h2 id="results">' + esc(where) + "で条件に合いそうな出張修理業者（" + main.length + "社）</h2>";
    if (main.length) {
      h += '<p class="f-sum">合う点が多い順に並べています。<strong>オレンジの項目</strong>は公式サイトでは分からなかったことなので、電話で確かめてください。</p>';
      h += main.map(function (m, i) { return block(m.x, m.j, i); }).join("");
    } else {
      h += '<div class="answer"><p><strong>この条件で、出張修理を確かめられた業者はまだ見つかっていません。</strong></p>' +
        '<p>下の「要確認」の業者に直接たずねるか、条件を「わからない」「急がない」に変えてもう一度さがしてください。' +
        '介護保険のレンタルや補装具の車いすなら、<a href="/guide/broken-wheelchair/">最初に連絡する先</a>が別にあります。</p></div>';
    }
    if (maybe.length) {
      h += '<details class="f-maybe"' + (main.length ? "" : " open") + "><summary>ほかに対応の可能性がある業者（要確認・" + maybe.length + "社）</summary>" +
        '<p class="f-sum">車いすの修理はしていますが、出張できるか・対応地域が公式サイトだけでは確かめきれなかった業者です。</p>' +
        maybe.map(function (m, i) { return block(m.x, m.j, i); }).join("") + "</details>";
    }
    h += '<div class="tell"><strong>電話・問い合わせで伝えること</strong><ul><li>車いすのメーカー・機種名（手動か電動か）</li>' +
      "<li>壊れている所と症状</li><li>お住まいの市区町村と、来てほしい日時</li></ul>確かめること：対応できるか、修理代と出張費を合わせた総額、来られる日時。</div>";
    h += '<p class="note">掲載情報は各社の公式サイトなどで確認した時点のもの（推定を含みます）です。対応できるか、料金、来られる日時は必ず事業者に直接ご確認ください。' +
      (page ? ' <a href="' + page + '">' + esc(q.pref) + "の業者一覧を見る</a>" : ' <a href="/repair/other-areas/">その他の地域の業者一覧</a>') + "</p>";
    out.innerHTML = h;
    out.querySelectorAll(".provider").forEach(function (el) { el.removeAttribute("id"); });
    return main.length;
  }

  function query() { return { pref: pref.value, city: city.hidden ? "" : city.value, type: val("type"), needs: vals("need"), when: val("when") }; }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var q = query();
    if (!q.pref) { pref.focus(); pref.reportValidity && pref.reportValidity(); return; }
    out.innerHTML = '<p class="f-sum">さがしています…</p>';
    load().then(function () {
      var n = render(q);
      var u = new URLSearchParams();
      ["pref", "city", "type", "when"].forEach(function (k) { if (q[k]) u.set(k, q[k]); });
      if (q.needs.length) u.set("need", q.needs.join(","));
      history.replaceState(null, "", "?" + u.toString() + "#results");
      if (window.gtag) gtag("event", "finder_search", { pref: q.pref, city: q.city || "", wc_type: q.type, need: q.needs.join(","), when: q.when, results: n });
      var t = document.getElementById("results"); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
    }).catch(function () {
      out.innerHTML = '<p class="note">読み込めませんでした。通信のよい所でもう一度お試しいただくか、<a href="/repair/">地域から探す</a>をご覧ください。</p>';
    });
  });

  // URL に条件があれば（共有・戻る）そのまま表示する
  var s = new URLSearchParams(location.search);
  if (s.get("pref")) {
    pref.value = s.get("pref");
    ["type", "when"].forEach(function (k) { if (s.get(k)) setVal(k, s.get(k)); });
    if (s.get("need")) {
      form.querySelectorAll('input[name="need"]').forEach(function (x) { x.checked = false; });
      s.get("need").split(",").forEach(function (v) { setVal("need", v); });
    }
    load().then(function () { fillCities(s.get("city") || ""); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit")); });
  }
})();
