// gas/Code.gs を Google のサービスのまねで動かして、依頼の流れを最後まで確かめる（何も送らない）
// 使い方: node tests/request_gas.test.cjs
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const finder = JSON.parse(fs.readFileSync(path.join(root, 'assets/finder.json'), 'utf8'));

function makeEnv(standalone, live) {
  const sheets = {}, mails = [], props = {}, cache = {};
  function Sheet(name) { this.name = name; this.rows = []; }
  Sheet.prototype = {
    getLastRow() { return this.rows.length; }, getLastColumn() { return Math.max(1, ...this.rows.map(r => r.length)); },
    appendRow(r) { this.rows.push(r.slice()); },
    setFrozenRows() {},
    getRange(a, b, c, d) {
      const sh = this;
      if (typeof a === 'string') return { createTextFinder: (v) => ({ matchEntireCell: () => ({ findNext: () => { const i = sh.rows.findIndex(r => String(r[0]) === v); return i < 0 ? null : { getRow: () => i + 1 }; } }) }) };
      const r0 = a, c0 = b, nr = c || 1, nc = d || 1;
      return {
        setValues(v) { v.forEach((row, i) => { sh.rows[r0 - 1 + i] = sh.rows[r0 - 1 + i] || []; row.forEach((x, j) => sh.rows[r0 - 1 + i][c0 - 1 + j] = x); }); return this; },
        setFontWeight() { return this; },
        setValue(x) { sh.rows[r0 - 1][c0 - 1] = x; },
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push((sh.rows[r0 - 1 + i] || [])[c0 - 1 + j] ?? ''); out.push(row); } return out; }
      };
    }
  };
  const ss = { getId: () => 'sheet-1', getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet(n)), getUrl: () => 'https://docs.google.com/x' };
  const ctx = {
    SpreadsheetApp: standalone
      ? { getActive: () => null, create: () => (ss.created = (ss.created || 0) + 1, ss), openById: id => (assert.equal(id, 'sheet-1'), ss) }
      : { getActive: () => ss },
    MailApp: { sendEmail: m => mails.push(m), getRemainingDailyQuota: () => 100 },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => props[k] = v }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@example.com' }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => cache[k] = v }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    UrlFetchApp: { fetch: () => ({ getContentText: () => JSON.stringify(finder) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => ({ body: JSON.parse(s) }) }) },
    Utilities: {
      formatDate: (d, tz, f) => { const j = new Date(d.getTime() + 9 * 3600e3), p = n => String(n).padStart(2, '0');
        return f.replace('yyyy', j.getUTCFullYear()).replace('yy', String(j.getUTCFullYear()).slice(2)).replace('MM', p(j.getUTCMonth() + 1)).replace('dd', p(j.getUTCDate())).replace('HH', p(j.getUTCHours())).replace('mm', p(j.getUTCMinutes())); },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (v, k) => [...crypto.createHmac('sha256', k).update(v).digest()],
      base64EncodeWebSafe: b => Buffer.from(typeof b === 'string' ? b : Buffer.from(b)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
    },
    Logger: { log() {} }, console
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'gas/Code.gs'), 'utf8'), ctx);
  ctx.CONFIG.SEND_TO_PROVIDERS = !!live; // ふだんのテストは「業者に送らない」設定で確かめる
  ctx.setup();
  const post = b => ctx.doPost({ postData: { contents: JSON.stringify(b) } }).body;
  const get = q => ctx.doGet({ parameter: q }).body;
  return { ctx, sheets, mails, post, get, props, ss };
}
function linkParams(body) { const m = /\/go\/\?id=([^&]+)&p=([^&]+)&t=([\w-]+)/.exec(body); return { id: decodeURIComponent(m[1]), p: decodeURIComponent(m[2]), t: m[3] }; }

const tokyo = finder.providers.filter(x => x.e && x.a.some(a => a[0] === '東京都')).map(x => x.s);
assert(tokyo.length >= 4, '東京都でメールのある業者が4社以上');
const base = { a: 'submit', pref: '東京都', city: '中野区', type: 'manual', needs: ['puncture'], when: 'today', cands: ['nope'].concat(tokyo),
  name: 'テスト太郎', phone: '090-1234-5678', email: 'user@example.com', address: '東京都中野区1-2-3', detail: '右のタイヤがすぐぺたんこ', agree: true, query: 'pref=東京都' };

