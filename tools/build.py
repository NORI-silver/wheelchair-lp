"""content/ の各ページ（先頭にJSONのメタ情報、"---" の行の後に本文HTML）から、
共通のヘッダー・フッター・構造化データ付きの index.html と sitemap.xml を作る。
使い方: python3 tools/build.py
"""
import json,sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
BASE="https://wheelchair.shiokonbu.com"
def jdate(d):
    y,mo,da=d.split("-")
    return f"{int(y)}年{int(mo)}月{int(da)}日"

MARK='<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="15" r="6"/><circle cx="10" cy="15" r="1.4" fill="#fff"/><path d="M10 9V4h3M13 9h5l1.5 6"/><circle cx="19.5" cy="19" r="1.5"/></svg>'
BRAND=f'<a class="brand" href="/"><span class="brand-mark">{MARK}</span><span class="brand-name">車いす修理ナビ<small>車いすの出張修理を地域から探す</small></span></a>'
ENDCTA='<section class="endcta"><h2>自宅まで来てくれる修理業者を探す</h2><p>東京・千葉・神奈川・埼玉・大阪の出張修理業者を、出張費・対応する車いす・営業時間で比べて、そのまま電話や公式サイトで相談できます。</p><a class="cta" href="/repair/">地域から出張修理業者を探す</a></section>'
DOCK='<div class="dock"><a class="cta" href="#list">この地域の業者に電話・相談する</a></div>'

def page_photo(path):
    """Use an image of the topic, never a photo attributed to a listed provider."""
    if path == "/":
        return "home-hero"
    if path.startswith("/guide/rental/"):
        return "home-rental"
    if path == "/repair/electric/":
        return "page-electric"
    if path in ("/repair/tire/", "/repair/puncture/", "/repair/brake/", "/repair/caster/"):
        return "page-parts"
    if path.startswith("/repair/"):
        return "page-area"
    if path in ("/guide/maintenance/", "/guide/bicycle-shop/", "/partner/"):
        return "home-repair"
    return "page-guide"

def HEAD(m):
    h=f'<h1>{m["h1"]}</h1>\n<p class="updated">最終更新：{jdate(m["updated"])}</p>'
    if m["path"] == "/":  # トップ：写真と見出しの下に検索フォーム
        return f'''<section class="home-hero" aria-labelledby="home-title">
  <div class="home-hero-banner">
    <figure class="home-hero-media">
      <img src="/assets/photos/home-hero.webp" srcset="/assets/photos/home-hero-small.webp 480w, /assets/photos/home-hero.webp 960w" sizes="(min-width: 860px) 560px, 76vw" alt="" fetchpriority="high">
    </figure>
    <div class="home-hero-copy">
      <h1 id="home-title" class="catch">車いすが壊れたら<br><em>出張修理</em>を探す</h1>
    </div>
  </div>
  <p class="lead">地域・車いすの種類・困っていること・急ぎ具合を選ぶと、来てくれそうな修理業者を合う順に表示します。</p>
  <div class="home-hero-search"><!--finder--></div>
  <ul class="pills"><li>公式サイトで確認した情報</li><li>出張費・対応機種を比較</li><li>無料・登録不要</li></ul>
</section>'''
    lead = f'<p class="lead">{m["lead"]}</p>' if m.get("lead") else ""
    name = page_photo(m["path"])
    height = 428 if name.startswith("home-") else 400
    width = 640 if name.startswith("home-") else 600
    return f'''<div class="page-heading">
  <div class="page-heading-copy">{h}{lead}</div>
  <figure class="page-heading-photo">
    <img src="/assets/photos/{name}.webp" width="{width}" height="{height}" style="max-width:100%;height:auto" alt="" decoding="async">
  </figure>
</div>'''

