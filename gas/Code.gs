/**
 * 車いす修理ナビ 修理の依頼の受付（Google Apps Script）
 * ペットのサイトの予約窓口（pet-lp の booking/Code.gs）と同じ考え方を、小さくしたものです。
 *
 * 流れ
 *   1. サイトの申し込みフォーム → doPost で「依頼」シートに1行足す。お客さまに「受け付けました」メール
 *   2. 条件に合う業者のうち、メールアドレスを公開している業者から、お客さまが選んだ業者（最大6社）に一斉にお知らせ
 *      お名前・電話・メール・番地は伏せる（市区町村・車いすの種類・症状・希望の日時だけ）
 *   3. 業者がメールのリンク（サイトの /go/ ページ）を開いて「受ける」を押す（先着1社）
 *      → 受けた業者にだけ、お客さまのお名前・連絡先・住所をメールで送る
 *      → お客さまに「○○が受けてくれました」メール。ほかの業者には「締め切りました」
 *   4. 決まらないとき：急ぎの度合いで決めた時間（営業時間だけ数える）がたったら、次の3社に送る
 *      （お客さまが「ほかの業者にも送ってよい」にチェックしたときだけ）
 *      → 送り先がなくなったら、お客さまに「見つかりませんでした」と電話での探し方を送って終了
 *   5. 「受ける」はシートの「記録」に残る。紹介の件数はここで数える（業者の自己申告に頼らない）
 *
 * 置き方（はじめの1回）は docs/request-setup.md。設定は下の CONFIG だけ触ればOKです。
 * このファイルはリポジトリ（公開）に置く控え。本番は Apps Script に貼ったもの。
 * メールアドレスなどの個人の情報はここに書かず、Apps Script の「スクリプト プロパティ」に入れる。
 */

var CONFIG = {
  SERVICE_NAME: '車いす修理ナビ',
  SENDER_NAME: '車いす修理ナビ 運営事務局',
  SITE_URL: 'https://wheelchair.shiokonbu.com/',
  // メールのリンクを開くページ（サイトの中。Google の注意書きを出さないため）
  GO_URL: 'https://wheelchair.shiokonbu.com/go/',
  // 業者の公開情報（メールアドレス・名前・地域）。サイトが使っているものと同じファイル
  DATA_URL: 'https://wheelchair.shiokonbu.com/assets/finder.json',

  // ★ 業者に本当に送るか。false のあいだは、業者あてのメールはすべて運営者に届く（業者には届かない）
  //   2026-12-23 Nori さん「業者に送ってOK」（試しの依頼 R261223-0001 で確認ずみ）→ true
  SEND_TO_PROVIDERS: true,

  BATCH: 3,       // 2回目から1回に声をかける業者の数（1回目はお客さまが選んだ業者。選ばれなかったときもこの数）
  MAX_PICK: 6,    // お客さまが1回目にまとめて相談できる業者の数の上限
  MAX_ROUNDS: 3,  // 何回まで次の業者に回すか（3社×3回＝最大9社）
  // 返事を待つ時間（分）。業者の営業時間（OPEN_HOURS）だけ数える。夜の依頼は朝から数え始める
  WAIT_MIN: { today: 60, soon: 120, weekend: 180, anytime: 240 },
  OPEN_HOURS: [9, 19],
  KEEP_PERSONAL_DAYS: 180, // この日数がたったら、お名前・連絡先・住所・詳しい内容を消す（件数の記録は残す）
  MAX_PER_DAY_SAME_CONTACT: 3, // 同じ電話・メールからの1日の依頼の上限（いたずら対策）
  MAIL_RESERVE: 15, // その日に送れるメールの残りがこれより少ないときは、運営者への通知を省く

  // 業者あてのメールに書く、費用についての一文（料金の形が決まったらここを直す）
  FEE_NOTE: 'このご紹介に費用はかかりません。受けるかどうかは自由にお決めください。'
};

var TZ = 'Asia/Tokyo';
var SHEET_REQ = '依頼';
var SHEET_LOG = '記録';
var SHEET_STOP = '配信停止';
var REQ_HEADERS = ['受付番号', '受付日時', '状態', '都道府県', '市区町村', '車いすの種類', '困っていること', '急ぎ', '希望の日時',
  'メーカー・機種', '症状のくわしい内容', 'お名前', '電話番号', 'メール', '住所', '候補', '送った業者', '回', '回の開始', '次へ回す時刻',
  '断った業者', '受けた業者', '受けた日時', '業者のひとこと', '検索の条件', '個人情報を消した日'];