// 1. 受付 → お客さまに受付メール、最初の3社（テスト中は運営者あて）、運営者に通知
let E = makeEnv();
assert.equal(E.post(Object.assign({}, base, { agree: false })).error, 'agree');
assert.equal(E.post(Object.assign({}, base, { email: 'x' })).error, 'email');
let r = E.post(base);
assert(r.ok && r.sent === 3, JSON.stringify(r));
const offers = E.mails.filter(m => m.subject.includes('【修理のご依頼】'));
assert.equal(offers.length, 3);
offers.forEach(m => { assert.equal(m.to, 'admin@example.com'); assert(m.subject.startsWith('[テスト')); assert(!m.body.includes('テスト太郎') && !m.body.includes('090-1234') && !m.body.includes('user@example.com') && !m.body.includes('1-2-3'), '業者あてに個人情報を出さない'); });
assert(E.mails.some(m => m.to === 'user@example.com' && m.subject.includes('受け付けました')));
assert(E.mails.some(m => m.subject.includes('【依頼の受付】新しい依頼')));

// 2. 業者のページ：見る → 連絡先は出ない。改ざんした合言葉は弾く
const L = linkParams(offers[0].body), L2 = linkParams(offers[1].body);
let v = E.get(Object.assign({ a: 'view' }, L));
assert(v.ok && v.state === 'open' && v.contact === null && v.req.area === '東京都中野区');
assert.equal(E.get(Object.assign({ a: 'view' }, L, { t: 'bad' })).ok, false);
// 送っていない業者は受けられない
const notSent = tokyo[3];
const fakeTok = E.ctx.token_(L.id, notSent);
assert.equal(E.post({ a: 'accept', id: L.id, p: notSent, t: fakeTok }).ok, false);

// 3. 受ける（先着1社）→ その1社にだけ連絡先。お客さまに決定メール。ほかの2社に締め切り
E.mails.length = 0;
let a = E.post(Object.assign({ a: 'accept', note: '明日の午前に伺えます' }, L));
assert(a.ok && a.state === 'mine' && a.contact.phone === '090-1234-5678');
assert(E.mails.some(m => m.subject.includes('【お客さまの連絡先】') && m.body.includes('テスト太郎') && m.subject.includes(finder.providers.find(x => x.s === L.p).e)));
assert(E.mails.some(m => m.to === 'user@example.com' && m.subject.includes('受けてくれました') && m.body.includes('明日の午前に伺えます')));
assert.equal(E.mails.filter(m => m.subject.includes('【締め切り】')).length, 2);
// 2社目は受けられない
assert.equal(E.post(Object.assign({ a: 'accept' }, L2)).state, 'closed');
assert.equal(E.get(Object.assign({ a: 'view' }, L2)).contact, null);
// 記録に「受ける」が1件
assert.equal(E.sheets['記録'].rows.filter(x => x[2] === '受ける').length, 1);

// 4. 全社が断る → 待たずに次の回へ。次の回もなし → 見つからず
E = makeEnv();
r = E.post(Object.assign({}, base, { cands: tokyo.slice(0, 4) }));
let o = E.mails.filter(m => m.subject.includes('【修理のご依頼】')).map(m => linkParams(m.body));
o.forEach(x => E.post(Object.assign({ a: 'decline' }, x)));
let o2 = E.mails.filter(m => m.subject.includes('【修理のご依頼】')).map(m => linkParams(m.body));
assert.equal(o2.length, 4, '4社目に回る');
assert(E.mails.some(m => m.subject.includes('ほかの業者にもお声がけしました')));
E.post(Object.assign({ a: 'decline' }, o2[3]));
assert(E.mails.some(m => m.to === 'user@example.com' && m.subject.includes('見つかりませんでした')));

// 5. 時間切れ（tick）で次の回へ
E = makeEnv();
E.post(base);
const sh = E.sheets['依頼'], h = sh.rows[0], col = h.indexOf('次へ回す時刻');
sh.rows[1][col] = new Date(Date.now() - 1000);
E.ctx.tick();
assert.equal(E.mails.filter(m => m.subject.includes('【修理のご依頼】')).length, Math.min(6, tokyo.length));

