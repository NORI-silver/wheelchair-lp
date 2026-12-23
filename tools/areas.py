"""data/areas.json（wheelchair-db の export_pages.py が書き出す）から地域ページを作る。
build.py から呼ばれる。中身は公開情報だけ。対応可否・料金・来られる日時は事業者に確認するよう必ず書く。
"""
import html
import json
import pathlib

E = html.escape
CONTACT = {"phone": "電話", "web_form": "フォーム", "email": "メール", "fax": "FAX", "line": "LINE"}
KEY_COND = [("onsite", "出張修理"), ("individual", "個人宅"), ("same_day", "当日対応"), ("weekend", "土日対応"),
            ("other_store", "他店購入品"), ("any_maker", "メーカー不問")]
MARK = {"yes": "○", "conditional": "△", "no": "×", None: "記載なし", "unknown": "記載なし"}


def yen(n):
    return f"{n:,}円"


def cap(p, key, code):
    for c in p[key]:
        if c["code"] == code:
            return c["level"]
    return None


def fee_text(p, local=True):
    f = p.get("area_travel_fee")
    if f and f.get("min") is not None:
        t = "無料" if f["min"] == 0 and (f["max"] or 0) == 0 else (yen(f["min"]) if f["min"] == f["max"] else f"{yen(f['min'])}〜{yen(f['max'])}")
        return t + (f"（料金表の区分{E(f['zone'])}）" if f.get("zone") else "")
    if p.get("travel_fee_notes"):
        return E(p["travel_fee_notes"][0]) + ("（この地域の金額は記載なし）" if local else "")
    return "公式サイトに記載なし"


PARTNER_LABEL = "提携事業者（紹介手数料あり）"
ICON_TEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>'
ICON_MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>'
ICON_WEB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'


def actions(p, short=False):
    """電話（主ボタン）と公式サイト（副ボタン）。ga.js が data-provider から送客を数える。"""
    out = []
    if p.get("phone"):
        lab = "電話する" if short else f"電話する <small>{E(p['phone'])}</small>"
        out.append(f'<a class="btn btn-call" href="tel:{E(p["phone"].replace("-", ""))}">{ICON_TEL}{lab}</a>')
    if p.get("email"):
        out.append(f'<a class="btn btn-mail" data-kind="mail" href="mailto:{E(p["email"])}">{ICON_MAIL}メールする</a>')
    form = p.get("form_url") if (p.get("form_url") or "").startswith("http") else None
    if form and form != p.get("website"):
        out.append(f'<a class="btn btn-mail" data-kind="form" href="{E(form)}" rel="nofollow noopener" target="_blank">{ICON_MAIL}問い合わせフォーム</a>')
    if (p.get("line_url") or "").startswith("http"):
        out.append(f'<a class="btn btn-mail" data-kind="line" href="{E(p["line_url"])}" rel="nofollow noopener" target="_blank">LINEで相談</a>')
    if p.get("website"):
        on_site = (form and form == p.get("website")) or (not form and "web_form" in (p.get("contact_methods") or []))
        lab = "公式サイト・フォーム" if on_site and not short else "公式サイト"
        out.append(f'<a class="btn btn-site" href="{E(p["website"])}" rel="nofollow noopener" target="_blank">{ICON_WEB}{lab}</a>')
    return f'<div class="actions">{"".join(out)}</div>' if out else ""


TELL = ('<div class="tell"><strong>電話・問い合わせで伝えること</strong><ul>'
        '<li>車いすのメーカー・機種名（手動か電動か）</li><li>壊れている所と症状（パンク、ブレーキが効かない など）</li>'
        '<li>お住まいの市区町村と、来てほしい日時</li></ul>'
        '確かめること：対応できるか、修理代と出張費を合わせた総額、来られる日時。</div>')


def partner_first(ps):
    """提携事業者を同じ一覧の先頭に出す（表示には必ず「提携事業者（紹介手数料あり）」を付ける）。"""
    return sorted(ps, key=lambda p: not p.get("partner"))