var LOG_HEADERS = ['日時', '受付番号', 'できごと', '業者', 'メモ'];
var STATE = { OPEN: '業者をさがし中', TAKEN: '決定', NONE: '見つからず', CANCEL: '取り消し' };
var TYPE_TX = { manual: '手動の車いす', electric: '電動車いす', scooter: 'シニアカー（電動カート）', unknown: 'わからない' };
var NEED_TX = { puncture: 'パンク・空気が抜ける', tire: 'タイヤがすり減った・交換したい', brake: 'ブレーキが効かない',
  caster: '前輪（キャスター）がガタつく', power: '電動が動かない・バッテリー', seat: '座面・背もたれ', check: '点検・その他・わからない' };
var WHEN_TX = { today: '今日中に', soon: '2〜3日のうちに', weekend: '土日に来てほしい', anytime: '急がない' };

// ───────── はじめの1回：シート・時計の仕掛けを用意する（Apps Script の画面で setup を選んで ▶実行）
function setup() {
  var ss = ss_();
  [[SHEET_REQ, REQ_HEADERS], [SHEET_LOG, LOG_HEADERS], [SHEET_STOP, ['日時', 'メール', '業者']]].forEach(function (s) {
    var sh = ss.getSheetByName(s[0]) || ss.insertSheet(s[0]);
    sh.getRange(1, 1, 1, s[1].length).setValues([s[1]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  secret_();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(10).create();
  Logger.log('準備ができました。運営者のメール：' + adminEmail_());
}

// ───────── 入口
function doPost(e) {
  var p = {};
  try { p = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return json_({ ok: false, error: 'bad_request' }); }
  try {
    if (p.a === 'submit') return json_(submit_(p));
    if (p.a === 'accept' || p.a === 'decline' || p.a === 'stop' || p.a === 'cancel') return json_(answer_(p));
    return json_({ ok: false, error: 'bad_action' });
  } catch (err) {
    log_('', 'エラー', '', String(err && err.stack || err));
    return json_({ ok: false, error: 'server' });
  }
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.a === 'view') return json_(view_(p));
    return json_({ ok: true, service: CONFIG.SERVICE_NAME });
  } catch (err) {
    log_('', 'エラー', '', String(err && err.stack || err));
    return json_({ ok: false, error: 'server' });
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ───────── 1. 受付
function submit_(p) {
  if (p.website) return { ok: true, id: 'R0' }; // 見えない欄に入力がある＝機械の送信。何もしない
  var f = {
    pref: str_(p.pref, 10), city: str_(p.city, 30), type: TYPE_TX[p.type] ? p.type : 'unknown',
    needs: (Array.isArray(p.needs) ? p.needs : []).filter(function (k) { return NEED_TX[k]; }),
    when: WHEN_TX[p.when] ? p.when : 'soon', wish: str_(p.wish, 200), maker: str_(p.maker, 100),
    detail: str_(p.detail, 1000), name: str_(p.name, 60), phone: str_(p.phone, 20).replace(/[^\d+\-() ]/g, ''),
    email: str_(p.email, 120).toLowerCase(), address: str_(p.address, 200), query: str_(p.query, 300)
  };
  if (!f.pref || !f.name || !f.address) return { ok: false, error: 'missing' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return { ok: false, error: 'email' };
  if (f.phone.replace(/\D/g, '').length < 10) return { ok: false, error: 'phone' };
  if (p.agree !== true) return { ok: false, error: 'agree' };
  if (tooMany_(f)) return { ok: false, error: 'too_many' };

  // 候補：サイトが合う順に並べた業者のうち、公開のメールアドレスがあり、その都道府県に対応する業者だけ
  var dir = directory_(), stopped = stoppedSet_(), seen = {};
  var picked = Math.floor(Number(p.first)) || 0, first = 0;
  var cands = (Array.isArray(p.cands) ? p.cands : []).filter(function (s, i) {
    var d = dir[s];
    if (!d || seen[s] || stopped[d.e]) return false;
    seen[s] = 1;
    var ok = d.a.indexOf(f.pref) >= 0 || d.a.indexOf('全国') >= 0;
    if (ok && i < picked) first++;
    return ok;
  });
  // 1回目：お客さまが選んだ業者（候補の先頭 first 社）。選ぶ欄のない古いページから来たときは BATCH 社
  if (!picked) first = CONFIG.BATCH;
  if (!first) return { ok: false, error: 'no_candidates' };
  first = Math.max(1, Math.min(first, CONFIG.MAX_PICK));
  cands = cands.slice(0, first + CONFIG.BATCH * (CONFIG.MAX_ROUNDS - 1));
  if (!cands.length) return { ok: false, error: 'no_candidates' };

  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var id;
  try {
    var sh = sheet_(SHEET_REQ);
    id = 'R' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + ('000' + sh.getLastRow()).slice(-4);
    var row = {};
    row['受付番号'] = id; row['受付日時'] = new Date(); row['状態'] = STATE.OPEN;
    row['都道府県'] = f.pref; row['市区町村'] = f.city; row['車いすの種類'] = TYPE_TX[f.type];
    row['困っていること'] = f.needs.map(function (k) { return NEED_TX[k]; }).join('、') || '（選択なし）';
    row['急ぎ'] = WHEN_TX[f.when]; row['希望の日時'] = f.wish; row['メーカー・機種'] = f.maker; row['症状のくわしい内容'] = f.detail;
    row['お名前'] = f.name; row['電話番号'] = f.phone; row['メール'] = f.email; row['住所'] = f.address;
    row['候補'] = cands.join(','); row['送った業者'] = ''; row['回'] = 0; row['断った業者'] = ''; row['検索の条件'] = f.query;
    row['_when'] = f.when;
    appendRow_(sh, row);
  } finally { lock.releaseLock(); }

  log_(id, '受付', '', f.pref + f.city + ' / 候補' + cands.length + '社');
  mail_(f.email, '【' + CONFIG.SERVICE_NAME + '】修理のご依頼を受け付けました（' + id + '）', receiptText_(id, f));
  var r = findReq_(id);
  nextRound_(r, f.when, first);
  notifyAdmin_('新しい依頼 ' + id + '（' + f.pref + f.city + '）', adminText_(findReq_(id)));
  return { ok: true, id: id, sent: Math.min(cands.length, first) };
}

function tooMany_(f) {
  var c = CacheService.getScriptCache(), n = 0;
  [f.email, f.phone.replace(/\D/g, '')].forEach(function (k) {
    var key = 'n_' + Utilities.base64EncodeWebSafe(k).slice(0, 200), v = Number(c.get(key) || 0) + 1;
    c.put(key, String(v), 86400); if (v > n) n = v;
  });
  return n > CONFIG.MAX_PER_DAY_SAME_CONTACT;
}

// ───────── 2. 業者に声をかける（次の回）
function nextRound_(r, whenKey, size) {
  var cands = list_(r.v['候補']), sent = list_(r.v['送った業者']);
  var rest = cands.filter(function (s) { return sent.indexOf(s) < 0; });
  var round = Number(r.v['回'] || 0);
  if (!rest.length || round >= CONFIG.MAX_ROUNDS) return giveUp_(r);
  var batch = rest.slice(0, size || CONFIG.BATCH), dir = directory_();
  batch.forEach(function (s) {
    var d = dir[s]; if (!d) return;
    mail_(providerTo_(d), '【修理のご依頼】' + r.v['都道府県'] + r.v['市区町村'] + '・' + r.v['車いすの種類'] + '（' + r.v['受付番号'] + '）',
      offerText_(r, d, s), { test: !CONFIG.SEND_TO_PROVIDERS, realTo: d.e });
    log_(r.v['受付番号'], '業者に送信', s, (round + 1) + '回目' + (CONFIG.SEND_TO_PROVIDERS ? '' : '（テスト：運営者あて）'));
  });
  var now = new Date();
  set_(r, { '送った業者': sent.concat(batch).join(','), '回': round + 1, '回の開始': now,
    '次へ回す時刻': addOpenMinutes_(now, CONFIG.WAIT_MIN[whenKey || whenKey_(r)] || 120) });
}

function giveUp_(r) {
  set_(r, { '状態': STATE.NONE, '次へ回す時刻': '' });
  log_(r.v['受付番号'], '見つからず', '', '');
  mail_(r.v['メール'], '【' + CONFIG.SERVICE_NAME + '】受けられる業者が見つかりませんでした（' + r.v['受付番号'] + '）', noneText_(r));
  notifyAdmin_('見つからず ' + r.v['受付番号'], adminText_(r));
}

// 10分ごと：返事を待つ時間を過ぎた依頼を次の業者へ。古い依頼の個人情報を消す
function tick() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    var now = new Date();
    allReqs_().forEach(function (r) {
      if (r.v['状態'] === STATE.OPEN && r.v['次へ回す時刻'] && new Date(r.v['次へ回す時刻']) <= now) {
        var sent = list_(r.v['送った業者']), cands = list_(r.v['候補']);
        log_(r.v['受付番号'], '時間切れ', '', Number(r.v['回']) + '回目に返事なし');
        if (cands.some(function (s) { return sent.indexOf(s) < 0; }) && Number(r.v['回']) < CONFIG.MAX_ROUNDS) {
          nextRound_(r);
          mail_(r.v['メール'], '【' + CONFIG.SERVICE_NAME + '】ほかの業者にもお声がけしました（' + r.v['受付番号'] + '）', moreText_(r));
        } else giveUp_(r);
      }
      var t0 = new Date(r.v['受付日時']);
      if (!r.v['個人情報を消した日'] && r.v['状態'] !== STATE.OPEN && now - t0 > CONFIG.KEEP_PERSONAL_DAYS * 86400000) {
        set_(r, { 'お名前': '', '電話番号': '', 'メール': '', '住所': '', '症状のくわしい内容': '', '業者のひとこと': '', '個人情報を消した日': now });
      }
    });
  } finally { lock.releaseLock(); }
}

// ───────── 3. 業者のページ（/go/）
function view_(p) {
  var r = findReq_(p.id);
  if (!r || !okToken_(p.id, p.p, p.t)) return { ok: false, error: 'not_found' };
  if (p.p === '_c') return { ok: true, who: 'customer', state: r.v['状態'], id: r.v['受付番号'],
    taken: r.v['受けた業者'] ? (directory_()[r.v['受けた業者']] || {}).n || '' : '' };
  var d = directory_()[p.p] || { n: p.p };
  var mine = r.v['受けた業者'] === p.p, declined = list_(r.v['断った業者']).indexOf(p.p) >= 0;
  var state = mine ? 'mine' : r.v['状態'] === STATE.OPEN ? (declined ? 'declined' : 'open') : r.v['状態'] === STATE.CANCEL ? 'cancel' : 'closed';
  log_(r.v['受付番号'], '業者が開いた', p.p, '');
  return { ok: true, who: 'provider', state: state, provider: d.n, req: masked_(r),
    contact: mine ? { name: r.v['お名前'], phone: r.v['電話番号'], email: r.v['メール'], address: r.v['住所'] } : null };
}

function answer_(p) {
  if (!okToken_(p.id, p.p, p.t)) return { ok: false, error: 'not_found' };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var r = findReq_(p.id); if (!r) return { ok: false, error: 'not_found' };
    var id = r.v['受付番号'], dir = directory_();
    if (p.a === 'cancel') {
      if (p.p !== '_c') return { ok: false, error: 'not_found' };
      if (r.v['状態'] !== STATE.OPEN) return { ok: true, state: r.v['状態'] };
      set_(r, { '状態': STATE.CANCEL, '次へ回す時刻': '' });
      log_(id, 'お客さまが取り消し', '', '');
      list_(r.v['送った業者']).forEach(function (s) { if (dir[s] && list_(r.v['断った業者']).indexOf(s) < 0) mail_(providerTo_(dir[s]), '【締め切り】修理のご依頼（' + id + '）', closedText_(r, dir[s], 'お客さまが取り消されました。'), { test: !CONFIG.SEND_TO_PROVIDERS, realTo: dir[s].e }); });
      return { ok: true, state: STATE.CANCEL };
    }
    var d = dir[p.p]; if (!d || list_(r.v['送った業者']).indexOf(p.p) < 0) return { ok: false, error: 'not_found' };
    if (p.a === 'stop') {
      sheet_(SHEET_STOP).appendRow([new Date(), d.e, p.p]);
      log_(id, '配信停止', p.p, '');
      notifyAdmin_('配信停止 ' + d.n, d.n + '（' + p.p + '）から、今後の依頼メールを止めたいとの操作がありました。');
      if (r.v['状態'] === STATE.OPEN && r.v['受けた業者'] !== p.p) addDecline_(r, p.p, '配信停止');
      return { ok: true, state: 'stopped' };
    }
    if (p.a === 'decline') {
      if (r.v['状態'] !== STATE.OPEN) return { ok: true, state: r.v['受けた業者'] === p.p ? 'mine' : 'closed' };
      addDecline_(r, p.p, str_(p.note, 200));
      return { ok: true, state: 'declined' };
    }
    // 受ける（先着1社）
    if (r.v['受けた業者'] === p.p) return { ok: true, state: 'mine', contact: contact_(r) };
    if (r.v['状態'] !== STATE.OPEN) return { ok: true, state: r.v['状態'] === STATE.CANCEL ? 'cancel' : 'closed' };
    var note = str_(p.note, 300);
    set_(r, { '状態': STATE.TAKEN, '受けた業者': p.p, '受けた日時': new Date(), '業者のひとこと': note, '次へ回す時刻': '' });
    log_(id, '受ける', p.p, note); // ← 紹介の件数はこの行を数える
    mail_(providerTo_(d), '【お客さまの連絡先】修理のご依頼（' + id + '）', contactText_(r, d), { test: !CONFIG.SEND_TO_PROVIDERS, realTo: d.e });
    mail_(r.v['メール'], '【' + CONFIG.SERVICE_NAME + '】' + d.n + 'が受けてくれました（' + id + '）', takenText_(r, d, note));
    list_(r.v['送った業者']).forEach(function (s) {
      if (s !== p.p && dir[s] && list_(r.v['断った業者']).indexOf(s) < 0)
        mail_(providerTo_(dir[s]), '【締め切り】修理のご依頼（' + id + '）', closedText_(r, dir[s], 'ほかの業者さまに決まりました。'), { test: !CONFIG.SEND_TO_PROVIDERS, realTo: dir[s].e });
    });
    notifyAdmin_('決定 ' + id + ' → ' + d.n, adminText_(r));
    return { ok: true, state: 'mine', contact: contact_(r) };
  } finally { lock.releaseLock(); }
}

function addDecline_(r, slug, note) {
  var dec = list_(r.v['断った業者']); if (dec.indexOf(slug) < 0) dec.push(slug);
  set_(r, { '断った業者': dec.join(',') });
  log_(r.v['受付番号'], '断る', slug, note || '');
  // 今の回の全社が断ったら、待たずに次へ
  var sent = list_(r.v['送った業者']);
  if (sent.every(function (s) { return dec.indexOf(s) >= 0; })) {
    nextRound_(r);
    if (r.v['状態'] === STATE.OPEN) mail_(r.v['メール'], '【' + CONFIG.SERVICE_NAME + '】ほかの業者にもお声がけしました（' + r.v['受付番号'] + '）', moreText_(r));
  }
}

function contact_(r) { return { name: r.v['お名前'], phone: r.v['電話番号'], email: r.v['メール'], address: r.v['住所'] }; }
function masked_(r) {
  return { id: r.v['受付番号'], area: r.v['都道府県'] + r.v['市区町村'], type: r.v['車いすの種類'], needs: r.v['困っていること'],
    when: r.v['急ぎ'], wish: r.v['希望の日時'], maker: r.v['メーカー・機種'], detail: r.v['症状のくわしい内容'] };
}

// ───────── メールの文面
function sig_() { return '\n\n――\n' + CONFIG.SENDER_NAME + '\n' + CONFIG.SITE_URL + '\nこのメールは送信専用ではありません。ご返信いただくと運営事務局に届きます。'; }
function link_(id, slug) { return CONFIG.GO_URL + '?id=' + encodeURIComponent(id) + '&p=' + encodeURIComponent(slug) + '&t=' + token_(id, slug); }
function reqLines_(r) {
  var m = masked_(r), L = [
    '受付番号：' + m.id, '地域：' + m.area + '（番地はお引き受け後にお伝えします）', '車いすの種類：' + m.type,
    '困っていること：' + m.needs, '急ぎ：' + m.when];
  if (m.wish) L.push('希望の日時：' + m.wish);
  if (m.maker) L.push('メーカー・機種：' + m.maker);
  if (m.detail) L.push('くわしい内容：\n' + m.detail);
  return L.join('\n');
}
function offerText_(r, d, slug) {
  return d.n + ' ご担当者さま\n\n' +
    '車いすの修理を探しているサイト「' + CONFIG.SERVICE_NAME + '」から、出張修理のご相談です。\n' +
    '貴社の公式サイトに載っている対応地域・内容から、条件に合いそうな業者さまとしてお送りしています。\n\n' +
    reqLines_(r) + '\n\n' +
    '■ お受けいただける場合は、下のページで「受ける」を押してください。\n' + link_(r.v['受付番号'], slug) + '\n\n' +
    '・いちばん早く「受ける」を押した1社さまに、お客さまのお名前・電話番号・メール・住所をお送りします。\n' +
    '・ほかの業者さまにも同時にお送りしています。お客さまは急いでいるため、' + waitText_(r) + '返事がないときは、次の業者さまにお声がけします。\n' +
    '・料金・来られる日時は、お客さまと直接ご相談ください。\n' +
    '・' + CONFIG.FEE_NOTE + '\n' +
    '・お受けできないときは、同じページの「今回は受けない」を押していただけると助かります。\n' +
    '・今後このようなご相談が不要でしたら、同じページの「今後は送らない」を押してください。二度とお送りしません。' + sig_();
}
function contactText_(r, d) {
  return d.n + ' ご担当者さま\n\nお引き受けいただき、ありがとうございます。お客さまの連絡先です。\nお客さまには「' + d.n + 'から連絡があります」とお伝えしました。お早めにご連絡ください。\n\n' +
    'お名前：' + r.v['お名前'] + ' 様\n電話番号：' + r.v['電話番号'] + '\nメール：' + r.v['メール'] + '\n住所：' + r.v['住所'] + '\n\n' +
    reqLines_(r) + '\n\nこの連絡先は、このご依頼の対応のためだけにお使いください。' + sig_();
}
function closedText_(r, d, why) {
  return d.n + ' ご担当者さま\n\n先ほどお送りした修理のご相談（' + r.v['受付番号'] + '・' + r.v['都道府県'] + r.v['市区町村'] + '）は、' + why +
    '\nご確認いただき、ありがとうございました。ご対応は不要です。' + sig_();
}
function receiptText_(id, f) {
  return f.name + ' 様\n\n' + CONFIG.SERVICE_NAME + 'に修理のご依頼をいただき、ありがとうございます。受付番号は ' + id + ' です。\n\n' +
    '条件に合いそうな出張修理業者に、お名前・連絡先を伏せてご相談内容を送りました。\n' +
    '受けてくれる業者が決まったら、メールでお知らせします。お名前・連絡先は、その1社にだけ伝えます。\n' +
    '返事がない業者があれば、時間をおいて次の業者にもお声がけします。\n\n' +
    'お急ぎのときは、サイトの電話ボタンから直接お電話いただいてもかまいません。その場合や、もう直ったときは、下のページで取り消してください。\n' +
    link_(id, '_c') + '\n\n' +
    '※ 料金・来られる日時は、業者と直接ご確認ください。当サイトは修理を行わず、修理の契約はお客さまと業者の間で結ばれます。' + sig_();
}
function takenText_(r, d, note) {
  return r.v['お名前'] + ' 様\n\n' + d.n + 'が、ご依頼（' + r.v['受付番号'] + '）を受けてくれました。\n' +
    'お名前・連絡先を' + d.n + 'にだけお伝えしました。' + d.n + 'から、電話またはメールで連絡があります。\n' +
    (note ? '\n' + d.n + 'からのひとこと：\n' + note + '\n' : '') +
    (d.tel ? '\n先に話したいときは、こちらにお電話ください：' + d.tel + '\n' : '') +
    '\n修理代・出張費・来られる日時は、作業の前に' + d.n + 'に必ずご確認ください。' + sig_();
}
function moreText_(r) {
  return r.v['お名前'] + ' 様\n\nご依頼（' + r.v['受付番号'] + '）について、最初にお送りした業者からまだ返事がないため、ほかの業者にもお声がけしました。\n' +
    '決まりしだいメールでお知らせします。お急ぎのときは、サイトの電話ボタンから直接お電話いただくのもおすすめです。\n\n' +
    '取り消すとき：' + link_(r.v['受付番号'], '_c') + sig_();
}
function noneText_(r) {
  return r.v['お名前'] + ' 様\n\nご依頼（' + r.v['受付番号'] + '）について、申し訳ありません。今回は受けられる業者が見つかりませんでした。\n\n' +
    'メールでの受付をしていない業者も多いため、電話で直接たずねると見つかることがあります。\n' +
    CONFIG.SITE_URL + (r.v['検索の条件'] ? '?' + r.v['検索の条件'] + '#results' : '') + '\n' +
    'また、介護保険でレンタルしている車いすは、ケアマネジャーかレンタル会社に連絡すると、無料で直してもらえることが多いです。' + sig_();
}
function adminText_(r) {
  var dir = directory_(), nm = function (s) { return (dir[s] || {}).n || s; };
  return reqLines_(r) + '\n\n状態：' + r.v['状態'] + '\n候補：' + list_(r.v['候補']).map(nm).join('、') +
    '\n送った：' + list_(r.v['送った業者']).map(nm).join('、') + '\n断った：' + list_(r.v['断った業者']).map(nm).join('、') +
    '\n受けた：' + (r.v['受けた業者'] ? nm(r.v['受けた業者']) : '—') + '\n\nシート：' + ss_().getUrl();
}
function waitText_(r) {
  var m = CONFIG.WAIT_MIN[whenKey_(r)] || 120;
  return (m % 60 ? m + '分' : (m / 60) + '時間') + 'ほど（' + CONFIG.OPEN_HOURS[0] + '時〜' + CONFIG.OPEN_HOURS[1] + '時の間で数えます）';
}

// ───────── 送信
function mail_(to, subject, body, opt) {
  opt = opt || {};
  if (!to) return;
  var test = opt.test;
  if (test) { subject = '[テスト：本当は ' + (opt.realTo || '') + ' あて] ' + subject; to = adminEmail_(); }
  try { MailApp.sendEmail({ to: to, subject: subject, body: body, name: CONFIG.SENDER_NAME, replyTo: adminEmail_() }); }
  catch (e) { log_('', '送信できず', '', to + ' / ' + subject + ' / ' + e); }
}
function notifyAdmin_(subject, body) {
  try { if (MailApp.getRemainingDailyQuota() < CONFIG.MAIL_RESERVE) return; } catch (e) {}
  MailApp.sendEmail({ to: adminEmail_(), subject: '【依頼の受付】' + subject, body: body, name: CONFIG.SERVICE_NAME });
}
function providerTo_(d) { return d.e; }
function adminEmail_() {
  return PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL') || Session.getEffectiveUser().getEmail();
}

// ───────── 業者の公開情報（サイトの finder.json から、メールを公開している業者だけ）
function directory_() {
  if (directory_.c) return directory_.c;
  var cache = CacheService.getScriptCache(), hit = cache.get('dir');
  if (hit) return (directory_.c = JSON.parse(hit));
  var data = JSON.parse(UrlFetchApp.fetch(CONFIG.DATA_URL, { muteHttpExceptions: false }).getContentText());
  var out = {};
  data.providers.forEach(function (x) {
    if (!x.e) return;
    var tel = (/href="tel:([\d+]+)"/.exec(x.h || '') || [])[1] || '';
    out[x.s] = { n: x.n, e: String(x.e).toLowerCase(), a: x.a.map(function (a) { return a[0]; }), tel: tel };
  });
  cache.put('dir', JSON.stringify(out), 3600);
  return (directory_.c = out);
}
function stoppedSet_() {
  var o = {}, sh = sheet_(SHEET_STOP), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 2, n - 1, 1).getValues().forEach(function (v) { if (v[0]) o[String(v[0]).toLowerCase()] = 1; });
  return o;
}

// ───────── 合言葉（リンクの改ざん防止）
function secret_() {
  var pr = PropertiesService.getScriptProperties(), s = pr.getProperty('SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); pr.setProperty('SECRET', s); }
  return s;
}
function token_(id, slug) {
  var b = Utilities.computeHmacSha256Signature(id + '|' + slug, secret_());
  return Utilities.base64EncodeWebSafe(b).replace(/=+$/, '').slice(0, 22);
}
function okToken_(id, slug, t) { return !!id && !!slug && !!t && token_(String(id), String(slug)) === String(t); }

// ───────── 営業時間だけ数える
function addOpenMinutes_(start, min) {
  var t = new Date(start.getTime()), left = min, h0 = CONFIG.OPEN_HOURS[0], h1 = CONFIG.OPEN_HOURS[1];
  for (var guard = 0; guard < 30 && left > 0; guard++) {
    var parts = Utilities.formatDate(t, TZ, 'yyyy-MM-dd HH mm').split(' ');
    var h = Number(parts[1]) + Number(parts[2]) / 60;
    var dayStart = jst_(parts[0], h0), dayEnd = jst_(parts[0], h1);
    if (h < h0) { t = dayStart; continue; }
    if (h >= h1) { t = new Date(jst_(parts[0], h0).getTime() + 86400000); continue; }
    var can = (dayEnd - t) / 60000;
    if (left <= can) return new Date(t.getTime() + left * 60000);
    left -= can; t = new Date(dayStart.getTime() + 86400000);
  }
  return t;
}
function jst_(ymd, hour) { return new Date(ymd + 'T' + ('0' + hour).slice(-2) + ':00:00+09:00'); }

// ───────── シートの読み書き
// スプレッドシートから開いた Apps Script ならそのシート。単独の Apps Script なら、
// はじめの setup で「車いす修理の依頼」を作り、その ID をスクリプト プロパティ SHEET_ID に入れて使う
function ss_() {
  var pr = PropertiesService.getScriptProperties(), id = pr.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.getActive();
  if (!ss) { ss = SpreadsheetApp.create(CONFIG.SERVICE_NAME + ' 修理の依頼'); pr.setProperty('SHEET_ID', ss.getId()); }
  return ss;
}
function sheet_(name) {
  var ss = ss_(), sh = ss.getSheetByName(name);
  if (!sh) { setup(); sh = ss.getSheetByName(name); }
  return sh;
}
function header_(sh) { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]; }
function appendRow_(sh, obj) {
  var h = header_(sh);
  sh.appendRow(h.map(function (k) { return obj[k] === undefined ? '' : obj[k]; }));
}
function allReqs_() {
  var sh = sheet_(SHEET_REQ), n = sh.getLastRow(); if (n < 2) return [];
  var h = header_(sh), vals = sh.getRange(2, 1, n - 1, h.length).getValues();
  return vals.map(function (row, i) { var v = {}; h.forEach(function (k, j) { v[k] = row[j]; }); return { sh: sh, h: h, row: i + 2, v: v }; });
}
function findReq_(id) {
  if (!id) return null;
  var sh = sheet_(SHEET_REQ), f = sh.getRange('A:A').createTextFinder(String(id)).matchEntireCell(true).findNext();
  if (!f || f.getRow() < 2) return null;
  var h = header_(sh), row = sh.getRange(f.getRow(), 1, 1, h.length).getValues()[0], v = {};
  h.forEach(function (k, j) { v[k] = row[j]; });
  return { sh: sh, h: h, row: f.getRow(), v: v };
}
function set_(r, obj) {
  Object.keys(obj).forEach(function (k) {
    var j = r.h.indexOf(k); if (j < 0) return;
    r.sh.getRange(r.row, j + 1).setValue(obj[k]); r.v[k] = obj[k];
  });
}
function whenKey_(r) { for (var k in WHEN_TX) if (WHEN_TX[k] === r.v['急ぎ']) return k; return 'soon'; }
function list_(s) { return String(s || '').split(',').filter(String); }
function str_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n); }
function log_(id, ev, slug, memo) { try { sheet_(SHEET_LOG).appendRow([new Date(), id, ev, slug, memo]); } catch (e) {} }

// ───────── 紹介の件数（Apps Script の画面で ▶実行 → 実行ログに出る）
function countReferrals() {
  var sh = sheet_(SHEET_LOG), n = sh.getLastRow(), out = {};
  if (n < 2) return out;
  sh.getRange(2, 1, n - 1, 5).getValues().forEach(function (v) {
    if (v[2] !== '受ける') return;
    var k = Utilities.formatDate(new Date(v[0]), TZ, 'yyyy-MM') + ' ' + v[3];
    out[k] = (out[k] || 0) + 1;
  });
  Logger.log(JSON.stringify(out, null, 1));
  return out;
}
