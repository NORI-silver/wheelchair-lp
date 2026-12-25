/* トップの「条件を入れて修理業者をさがす」フォーム（#finder）。
   assets/finder.json（公開情報だけ）をブラウザで照合して、合う順に各社カードを出す。入力内容はどこにも送らない
   （GA には選んだ項目の種類だけを送る。名前・電話番号などは聞かない）。
   順番の決め方：対応地域（市区町村を名指し＞都道府県全域）、車いすの種類・修理内容・当日/土日対応を公式サイトに明記しているか、提携事業者。
   はっきり「対応しない」と書いてある業者は出さない。書いていないだけの項目は「電話で確かめること」に入れる。 */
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
      else { score -= 15; ask.push(name + "を見てもらえるか"); }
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
    if (miss.length) ask.push(miss.map(lab).join("・") + "ができるか");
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
    // 全国の窓口（販売店・メーカー経由）は「公開していない業者」の最後に
    DATA.providers.forEach(function (x) {
      if (x.a.some(function (a) { return a[0] === "全国"; }) && !maybe.some(function (m) { return m.x === x; }) && !main.some(function (m) { return m.x === x; }))
        maybe.push({ x: x, j: { score: -99, ok: ["全国の販売店・メーカー窓口から受付"], ask: ["ご自宅の地域に来てもらえるか"] } });
    });
    function by(a, b) { return b.j.score - a.j.score || b.x.pt - a.x.pt || (a.x.n < b.x.n ? -1 : 1); }
    main.sort(by); maybe.sort(by);
    var where = q.pref + (q.city ? q.city : "");
    var page = DATA.pages[q.pref];
    var h = '<h2 id="results">' + esc(where) + "で条件に合いそうな出張修理業者（" + main.length + "社）</h2>";
    h += reqBox(q, main.concat(maybe));
    if (main.length) {
      h += '<p class="f-sum">合う点が多い順に並べています。<strong>オレンジの項目</strong>は公式サイトでは分からなかったことなので、電話で確かめてください。</p>';
      h += main.map(function (m, i) { return block(m.x, m.j, i); }).join("");
    } else {
      h += '<div class="answer"><p><strong>この条件で、出張修理を確かめられた業者はまだ見つかっていません。</strong></p>' +
        '<p>下の「出張の有無を公開していない業者」に直接たずねるか、条件を「わからない」「急がない」に変えてもう一度さがしてください。' +
        '介護保険のレンタルや補装具の車いすなら、<a href="/guide/broken-wheelchair/">最初に連絡する先</a>が別にあります。</p></div>';
    }
    if (maybe.length) {
      h += '<details class="f-maybe"' + (main.length ? "" : " open") + "><summary>出張の有無・対応地域を公開していない業者（" + maybe.length + "社）</summary>" +
        '<p class="f-sum">車いすの修理はしていますが、出張できるか・対応地域を公式サイトなどで公開していない業者です。電話で聞いてみてください。</p>' +
        maybe.map(function (m, i) { return block(m.x, m.j, i); }).join("") + "</details>";
    }
    h += '<div class="tell"><strong>電話・問い合わせで伝えること</strong><ul><li>車いすのメーカー・機種名（手動か電動か）</li>' +
      "<li>壊れている所と症状</li><li>お住まいの市区町村と、来てほしい日時</li></ul>確かめること：対応できるか、修理代と出張費を合わせた総額、来られる日時。</div>";
    h += '<p class="note">掲載情報は各社の公式サイトなどで確認した時点のもの（推定を含みます）です。対応できるか、料金、来られる日時は必ず事業者に直接ご確認ください。' +
      (page ? ' <a href="' + page + '">' + esc(q.pref) + "の業者一覧を見る</a>" : ' <a href="/repair/other-areas/">その他の地域の業者一覧</a>') + "</p>";
    out.innerHTML = h;
    out.querySelectorAll(".provider").forEach(function (el) { el.removeAttribute("id"); });
    bindReq(q);
    return main.length;
  }

  // ── メールでまとめて相談する（gas/Code.gs が受け付ける）。連絡先は、受けてくれた1社にだけ伝わる
  // 送る前に、合う業者をカードで見せて選んでもらう（はじめは全部にチェック。最大 PICK 社）
  var API = form.dataset.api || "", CANDS = [], PICK = 6;
  function pickCard(m) {
    var tags = m.j.ok.slice(0, 3).map(function (t) { return "<i>" + esc(t) + "</i>"; }).join("");
    return '<label class="rq-card"><input type="checkbox" name="pick" value="' + esc(m.x.s) + '" checked>' +
      '<span class="rq-card-b"><b>' + esc(m.x.n) + "</b>" + (tags ? '<span class="rq-tags">' + tags + "</span>" : "") + "</span></label>";
  }
  function reqBox(q, list) {
    if (!API) return "";
    var withMail = list.filter(function (m) { return m.x.e; }).slice(0, 9);
    CANDS = withMail.map(function (m) { return m.x.s; });
    if (!CANDS.length) return '<p class="f-sum rq-none">この条件では、メールで相談を受け付けられる業者がまだありません。下の業者に電話で直接お問い合わせください。</p>';
    var shown = withMail.slice(0, PICK), n = shown.length;
    return '<details class="rq" id="rq"><summary><b>電話が苦手なら：まとめてメールで相談する（無料）</b>' +
      '<span>合う業者を選んで、お名前と連絡先を伏せて一度に相談できます。受けてくれた1社だけから連絡が来ます。</span></summary>' +
      '<form class="rq-form" novalidate>' +
      '<label>お名前<input name="name" autocomplete="name" required maxlength="60"></label>' +
      '<label>電話番号<input name="phone" type="tel" autocomplete="tel" inputmode="tel" required maxlength="20" placeholder="例：090-1234-5678"></label>' +
      '<label>メールアドレス<small>（結果をお知らせします）</small><input name="email" type="email" autocomplete="email" required maxlength="120"></label>' +
      '<label>来てほしい住所<small>（番地まで）</small><input name="address" autocomplete="street-address" required maxlength="200" value="' + esc(q.pref + (q.city || "")) + '"></label>' +
      '<label>来てほしい日時<small>（任意）</small><input name="wish" maxlength="200" placeholder="例：12月3日の午前、平日の夕方ならいつでも"></label>' +
      '<label>車いすのメーカー・機種<small>（任意・わかれば）</small><input name="maker" maxlength="100" placeholder="例：カワムラサイクル KA822"></label>' +
      '<label>症状のくわしい内容<small>（任意）</small><textarea name="detail" rows="3" maxlength="1000" placeholder="例：右の後ろのタイヤが、空気を入れても1日でぺたんこになる"></textarea></label>' +
      '<div class="rq-pick" role="group" aria-label="相談する業者"><p class="rq-pick-h"><b>この業者にまとめて相談しませんか？</b>' +
      '<small>チェックした業者に同時に送ります。はずしたい業者はチェックをはずしてください。</small></p>' +
      shown.map(pickCard).join("") +
      (CANDS.length > 1 ? '<label class="rq-agree rq-more"><input type="checkbox" name="more" checked> 返事がない・断られたときは、ほかの合う業者にも送ってよい</label>' : "") +
      "</div>" +
      '<label class="rq-hp" aria-hidden="true">website<input name="website" tabindex="-1" autocomplete="off"></label>' +
      '<label class="rq-agree"><input type="checkbox" name="agree" required> お名前・電話番号・メール・住所は、<b>受けてくれた1社にだけ</b>伝えることに同意します（<a href="/privacy/" target="_blank">個人情報の取り扱い</a>）</label>' +
      '<button type="submit" class="btn btn-go rq-go">チェックした' + n + '社にまとめて相談する</button>' +
      '<p class="f-note">業者に送るのは、地域（市区町村まで）・車いすの種類・困っていること・日時・症状だけです。' +
      '料金・来られる日時は業者と直接ご確認ください。</p>' +
      '<p class="rq-msg" role="status"></p></form></details>';
  }
  function bindReq(q) {
    var box = out.querySelector("#rq"); if (!box) return;
    var f = box.querySelector("form"), msg = box.querySelector(".rq-msg"), b = f.querySelector("button");
    box.addEventListener("toggle", function () { if (box.open && window.gtag) gtag("event", "request_open", { pref: q.pref }); });
    var picks = function () { return [].map.call(f.querySelectorAll('input[name="pick"]:checked'), function (x) { return x.value; }); };
    f.addEventListener("change", function (e) {
      if (e.target.name !== "pick") return;
      var k = picks().length;
      b.textContent = k ? "チェックした" + k + "社にまとめて相談する" : "相談する業者を1社以上選んでください";
      b.disabled = !k;
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var g = function (k) { return (f.elements[k].value || "").trim(); };
      var bad = ["name", "phone", "email", "address"].filter(function (k) { return !f.elements[k].checkValidity() || !g(k); })[0];
      if (bad) { f.elements[bad].focus(); msg.textContent = "入力していない項目があります。"; return; }
      if (g("phone").replace(/\D/g, "").length < 10) { f.elements.phone.focus(); msg.textContent = "電話番号を市外局番から入れてください。"; return; }
      if (!f.elements.agree.checked) { f.elements.agree.focus(); msg.textContent = "同意のチェックを入れてください。"; return; }
      var pk = picks();
      if (!pk.length) { msg.textContent = "相談する業者を1社以上選んでください。"; return; }
      var more = f.elements.more && f.elements.more.checked;
      // チェックをはずした業者には送らない。「ほかにも」は、カードに出していない業者だけ
      var shownS = [].map.call(f.querySelectorAll('input[name="pick"]'), function (x) { return x.value; });
      var cands = pk.concat(more ? CANDS.filter(function (s) { return shownS.indexOf(s) < 0; }) : []);
      var u = new URLSearchParams();
      ["pref", "city", "type", "when"].forEach(function (k) { if (q[k]) u.set(k, q[k]); });
      if (q.needs.length) u.set("need", q.needs.join(","));
      var body = { a: "submit", pref: q.pref, city: q.city, type: q.type, needs: q.needs, when: q.when, cands: cands, first: pk.length,
        name: g("name"), phone: g("phone"), email: g("email"), address: g("address"), wish: g("wish"), maker: g("maker"),
        detail: g("detail"), website: g("website"), agree: true, query: u.toString() };
      b.disabled = true; msg.textContent = "送っています…";
      fetch(API, { method: "POST", body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (r) {
        if (!r.ok) throw r;
        if (window.gtag) gtag("event", "request_submit", { pref: q.pref, wc_type: q.type, when: q.when, sent: r.sent, picked: pk.length, more: more ? 1 : 0 });
        box.innerHTML = '<div class="answer rq-done"><p><strong>受け付けました（受付番号 ' + esc(r.id) + '）</strong></p>' +
          "<p>" + r.sent + "社に、お名前と連絡先を伏せて相談を送りました。受けてくれる業者が決まったら、メールでお知らせします（迷惑メールのフォルダもご確認ください）。</p>" +
          "<p>お急ぎのときは、下の業者に電話で直接たずねてもかまいません。</p></div>";
        box.open = true;
      }).catch(function (r) {
        b.disabled = false;
        var why = { email: "メールアドレスをご確認ください。", phone: "電話番号をご確認ください。", too_many: "今日はこれ以上送れません。下の電話ボタンからお問い合わせください。",
          no_candidates: "メールで受け付けられる業者が見つかりませんでした。下の電話ボタンからお問い合わせください。" }[r && r.error];
        msg.textContent = why || "送れませんでした。時間をおいてもう一度お試しいただくか、下の電話ボタンからお問い合わせください。";
      });
    });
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