def wrap(m,body):
    crumbs=[("ホーム","/")]+m["crumbs"]
    bc_html=" › ".join(f'<a href="{u}">{n}</a>' for n,u in crumbs[:-1])+(" › " if len(crumbs)>1 else "")+crumbs[-1][0]
    bc_ld={"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":i+1,"name":n,"item":BASE+u} for i,(n,u) in enumerate(crumbs)]}
    page_image=f'{BASE}/assets/photos/{page_photo(m["path"])}.webp'
    art_ld={"@context":"https://schema.org","@type":"Article","headline":m["h1"],"dateModified":m["updated"],"datePublished":m["updated"],"publisher":{"@type":"Organization","name":"車いす修理ナビ"},"mainEntityOfPage":BASE+m["path"]}
    art_ld["image"]=page_image
    return f'''<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="google-site-verification" content="MmM3OGz9LIPxBOmE4jR8GdP4vACP_FrchZwBLT3W0sM" />
<title>{m["title"]}</title>
<meta name="description" content="{m["desc"]}">
{'<meta name="robots" content="noindex">' if m.get("noindex") else ""}
<link rel="canonical" href="{BASE}{m["path"]}">
<meta property="og:type" content="article">
<meta property="og:title" content="{m["title"]}">
<meta property="og:description" content="{m["desc"]}">
<meta property="og:url" content="{BASE}{m["path"]}">
<meta property="og:site_name" content="車いす修理ナビ">
<meta property="og:image" content="{page_image}">
<style>.home-hero-media img{{display:block;width:100%;height:auto;max-height:220px;object-fit:cover}}.home-guide-card img,.page-heading-photo img{{max-width:100%;height:auto}}.page-heading-photo{{max-width:270px}}@media(min-width:700px){{.home-hero-media img{{max-height:320px}}}}</style>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@700;800&display=swap">
<link rel="stylesheet" href="/assets/style.css?v=20261201-rq">
<script src="/assets/ga.js" defer></script>
<script src="/assets/search.js?v=20261201" defer></script>
{'<script src="/assets/finder.js?v=20261201-rq" defer></script>' if m["path"] == "/" else ""}
<script type="application/ld+json">{json.dumps(bc_ld,ensure_ascii=False)}</script>
<script type="application/ld+json">{json.dumps(art_ld,ensure_ascii=False)}</script>
</head>
<body>
<header class="site"><div class="wrap">{BRAND}<a class="head-cta" href="/repair/">地域からさがす</a></div>
<nav class="topnav" aria-label="主なページ"><div class="wrap"><a href="/repair/">地域から探す</a><a href="/repair/tire/">タイヤ交換</a><a href="/repair/puncture/">パンク</a><a href="/repair/brake/">ブレーキ</a><a href="/guide/repair-cost/">修理費用</a><a href="/guide/rental/">レンタル</a></div></nav></header>
<main class="wrap">
{f'<nav class="crumbs" aria-label="パンくず">{bc_html}</nav>' if len(crumbs)>1 else ""}
{HEAD(m)}
{body}
{ENDCTA if not m.get("dock") and m["path"] not in ("/", "/about/", "/partner/", "/repair/") and not m["path"].startswith("/guide/rental") else ""}
</main>
<nav class="wrap sitenav" aria-label="サイト内のページ">
<h2>症状・地域から探す</h2>
<ul>
<li><a href="/repair/">近くの出張修理を地域から探す</a>（<a href="/repair/tokyo/">東京</a>・<a href="/repair/chiba/">千葉</a>・<a href="/repair/kanagawa/">神奈川</a>・<a href="/repair/saitama/">埼玉</a>・<a href="/repair/osaka/">大阪</a>・<a href="/repair/hokkaido/">北海道</a>・<a href="/repair/other-areas/">その他の地域</a>）</li>
<li><a href="/repair/puncture/">パンク修理</a> ／ <a href="/repair/tire/">タイヤ交換・ノーパンク</a> ／ <a href="/repair/caster/">キャスター（前輪）</a> ／ <a href="/repair/brake/">ブレーキ</a> ／ <a href="/repair/electric/">電動車いす</a></li>
<li><a href="/guide/broken-wheelchair/">どこに頼む？</a> ／ <a href="/guide/repair-cost/">修理費用</a> ／ <a href="/guide/maintenance/">点検・メンテナンス</a> ／ <a href="/guide/hosogu-repair/">補装具の修理</a> ／ <a href="/guide/bicycle-shop/">自転車屋さん</a> ／ <a href="/guide/rental/">車いすのレンタル</a>（<a href="/guide/rental/free/">無料の貸出</a>・<a href="/guide/rental/travel/">旅行</a>）</li>
</ul>
</nav>
<footer class="site"><div class="wrap">
<p>掲載している事業者の情報は、各社の公式サイトなどで確認した時点のものです。対応可否・料金・来られる日時は、必ず事業者に直接ご確認ください。誤りの訂正は運営までお知らせください。</p>
<p>提携している事業者からは、紹介手数料を受け取ることがあります。提携事業者には「提携事業者（紹介手数料あり）」と表示し、掲載する情報の正確さの基準はすべての事業者で同じです。</p>
{BRAND}
<p><a href="/about/">運営者情報</a> ／ <a href="/privacy/">個人情報の取り扱い</a> ／ <a href="/partner/">修理事業者の方へ（掲載・提携）</a></p>
</div></footer>
{DOCK if m.get("dock") else ""}
</body>
</html>
'''
import re,areas,rentals,finder
PROV=re.compile(r"<!--providers:([a-z_,]+)-->")
RENT=re.compile(r"<!--rentals:([a-z_,]+)-->")
def build():
    root=pathlib.Path(__file__).resolve().parent.parent
    urls=[]
    global SB
    finder.build(root)
    SB=areas.search_box(root)
    FB=finder.form(root)
    for src in sorted((root/"content").rglob("*.html")):
        head,body=src.read_text().split("\n---\n",1)
        m=json.loads(head)
        body=PROV.sub(lambda x: areas.providers_for(root,x.group(1).split(",")),body)
        body=RENT.sub(lambda x: rentals.rentals_for(root,x.group(1).split(",")),body)
        out=root/m["path"].strip("/")/"index.html" if m["path"]!="/" else root/"index.html"
        out.parent.mkdir(parents=True,exist_ok=True)
        out.write_text(wrap(m,body).replace("<!--search-->",SB).replace("<!--finder-->",FB).replace("%%REQUEST_API%%",finder.REQUEST_API))
        if not m.get("noindex"):
            urls.append((m["path"],m["updated"]))
        print("built",out.relative_to(root))
    for m,body in areas.pages(root):
        out=root/m["path"].strip("/")/"index.html"
        out.parent.mkdir(parents=True,exist_ok=True)
        out.write_text(wrap(m,body).replace("<!--search-->",SB))
        urls.append((m["path"],m["updated"]))
        print("built",out.relative_to(root))
    sm=['<?xml version="1.0" encoding="UTF-8"?>','<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    sm+=[f"  <url><loc>{BASE}{u}</loc><lastmod>{d}</lastmod></url>" for u,d in urls]
    sm.append("</urlset>")
    (root/"sitemap.xml").write_text("\n".join(sm)+"\n")

if __name__=="__main__":
    build()