def partner_block(p):
    pt = p.get("partner")
    if not pt:
        return ""
    rows = []
    if pt.get("same_day"):
        rows.append(("当日対応", E(pt["same_day"])))
    if pt.get("lead_time"):
        rows.append(("来られる目安", E(pt["lead_time"])))
    if pt.get("note"):
        rows.append(("事業者から", E(pt["note"])))
    extra = "".join(f"<li>{k}：{v}（事業者回答 {E(pt.get('answered_at') or '')}）</li>" for k, v in rows)
    return (f'<p class="badge">{PARTNER_LABEL}</p>'
            + (f"<ul>{extra}</ul>" if extra else "")
            + '<p class="mention">電話の際は「車いす修理ナビを見た」とお伝えいただくとスムーズです。</p>')


FEATURES = [("conditions", "same_day", "当日対応あり"), ("conditions", "weekend", "土日も対応"),
            ("conditions", "other_store", "他店で買った車いすも可"), ("conditions", "any_maker", "メーカー問わず"),
            ("products", "electric_wheelchair", "電動車いすに対応")]


def features(p, local):
    """その会社だけの強み（公式サイトに明記されているものだけ）。"""
    out = [lab for key, code, lab in FEATURES if cap(p, key, code) == "yes"]
    f = p.get("area_travel_fee")
    if local and f and f.get("min") == 0 and (f.get("max") or 0) == 0:
        out.insert(0, "この地域は出張費無料")
    if any(x.get("includes_travel") for x in p.get("price_items", [])) or (p.get("tax_basis") or "").find("出張費込") >= 0:
        out.append("出張費込みの料金表あり")
    elif any(x.get("price_jpy") for x in p.get("price_items", [])):
        out.append("料金を公開")
    for c in p.get("credentials") or []:
        out.append(c)
    return out


def card(p, local=True):
    """各社カード。全社で同じ項目を同じ順に出し（情報がなければ「記載なし」）、強みは上にチップで足す。"""
    prods = [c["label"] for c in p["products"] if c["level"] == "yes"]
    reps = [c["label"] for c in p["repairs"] if c["level"] == "yes"]
    conds = " ／ ".join(f"{lab}{MARK.get(cap(p, 'conditions', code), '記載なし')}" for code, lab in KEY_COND)
    methods = "・".join(CONTACT.get(m, m) for m in p.get("contact_methods", []))
    prices = "<br>".join(f"{E(x['item'] or '')}：{yen(x['price_jpy'])}{'（出張費込み）' if x.get('includes_travel') else ''}"
                         for x in p.get("price_items", [])[:4] if x.get("price_jpy"))
    src = p["sources"][0]["url"] if p.get("sources") else p.get("website")
    area = (p.get("area_reason") or "").removeprefix("対応地域：")
    rows = [
        ("対応地域", E(area) if area else "公式サイトに記載なし"),
        ("この地域への出張費" if local else "出張費", fee_text(p, local)),
        ("料金の例", prices or "公式サイトに記載なし（要見積もり）"),
        ("料金の税表示", E(p.get("tax_basis") or "記載なし")),
        ("対応する車いす", "、".join(prods) or "公式サイトに記載なし"),
        ("修理内容（記載あり）", "、".join(reps) or "公式サイトに詳しい記載なし"),
        ("対応条件", conds),
        ("営業時間", E(p.get("hours_text") or "公式サイトに記載なし")),
        ("問い合わせ方法", methods or "電話・公式サイト"),
        ("資格・認定", E("、".join(p.get("credentials") or [])) or "記載なし"),
    ]
    body = "".join(f"<tr><th>{k}</th><td>{v}</td></tr>" for k, v in rows)
    feats = features(p, local)
    chips = f'<ul class="chips">{"".join(f"<li>{E(x)}</li>" for x in feats)}</ul>' if feats else ""
    cls = "provider partner" if p.get("partner") else "provider"
    slug = E(p.get("slug") or "")
    return (f'<section class="{cls}" id="p-{slug}" data-provider="{slug}" data-tags="{tags(p)}"><h3>{E(p["name"])}</h3>{partner_block(p)}{chips}{actions(p)}<div class="table"><table>{body}</table></div>'
            f'<p class="updated">最終確認：{E(p.get("last_verified_at") or "—")}（<a href="{E(src or "")}" rel="nofollow noopener" target="_blank">出典</a>）</p></section>')


