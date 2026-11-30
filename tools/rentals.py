"""レンタルガイド用：data/rentals.json（wheelchair-db の export_rentals.py で書き出す）から事業者一覧HTMLを作る。
本文中の <!--rentals:delivery--> などを build.py がこれで置き換える。"""
import json, pathlib
from areas import E, actions


def rentals_for(root, kinds):
    path = pathlib.Path(root) / "data" / "rentals.json"
    if not path.exists():
        return ""
    cards = ""
    for r in json.loads(path.read_text())["rentals"]:
        if r["kind"] not in kinds:
            continue
        info = [("地域・受け取り", r.get("area")), ("種類", "・".join(r.get("types", []))),
                ("期間", r.get("min_period")), ("料金の目安", r.get("price")),
                ("配送・返却", r.get("delivery_fee")), ("当日", r.get("same_day")), ("受付時間", r.get("hours"))]
        rows = "".join(f"<tr><th>{k}</th><td>{E(v)}</td></tr>" for k, v in info if v)
        sub = f'<p class="updated">{E(r["company"])}</p>' if r.get("company") else ""
        cards += (f'<div class="provider" data-provider="rental-{E(r["slug"])}"><h4>{E(r["name"])}</h4>{sub}'
                  f'<div class="table"><table>{rows}</table></div>{actions(r)}'
                  f'<p class="updated">公式サイトで確認：{E(r["checked"])}（<a href="{E(r["source"])}" rel="nofollow noopener" target="_blank">出典</a>）</p></div>')
    return cards
