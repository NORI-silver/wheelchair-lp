"""トップの「条件を入れて業者をさがす」フォーム（assets/finder.js）が読む assets/finder.json を作る。
build.py から呼ばれる。元は data/areas.json（wheelchair-db の export_pages.py が書き出す公開用の項目だけ）。
カードの見た目は地域ページと同じ areas.card() をそのまま使う。照合・並べ替えはブラウザで行い、入力内容はどこにも送らない。
"""
import json
import pathlib

import areas

PREFS = ["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県", "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県",
         "東京都", "神奈川県", "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県", "三重県",
         "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県",
         "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県"]


def levels(p, key):
    return {c["code"]: c["level"] for c in p.get(key) or []}


def city_key(c):
    order = {"区": 0, "市": 1, "町": 2, "村": 3}
    return (order.get(c[-1], 4), c)


def build(root):
    root = pathlib.Path(root)
    src = root / "data" / "areas.json"
    if not src.exists():
        return
    data = json.loads(src.read_text())
    items = {}  # slug -> entry

    def add(p, pref, group, whole=False):
        e = items.get(p["slug"])
        if e is None:
            e = items[p["slug"]] = {"src": p, "g": group, "a": []}
        elif group == "main":
            e["g"] = "main"  # どこか1つでも出張を確かめられていれば本表
            e["src"] = p
        e["a"].append([pref, 1 if whole else 0, list(p.get("cities") or []), group])

    for pf in data["prefectures"]:
        for p in pf["providers"]:
            add(p, pf["prefecture"], "main", p.get("whole_prefecture"))
        for p in pf.get("to_confirm") or []:
            add(p, pf["prefecture"], "confirm")
    for g in data.get("other_regions") or []:
        for p in g["providers"]:
            pref = "全国" if g["prefecture"] == "全国" else g["prefecture"]
            add(p, pref, "main" if p.get("onsite_confirmed") else "confirm")

    out = []
    for slug, e in items.items():
        p = e["src"]
        if e["g"] != "main":  # 出張が確かめきれない業者は「出張○」を出さない（その他の地域ページと同じ）
            p = dict(p, conditions=[dict(c, level="unknown") if c["code"] == "onsite" else c for c in p["conditions"]])

        def cov(a):
            pref, whole, cs, _ = a
            if pref == "全国":
                return "全国（販売店・メーカー窓口経由）"
            if whole:
                return f"{pref}全域"
            if cs:
                return pref + "（" + "、".join(cs[:10]) + (f" ほか{len(cs) - 10}か所" if len(cs) > 10 else "") + "）"
            return f"{pref}（対応地域は要確認）"
        area = "・".join(cov(a) for a in e["a"])
        if e["g"] != "main":
            area += "。出張できるか・対応地域は公式サイトで確かめきれていません（要確認）"
        out.append({
            "s": slug, "n": p["name"], "g": e["g"], "pt": 1 if p.get("partner") else 0,
            "a": [[a[0], a[1], a[2], 1 if a[3] == "main" else 0] for a in e["a"]],
            "p": levels(p, "products"), "r": levels(p, "repairs"), "c": levels(p, "conditions"),
            "h": areas.card(dict(p, area_reason=area), local=False),
            # 公開しているメールアドレス（カードの「メールする」と同じ）。修理の依頼の受付（gas/Code.gs）が送り先に使う
            **({"e": p["email"]} if p.get("email") else {}),
        })
    out.sort(key=lambda x: x["n"])

    # 市区町村ページにある「この地域への出張費」（料金表の区分つき）
    fees = {}
    for c in data["cities"]:
        for p in c["providers"]:
            f = p.get("area_travel_fee")
            if f and f.get("min") is not None:
                fees[f'{p["slug"]}|{c["prefecture"]}|{c["city"]}'] = areas.fee_text(p, True)

    cities = {}
    for x in out:
        for pref, whole, cs, _ in x["a"]:
            cities.setdefault(pref, set()).update(cs)
    count = {}
    for x in out:
        for pref in {a[0] for a in x["a"]}:
            count[pref] = count.get(pref, 0) + 1
    prefs = [{"n": n, "k": count.get(n, 0), "c": sorted(cities.get(n, ()), key=city_key)} for n in PREFS]
    doc = {"generated_at": data["generated_at"], "prefs": prefs, "fees": fees, "providers": out,
           "pages": {pf["prefecture"]: f'/repair/{pf["pref_slug"]}/' for pf in data["prefectures"]}}
    (root / "assets" / "finder.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n")