def city_page(c, all_cities):
    pref, city = c["prefecture"], c["city"]
    ps = c["providers"]
    n_ind = sum(1 for p in ps if cap(p, "conditions", "individual") == "yes")
    n_elec = sum(1 for p in ps if cap(p, "products", "electric_wheelchair") == "yes")
    fees = [p["area_travel_fee"]["min"] for p in ps if p.get("area_travel_fee") and p["area_travel_fee"].get("min") is not None]
    fee_line = ""
    if fees:
        fee_line = f"出張費を地域別に公開している業者では、{E(city)}への出張費は{('無料' if min(fees) == 0 else yen(min(fees)))}からです。"
    names = "、".join(E(p["name"]) for p in ps)
    neighbors = [x for x in all_cities if x["prefecture"] == pref and x["city"] != city]
    nb = "".join(f'<li><a href="/repair/{x["pref_slug"]}/{x["city_slug"]}/">{E(x["city"])}の車いす出張修理</a></li>' for x in neighbors)
    confirm = "".join(f'<li>{E(p["name"])}（{E(p.get("area_reason") or "")}）</li>' for p in c["to_confirm"])
    offices = "".join(f'<li>{E(o.get("name") or "")}{(" " + E(o["phone"])) if o.get("phone") else ""}</li>' for o in c["municipal_offices"])
    elec_note = ("電動車いすに対応すると明記しているのは" + f"{n_elec}社です。" if n_elec else
                 "この中に電動車いすへの対応を明記している業者はありません。電動の方は<a href=\"/repair/electric/\">電動車いすの修理</a>をご覧ください。")
    body = f'''<div class="answer">
<p><strong>{E(city)}に出張して車いすを修理してくれる業者は、確認できた範囲で{len(ps)}社です。</strong></p>
<p>{names}。うち個人宅への対応を明記しているのは{n_ind}社です。{fee_line}{elec_note}</p>
</div>
<p class="note">各社の公式サイトで確認した情報です（最終確認日は各社の欄）。対応できるか、料金、来られる日時は、必ず電話などで直接確かめてください。</p>
{TELL}
<h2 id="list">{E(city)}に来てくれる車いす出張修理業者（{len(ps)}社）</h2>
{filter_bar()}
{"".join(card(p) for p in partner_first(ps))}

<h2>出張の有無・対応地域を公開していない業者</h2>
<p>対応地域や出張の可否が公式サイトだけでは確かめきれなかった業者です。</p>
<ul>{confirm or "<li>現在ありません</li>"}</ul>

<h2>介護保険・補装具の車いすを使っている方へ</h2>
<p>介護保険でレンタルしている車いすは、まずレンタル事業者かケアマネジャーに連絡してください。障害者手帳の補装具で作った車いすは、修理も補装具費の対象なので、{E(city)}の障害福祉の窓口に先に相談するのが確実です。くわしくは<a href="/guide/broken-wheelchair/">車いすが壊れたときの依頼先</a>へ。</p>
{f"<ul>{offices}</ul>" if offices else ""}

<h2>料金の目安</h2>
<p>パンク修理は出張費込みで片側6,000円前後、タイヤとチューブの交換は1台1.5〜2万円台が目安です。くわしくは<a href="/repair/puncture/">パンク修理</a>・<a href="/repair/tire/">タイヤ交換</a>のページにまとめています。</p>

<h2>近くの地域から探す</h2>
<ul>{nb}<li><a href="/repair/{c["pref_slug"]}/">{E(pref)}の車いす出張修理</a></li></ul>
'''
    meta = {"path": f"/repair/{c['pref_slug']}/{c['city_slug']}/",
            "title": f"{city}の車椅子修理・出張修理｜来てくれる{len(ps)}社と出張費",
            "desc": f"{city}で車いす（車椅子）を自宅まで修理に来てくれる業者{len(ps)}社を、出張費・対応する車いす・個人宅対応・営業時間で比べられます。パンク修理やタイヤ交換の料金の目安と、最終確認日つきの連絡先をまとめました。",
            "h1": f"{city}の車いす出張修理（自宅まで来てくれる業者）",
            "updated": max(p.get("last_verified_at") or "" for p in ps) or None,
            "crumbs": [["地域から探す", "/repair/"], [pref, f"/repair/{c['pref_slug']}/"], [city, f"/repair/{c['pref_slug']}/{c['city_slug']}/"]], "dock": True}
    return meta, body