// 6. お客さまの取り消し・配信停止
E = makeEnv();
E.post(base);
const c = linkParams(E.mails.find(m => m.subject.includes('受け付けました')).body);
assert.equal(c.p, '_c');
assert.equal(E.get(Object.assign({ a: 'view' }, c)).state, '業者をさがし中');
assert.equal(E.post(Object.assign({ a: 'cancel' }, c)).state, '取り消し');
const s1 = linkParams(E.mails.find(m => m.subject.includes('【修理のご依頼】')).body);
assert.equal(E.post(Object.assign({ a: 'stop' }, s1)).state, 'stopped');
E.post(Object.assign({}, base, { email: 'u2@example.com', phone: '0311112222' }));
const stoppedEmail = finder.providers.find(x => x.s === s1.p).e;
assert(!E.mails.slice(-6).some(m => m.subject.includes('【修理のご依頼】') && m.subject.includes(stoppedEmail + ' あて')), '配信停止の業者には送らない');

// 7. 営業時間だけ数える：夜21時の依頼は翌朝9時から60分 → 10時
const t = E.ctx.addOpenMinutes_(new Date('2026-12-01T21:00:00+09:00'), 60);
assert.equal(t.toISOString(), new Date('2026-12-02T10:00:00+09:00').toISOString());
const t2 = E.ctx.addOpenMinutes_(new Date('2026-12-01T18:30:00+09:00'), 60);
assert.equal(t2.toISOString(), new Date('2026-12-02T09:30:00+09:00').toISOString());
// 機械の送信（見えない欄に入力）は何もしない
const n0 = E.mails.length; E.post(Object.assign({}, base, { website: 'x' })); assert.equal(E.mails.length, n0);
// 8. 単独の Apps Script（シートから開いていない）でも、setup でシートを1回だけ作って使い続ける
const S = makeEnv(true);
assert.equal(S.props.SHEET_ID, 'sheet-1'); S.ctx.setup(); assert.equal(S.ss.created, 1);
assert(S.post(base).ok, '単独の Apps Script でも受付できる'); assert(S.sheets['依頼'].rows.length === 2);
// 9. 本番の設定（SEND_TO_PROVIDERS: true）では業者本人のアドレスに届き、個人情報は伏せたまま
const LV = makeEnv(false, true); LV.post(base);
const live = LV.mails.filter(m => /【修理のご依頼】/.test(m.subject));
assert.equal(live.length, 3); live.forEach(m => { assert.notEqual(m.to, 'admin@example.com'); assert(!m.subject.startsWith('[テスト')); assert(!m.body.includes('090-1234')); });
// 10. お客さまが選んだ業者にまとめて送る（1回目は選んだ数）。「ほかにも送ってよい」なら時間切れで次の3社へ
const ofr = X => X.mails.filter(m => m.subject.includes('【修理のご依頼】'));
assert(tokyo.length >= 7, '東京都でメールのある業者が7社以上');
let P = makeEnv(); r = P.post(Object.assign({}, base, { cands: tokyo.slice(0, 9), first: 5 }));
assert(r.ok && r.sent === 5, JSON.stringify(r)); assert.equal(ofr(P).length, 5);
let ps = P.sheets['依頼']; ps.rows[1][ps.rows[0].indexOf('次へ回す時刻')] = new Date(Date.now() - 1000); P.ctx.tick();
assert.equal(ofr(P).length, Math.min(8, tokyo.length), '時間切れで次の3社');
// 選んだ業者だけ（ほかには送らない）→ 時間切れで「見つかりませんでした」
P = makeEnv(); r = P.post(Object.assign({}, base, { cands: tokyo.slice(0, 2), first: 2 }));
assert.equal(r.sent, 2);
ps = P.sheets['依頼']; ps.rows[1][ps.rows[0].indexOf('次へ回す時刻')] = new Date(Date.now() - 1000); P.ctx.tick();
assert.equal(ofr(P).length, 2, '選ばなかった業者には送らない');
assert(P.mails.some(m => m.subject.includes('見つかりませんでした')));
// 上限は6社。選んだ業者がどれも送れないときは、選んでいない業者に送らない
P = makeEnv(); assert.equal(P.post(Object.assign({}, base, { cands: tokyo.slice(0, 9), first: 9 })).sent, 6);
P = makeEnv(); assert.equal(P.post(Object.assign({}, base, { cands: ['nope'].concat(tokyo), first: 1 })).error, 'no_candidates');
console.log('ok: 依頼の受付の流れ（10項目）');