# 修理の依頼の受付（gas/Code.gs を Apps Script のウェブアプリとして公開したURL）。空のあいだは「メールで相談する」を出さない
REQUEST_API = "https://script.google.com/macros/s/AKfycbwzlylDn2vOkiJG_MG55-gMMoJAz8chWToic-kpK0gy7GFSL-Ev4mqP5KUnQcgQbGG7/exec"

TYPES = [("manual", "手動の車いす"), ("electric", "電動車いす"), ("scooter", "シニアカー（電動カート）"), ("unknown", "わからない")]
NEEDS = [("puncture", "パンク・空気が抜ける"), ("tire", "タイヤがすり減った・交換したい"), ("brake", "ブレーキが効かない"),
         ("caster", "前輪（キャスター）がガタつく"), ("power", "電動が動かない・バッテリー"), ("seat", "座面・背もたれ"),
         ("check", "点検・その他・わからない")]
WHEN = [("today", "今日中に"), ("soon", "2〜3日のうちに"), ("weekend", "土日に来てほしい"), ("anytime", "急がない")]


def form(root):
    """トップのヒーローに置くフォーム。本文の <!--finder--> を build.py が置き換える。"""
    path = pathlib.Path(root) / "assets" / "finder.json"
    prefs = json.loads(path.read_text())["prefs"] if path.exists() else []
    po = "".join(f'<option value="{areas.E(p["n"])}">{areas.E(p["n"])}{"（" + str(p["k"]) + "社）" if p["k"] else ""}</option>' for p in prefs)

    def pills(name, opts, first=None, kind="radio"):
        return "".join(f'<label class="f-pill"><input type="{kind}" name="{name}" value="{k}"{" checked" if k == first else ""}><span>{v}</span></label>' for k, v in opts)
    return f'''<form class="finder" id="finder" action="/repair/"{f' data-api="{REQUEST_API}"' if REQUEST_API else ""} aria-label="条件を入れて修理業者をさがす">
<fieldset class="f-step"><legend><b>1</b>お住まいの地域</legend>
<div class="f-row"><select id="fPref" name="pref" required aria-label="都道府県"><option value="">都道府県を選ぶ</option>{po}</select>
<select id="fCity" name="city" aria-label="市区町村" hidden><option value="">市区町村（一覧にない・わからない）</option></select></div></fieldset>
<fieldset class="f-step"><legend><b>2</b>車いすの種類</legend><div class="f-pills">{pills("type", TYPES, "manual")}</div></fieldset>
<fieldset class="f-step"><legend><b>3</b>困っていること<small>（いくつでも）</small></legend><div class="f-pills">{pills("need", NEEDS, "puncture", "checkbox")}</div></fieldset>
<fieldset class="f-step"><legend><b>4</b>いつ来てほしい？</legend><div class="f-pills">{pills("when", WHEN, "soon")}</div></fieldset>
<button type="submit" class="btn btn-go">合う修理業者を表示する</button>
<p class="f-note">さがすだけなら名前や電話番号の入力はいりません。選んだ内容はどこにも送られません。</p>
</form>
<noscript><p><a href="/repair/">地域から出張修理業者を探す</a></p></noscript>
<div id="finderResults" class="f-results" aria-live="polite"></div>'''