def pref_page(pf, all_cities):
    pref = pf["prefecture"]
    ps = sorted(pf["providers"], key=lambda p: (not p.get("partner"), not p["whole_prefecture"], p["name"]))
    whole = [p for p in ps if p["whole_prefecture"]]
    cities = [x for x in all_cities if x["prefecture"] == pref]
    cl = "".join(f'<li><a href="/repair/{x["pref_slug"]}/{x["city_slug"]}/">{E(x["city"])}</a>（{len(x["providers"])}社）</li>' for x in cities)

    def cov(p):
        if p["whole_prefecture"]:
            return f"{E(pref)}全域"
        cs = p["cities"]
        return E("、".join(cs[:12])) + (f" ほか{len(cs) - 12}市区町村" if len(cs) > 12 else "")
    cards = "".join(card(dict(p, area_reason="対応地域：" + cov(p)), local=False) for p in ps)
    whole_line = (f"うち{E(pref)}全域を対応地域にしているのは{len(whole)}社です。ほかの業者は対応する市区町村が決まっています。" if whole
                  else f"どの業者も対応する市区町村が決まっています（{E(pref)}全域ではありません）。")
    body = f'''<div class="answer">
<p><strong>{E(pref)}で車いすの出張修理をしている業者は、確認できた範囲で{len(ps)}社です。</strong></p>
<p>パンク修理・タイヤ交換・ブレーキの調整なども、自宅に来て直してもらえます（どの修理に対応するかは各社のカードで確認できます）。{whole_line}ご自宅が対応地域に入っているか、各社の「対応地域」で確かめてください。</p>
</div>
<p class="note">各社の公式サイトで確認した情報です。対応できるか、料金、来られる日時は、必ず直接確かめてください。</p>
{TELL}
{f"<h2>市区町村から探す</h2><ul>{cl}</ul>" if cl else ""}
<h2 id="list">{E(pref)}の車いす出張修理業者（{len(ps)}社）</h2>
{filter_bar()}
{cards}
{confirm_block(pf.get("to_confirm") or [], pref)}
<h2>壊れたときに最初にすること</h2>
<p>介護保険でレンタルしている車いすはレンタル事業者へ、補装具で作った車いすは市区町村の窓口へ先に連絡します。くわしくは<a href="/guide/broken-wheelchair/">車いすが壊れたときの依頼先</a>へ。</p>
'''
    meta = {"path": f"/repair/{pf['pref_slug']}/",
            "title": f"{pref}の車椅子修理・出張修理｜自宅に来てくれる{len(ps)}社",
            "desc": f"{pref}で車いす（車椅子）の出張修理をしている業者{len(ps)}社を、対応地域・出張費・対応する車いす・営業時間で比べられます。市区町村別のページと、最終確認日つきの連絡先をまとめました。",
            "h1": f"{pref}の車いす出張修理（自宅まで来てくれる業者）",
            "updated": max(p.get("last_verified_at") or "" for p in ps),
            "crumbs": [["地域から探す", "/repair/"], [pref, f"/repair/{pf['pref_slug']}/"]], "dock": True}
    return meta, body


def confirm_block(ps, pref):
    """都道府県ページの「出張・対応地域を公開していない業者」：車いすの修理はしているが、出張・対応地域を公式サイトだけでは確かめきれない業者。"""
    if not ps:
        return ""
    def cov(p):
        cs = p.get("cities") or []
        if cs:
            return "対応地域：" + E("、".join(cs[:8])) + (f" ほか{len(cs) - 8}か所" if len(cs) > 8 else "")
        return f"所在地：{E(p.get('address_text') or pref)}（対応地域は公開されていません）"
    rows = "".join(f'<li><strong>{E(p["name"])}</strong>（{cov(p)}）{actions(p, short=True)}</li>' for p in sorted(ps, key=lambda p: p["name"]))
    return (f'<h2>出張の有無・対応地域を公開していない業者</h2>'
            f'<p>車いすの修理をしていますが、出張できるかや対応地域が、公式サイト・車いす安全整備士の名簿・車いすメーカーの修理窓口一覧・市の補装具業者一覧だけでは確かめきれなかった業者です。依頼の前に必ず電話で確かめてください。</p>'
            f'<ul class="confirm">{rows}</ul>')


OTHER_PATH = "/repair/other-areas/"


def other_page(data):
    groups = data.get("other_regions") or []
    if not groups:
        return None
    names = {p["slug"] for g in groups for p in g["providers"]}
    covered = "・".join(pf["prefecture"] for pf in data["prefectures"])
    n_pref = sum(1 for g in groups if g["prefecture"] != "全国")
    toc = "".join(f'<li><a href="#r-{i}">{E(g["prefecture"])}</a>（{len(g["providers"])}社）</li>' for i, g in enumerate(groups))
    secs = ""
    for i, g in enumerate(groups):
        cards = ""
        for p in sorted(g["providers"], key=lambda p: (not p.get("onsite_confirmed"), p["name"])):
            cs = p.get("cities") or []
            area = ("対応地域：" + E("、".join(cs[:10])) + (f" ほか{len(cs) - 10}か所" if len(cs) > 10 else "")) if cs else (
                "対応地域：全国（販売店・メーカー窓口経由）" if g["prefecture"] == "全国" else f"所在地：{E(p.get('address_text') or g['prefecture'])}（対応地域は公開されていません）")
            note = "" if p.get("onsite_confirmed") else "。出張の有無は公開されていません"
            if not p.get("onsite_confirmed"):  # 推定の「出張○」は出さず「記載なし」にする
                p = dict(p, conditions=[dict(c, level="unknown") if c["code"] == "onsite" else c for c in p["conditions"]])
            cards += card(dict(p, area_reason=area + note), local=False)
        secs += f'<h2 id="r-{i}">{E(g["prefecture"])}の車いす修理</h2>{cards}'
    body = f'''<div class="answer">
<p><strong>{E(covered)}以外で、車いすの修理をしている業者を{len(names)}社のせています（{n_pref}道府県）。</strong></p>
<p>まだ調べ始めたばかりの地域です。公式サイトなどに書かれていないことは「記載なし」と書いています。お近くに業者がない場合は<a href="/guide/broken-wheelchair/">車いすが壊れたときの依頼先</a>や<a href="/guide/bicycle-shop/">自転車屋さんに頼むとき</a>もご覧ください。</p>
</div>
<ul class="tiles">{toc}</ul>
<p class="note">各社の公式サイトや、車いす安全整備士の有資格者名簿、車いすメーカーが公開している修理窓口の一覧、市の補装具業者一覧（出典の欄）で確認した情報です（最終確認日は各社の欄）。対応できるか、料金、来られる日時は、必ず電話などで直接確かめてください。</p>
{TELL}
{secs}
<h2>壊れたときに最初にすること</h2>
<p>介護保険でレンタルしている車いすはレンタル事業者へ、補装具で作った車いすは市区町村の窓口へ先に連絡します。くわしくは<a href="/guide/broken-wheelchair/">車いすが壊れたときの依頼先</a>へ。</p>
'''
    pl = [g["prefecture"] for g in groups if g["prefecture"] != "全国"]
    prefs = "・".join(pl[:6]) + ("など" if len(pl) > 6 else "")
    meta = {"path": OTHER_PATH,
            "title": "その他の地域の車いす修理｜東北・北陸・東海・関西・九州の業者",
            "desc": f"{covered}以外（{prefs}）で車いす（車椅子）の修理をしている業者{len(names)}社。出張の可否・料金・営業時間を公式サイトで確認した日付つきでまとめました。",
            "h1": "その他の地域の車いす修理（出張修理の業者）",
            "updated": max(p.get("last_verified_at") or "" for g in groups for p in g["providers"]),
            "crumbs": [["地域から探す", "/repair/"], ["その他の地域", OTHER_PATH]], "dock": True}
    return meta, body


def index_page(data):
    tiles = "".join(f'<li><a href="/repair/{pf["pref_slug"]}/">{E(pf["prefecture"])}<span>出張修理 {len(pf["providers"])}社</span></a></li>' for pf in data["prefectures"])
    city_tiles = "".join(f'<li><a href="/repair/{c["pref_slug"]}/{c["city_slug"]}/">{E(c["city"])}<span>{E(c["prefecture"])}・{len(c["providers"])}社</span></a></li>' for c in data["cities"])
    if data.get("other_regions"):
        n_other = len({p["slug"] for g in data["other_regions"] for p in g["providers"]})
        tiles += f'<li><a href="{OTHER_PATH}">その他の地域<span>{n_other}社</span></a></li>'
    pl = f'<ul class="tiles">{tiles}</ul><h3>市区町村のページ</h3><ul class="tiles">{city_tiles}</ul>'
    areas_text = "・".join(E(pf["prefecture"]) for pf in data["prefectures"])
    body = f'''<div class="answer"><p><strong>近くで車いす（車椅子）の修理先を探すなら、まずお住まいの都道府県・市区町村を選んでください。</strong></p>
<p>自宅への出張対応地域・出張費・対応する車いすを比べ、各社の電話・公式サイトから問い合わせできます。掲載地域は{areas_text}です。</p></div>
<p class="note">現在地からの距離順や、当日の空き状況を表示する一覧ではありません。近くに拠点があるかだけでなく、自宅が出張対応地域に入るかを確認してください。その他の地域の方は<a href="/repair/other-areas/">その他の地域の車いす修理</a>、掲載地域に業者がない方は<a href="/guide/broken-wheelchair/">車いすが壊れたときの依頼先</a>をご覧ください。</p>
<!--search-->
<h2 id="areas">お住まいの都道府県・市区町村を選ぶ</h2>{pl}
<h2>修理を問い合わせるまでの3ステップ</h2>
<ol class="steps">
<li><strong>自宅の地域を選ぶ。</strong>市区町村が一覧になければ、都道府県ページで各社の対応地域を確認してください。</li>
<li><strong>条件を比べる。</strong>個人宅への出張、手動・電動の対応、修理内容、出張費を各社の欄で確認します。「記載なし」の項目は直接問い合わせてください。</li>
<li><strong>電話・公式サイトから相談する。</strong>メーカー・機種名、故障の症状、市区町村、希望日時を伝え、対応可否・修理代と出張費の総額・来られる日時を確かめてから依頼してください。</li>
</ol>
<p>出張対応地域や料金の条件は各社で異なります。たとえば<a href="https://bfserv.co.jp/area_prices/wheelchair/">バイシクルフィールドサービスの公式料金表</a>と<a href="https://www.ccar.tv/unit_price/index.html">オーデンの公式料金表</a>で、それぞれの条件を確認できます（2026年11月3日確認）。</p>
<p>依頼先に迷う場合は<a href="/guide/broken-wheelchair/">入手方法別の最初の連絡先</a>、費用を確認したい場合は<a href="/guide/repair-cost/">車いすの修理費用</a>をご覧ください。</p>
<h2>症状から探す</h2><ul class="tiles two"><li><a href="/repair/puncture/">パンク修理</a></li><li><a href="/repair/tire/">タイヤ交換・ノーパンクタイヤ</a></li><li><a href="/repair/caster/">キャスター（前輪）交換</a></li><li><a href="/guide/maintenance/">点検・メンテナンス</a></li><li><a href="/repair/electric/">電動車いすの修理</a></li><li><a href="/repair/brake/">ブレーキが効かない</a></li><li><a href="/guide/broken-wheelchair/">どこに頼めばいいか分からない</a></li></ul>
'''
    meta = {"path": "/repair/", "title": "近くの車椅子修理・出張修理を探す｜東京・千葉・神奈川・埼玉・大阪",
            "desc": "近くの車いす（車椅子）修理先を探す方へ。東京・千葉・神奈川・埼玉・大阪・北海道などの出張修理業者を地域から選び、対応する車いす・修理内容・出張費・個人宅対応を確認。各社の電話・公式サイトから問い合わせできます。",
            "h1": "近くの車いす修理・出張修理を地域から探す", "updated": max(data["generated_at"], "2026-11-03"), "crumbs": [["地域から探す", "/repair/"]]}
    return meta, body


def pages(root):
    path = pathlib.Path(root) / "data" / "areas.json"
    if not path.exists():
        return []
    data = json.loads(path.read_text())
    out = [index_page(data)]
    out += [pref_page(p, data["cities"]) for p in data["prefectures"]]
    out += [city_page(c, data["cities"]) for c in data["cities"]]
    op = other_page(data)
    if op:
        out.append(op)
    return out


def providers_for(root, repairs, products=None):
    """症状ページ用：指定の修理内容（どれか）を公式サイトに明記している業者の一覧HTML。
    本文中の <!--providers:puncture,tire--> を build.py がこれで置き換える。"""
    path = pathlib.Path(root) / "data" / "areas.json"
    if not path.exists():
        return ""
    data = json.loads(path.read_text())
    seen = {}
    for pf in data["prefectures"]:
        for p in pf["providers"]:
            q = seen.setdefault(p["slug"], dict(p, prefs=[]))
            cs = p.get("cities") or []
            where = "全域" if p.get("whole_prefecture") else ("（" + "、".join(cs[:6]) + (" ほか" if len(cs) > 6 else "") + "）" if cs else "")
            q["prefs"].append(pf["prefecture"] + where)
    hit = [p for p in seen.values() if any(cap(p, "repairs", r) == "yes" for r in repairs)
           and (not products or any(cap(p, "products", x) == "yes" for x in products))]
    if not hit:
        return ""
    # 地域ページと同じカードで出す（スマホで表が縦に潰れないように。Nori 2026-12-01）
    cards = "".join(card(dict(p, area_reason="・".join(p["prefs"])), local=False) for p in sorted(hit, key=lambda p: p["name"]))
    return (cards +
            '<p class="note">各社の公式サイトに作業の記載がある業者だけを載せています（掲載順は名前順）。ご自宅が対応地域に入るか、機種に対応できるか、料金と来られる日時は、必ず直接確かめてください。</p>')


NEEDS = [("all", "修理全般（どこに頼めばいい？）"), ("tire", "タイヤ交換・ノーパンク"), ("puncture", "パンク修理"),
         ("brake", "ブレーキが効かない"), ("caster", "前輪（キャスター）"), ("electric", "電動車いす・シニアカー"),
         ("cost", "修理費用を知りたい"), ("rental", "車いすを借りたい（レンタル）")]


def search_box(root):
    """ペットのサイトと同じ「上で選んでさがす」箱。本文中の <!--search--> を build.py が置き換える。
    動きは /assets/search.js（都道府県を選ぶと地域ページへ、困りごとで各社カードを絞り込む）。"""
    path = pathlib.Path(root) / "data" / "areas.json"
    prefs = json.loads(path.read_text())["prefectures"] if path.exists() else []
    need = "".join(f'<option value="{k}">{E(v)}</option>' for k, v in NEEDS)
    pref = "".join(f'<option value="{E(p["pref_slug"])}">{E(p["prefecture"])}</option>' for p in prefs)
    return (f'<form class="w-search" id="wSearch" action="/repair/" onsubmit="return false" aria-label="困りごとと地域でさがす">'
            f'<label for="wNeed">困っていること</label><select id="wNeed">{need}</select>'
            f'<label for="wPref">お住まいの地域</label><select id="wPref"><option value="">全国・わからない</option>{pref}'
            f'<option value="other-areas">そのほかの地域</option></select>'
            f'<button type="button" class="btn btn-go" id="wGo">さがす</button></form>')


def tags(p):
    """カードの絞り込み用の印（公式サイトに明記されているものだけ）。"""
    t = [c["code"] for c in p["repairs"] if c["level"] == "yes"]
    if cap(p, "products", "electric_wheelchair") == "yes" or cap(p, "products", "mobility_scooter") == "yes":
        t.append("electric")
    t += [code for code in ("same_day", "weekend") if cap(p, "conditions", code) == "yes"]
    return " ".join(t)


FILTERS = [("all", "すべて"), ("tire", "タイヤ・パンク"), ("brake", "ブレーキ"), ("caster", "キャスター"),
           ("electric", "電動車いす"), ("weekend", "土日対応"), ("same_day", "当日対応")]


def filter_bar():
    chips = "".join(f'<button type="button" data-f="{k}"{" aria-pressed=\"true\"" if k == "all" else ""}>{v}</button>' for k, v in FILTERS)
    return f'<div class="w-filter" role="group" aria-label="条件で絞り込む"><span>条件で絞り込む</span>{chips}</div><p class="w-empty" hidden>この条件を公式サイトに書いている業者は見つかりませんでした。「すべて」に戻して、各社に直接たずねてください。</p>'
