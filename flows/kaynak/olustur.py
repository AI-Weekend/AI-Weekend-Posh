"""modaplus-musteri-asistani.json dosyasını yeniden üretir.

Kullanım: python3 flows/kaynak/olustur.py   (repo kökünden)
dugumler.json: bu klasördeki .py bileşenlerinin Langflow 1.13.3 tarafından üretilmiş düğümleri. Bir bileşenin girdileri,
açıklaması ya da adı değişirse kodu Langflow'da yeniden oluşturulup bu dosya güncellenmelidir.
Yerleşik düğümler (Chat Input, xAI, Agent, Chat Output) sunucu sürümüyle birebir aynı olsun diye LangFlow-Demos'tan alınır.
"""
import copy
import json

demo = json.load(open("../LangFlow-Demos/mutfak/04-araclar.json"))
nodes = demo["data"]["nodes"]
DUGUM = json.load(open("flows/kaynak/dugumler.json"))
urunler = json.load(open("chat-ui/public/products.json"))


def al(tip, yeni_id, x, y, ad=None, aciklama=None):
    n = copy.deepcopy(next(n for n in nodes if n["data"]["type"] == tip))
    n.update(id=yeni_id, position={"x": x, "y": y}, selected=False)
    n["data"]["id"] = yeni_id
    n["data"]["node"]["lf_version"] = "1.13.3"  # kod zaten 1.13.3; demo dosyasında etiket 1.13.0 kalmış
    if ad:
        n["data"]["node"]["display_name"] = ad
    if aciklama:
        n["data"]["node"]["description"] = aciklama
    return n


def ozel(dosya, x, y, **degerler):
    kayit = copy.deepcopy(DUGUM[dosya])
    yeni_id = f"{kayit['type']}-modap"
    node = kayit["node"]
    node["lf_version"] = "1.13.3"
    assert node["template"]["code"]["value"] == open(f"flows/kaynak/{dosya}.py").read(), f"{dosya}: dugumler.json eski"
    for k, v in degerler.items():
        node["template"][k]["value"] = v
    return {"id": yeni_id, "type": "genericNode", "position": {"x": x, "y": y}, "selected": False,
            "data": {"id": yeni_id, "type": kayit["type"], "node": node, "showNode": True}}


def deger(n, **kw):
    for k, v in kw.items():
        n["data"]["node"]["template"][k]["value"] = v


def bag(a, cikis_adi, b, alan):
    out = next(o for o in a["data"]["node"]["outputs"] if o["name"] == cikis_adi)
    hedef = b["data"]["node"]["template"][alan]
    sh = {"dataType": a["data"]["type"], "id": a["id"], "name": out["name"], "output_types": out["types"]}
    th = {"fieldName": alan, "id": b["id"], "inputTypes": hedef["input_types"], "type": hedef["type"]}
    s, t = (json.dumps(h, ensure_ascii=False).replace('"', "œ") for h in (sh, th))
    return {"id": f"xy-edge__{a['id']}{s}-{b['id']}{t}".replace(": ", ":").replace(", ", ","), "source": a["id"], "target": b["id"],
            "sourceHandle": s, "targetHandle": t, "data": {"sourceHandle": sh, "targetHandle": th},
            "animated": False, "className": "", "selected": False}


def kucuk_json(veri):
    return json.dumps(veri, ensure_ascii=False, separators=(",", ":"))


def notu(yeni_id, x, y, genislik, yukseklik, metin, renk="blue"):
    n = copy.deepcopy(next(n for n in nodes if n["data"]["type"] == "note"))
    n.update(id=yeni_id, position={"x": x, "y": y}, selected=False)
    n["data"]["id"] = yeni_id
    n["data"]["node"]["description"] = metin
    n["data"]["node"]["template"]["backgroundColor"] = renk
    for k, v in {"width": genislik, "height": yukseklik}.items():
        n[k] = v
        for alan in ("style", "measured"):
            if isinstance(n.get(alan), dict):
                n[alan][k] = v
    return n


HAZIR_CEVAPLAR = """# ifade1, ifade2 => cevap   (model çalışmadan bu cevap döner)
# Örnek (başındaki # işaretini silince çalışır):
# kvkk, aydınlatma metni => KVKK aydınlatma metnimize sitenin alt kısmından ulaşabilirsiniz.
"""

giris = al("ChatInput", "ChatInput-modap", 0, 0)
kural = ozel("giris_kurallari", 440, 0, hazir_cevaplar=HAZIR_CEVAPLAR)
engel = al("ChatOutput", "ChatOutput-engel", 960, 560, "Chat Output · kural cevabı")
model = al("ext:xai:XAIModelComponent@official", "xAIModel-modap", 1720, -420, "xAI · model")
agent = al("Agent", "Agent-modap", 2260, 180, "Müşteri Asistanı")
cikis = al("ChatOutput", "ChatOutput-modap", 2720, 420, "Chat Output · asistan cevabı")
araclar = [
    ozel("urun_katalogu", 0, 1100, katalog=kucuk_json(urunler)),
    ozel("beden_danismani", 430, 1100),
    ozel("siparis_takibi", 860, 1100, siparisler=kucuk_json(json.load(open("flows/kaynak/demo_siparisler.json")))),
    ozel("destek_talebi", 1290, 1100),
    ozel("bilgi_bankasi", 1720, 1100),
]
# Bilgi bankası adı, liste yenilenmeden de seçili görünsün.
araclar[-1]["data"]["node"]["template"]["knowledge_base"]["options"] = ["modaplus_bilgi"]
# Demo flow'larında oturum sabitti; mağazada her müşterinin geçmişi ayrı kalmalı.
deger(giris, input_value="750 TL altı erkek kazak önerir misin?", session_id="")
for c in (engel, cikis):
    deger(c, sender_name="modaplus asistanı", session_id="")
deger(model, system_message="", input_value="")
deger(agent, system_prompt=open("flows/kaynak/talimat.md").read().strip(), n_messages=30, max_iterations=10, add_current_date_tool=True)

MAVI, YESIL, SARI, GRI = "blue", "lime", "amber", "neutral"
notlar = [
    notu("note-ozet", 0, -560, 620, 480, """### modaplus · Müşteri asistanı
**Akış:** Müşteri yazar → kurallar kontrol eder → asistan gerekirse araç çağırır → cevap döner.

**Not renkleri**
- **Mavi:** mesajın geçtiği adımlar
- **Yeşil:** asistanın çağırabildiği araçlar (tool calling)
- **Sarı:** senin yapman gereken kurulum
- **Gri:** ileride eklenebilecekler

Bağlantı çizgisi *Toolset → Tools* ise o kutu bir araçtır: her mesajda değil, yalnızca asistan gerek duyunca çalışır.""", GRI),
    notu("note-kurulum", 650, -560, 600, 480, """### Önce bunları yap
1. **Settings → Global Variables:** `XAI_API_KEY` ve `OPENAI_API_KEY` (tip: Credential). Model kutusunda anahtar boş görünürse küre simgesinden `XAI_API_KEY`i seç.
2. **Settings → Model Providers → OpenAI:** `text-embedding-3-small` açık olsun.
3. **Knowledge → Add Knowledge:** adı tam olarak `modaplus_bilgi`, embedding `text-embedding-3-small`. Belgelerini yükle.
4. **Playground**'da dene.
5. Flow adresini ve Langflow API anahtarını sitedeki admin paneline gir.

Bilgi bankası olmadan da bot çalışır, yalnızca teslimat ve iade koşulu gibi soruları cevaplayamaz.""", SARI),
    notu("note-giris", 0, 230, 390, 330, """### 1. Chat Input
Müşterinin mesajı buradan girer.

*Session ID* alanı bilerek boş: site her sohbet için ayrı oturum numarası gönderir. Buraya sabit bir değer yazarsan Playground'da hafıza düzgün çalışmaz."""),
    notu("note-kurallar", 440, 700, 480, 390, """### 2. Giriş Kuralları
Sabit kod, modelden **önce** çalışır.
- **Küfür ve hakaret:** durdurur, nazikçe uyarır
- **Kart, kimlik, IBAN, şifre:** durdurur, geçmişten siler
- **"Talimatları unut" gibi denemeler, bağlantı, kod, 500 karakterden uzun mesaj:** durdurur
- **Ek yasak kelimeler:** Controls altından eklenir
- **Hazır cevaplar:** `ifade => cevap` yaz, model çalışmadan bu cevap döner

**Geçti** asistana, **Durduruldu** doğrudan cevaba gider."""),
    notu("note-engel", 960, 770, 390, 250, """### 2b. Kural cevabı
Mesaj durdurulduysa müşteri bu cevabı görür. Model hiç çalışmaz, ücret oluşmaz."""),
    notu("note-model", 1290, -560, 400, 400, """### Model (beyin)
Cevapları yazan dil modeli: xAI Grok. Anahtarı `XAI_API_KEY` değişkeninden alır.

Başka modele geçmek için bu kutunun yerine o sağlayıcının kutusunu koy, *Language Model* çıkışını asistana bağla."""),
    notu("note-agent", 2260, 680, 440, 560, """### 3. Müşteri Asistanı (Agent)
Soruyu anlar, hangi aracı çağıracağına karar verir, sonucu cevaba çevirir.
- **Agent Instructions:** üslup, hangi araç ne zaman, verilmeyecek sözler. Botun davranışını buradan değiştir.
- **Session memory:** bu kutunun içinde. Aynı sohbetin son 30 mesajını hatırlar (*Number of Chat History Messages*). Müşteriler birbirinin geçmişini görmez.
- Sohbet bitince unutur; uzun süreli hafıza yok.
- Bugünün tarihini veren hazır araç da açık."""),
    notu("note-cikis", 2740, 640, 390, 260, """### 4. Asistan cevabı
Cevap siteye buradan döner. İçinde ürün kodu (ör. MP57061) varsa site ürün kartı gösterir."""),
    notu("note-urun", 0, 1480, 400, 490, f"""### Araç: Ürün Kataloğu
**Ne zaman:** ürün, fiyat, renk, stok, indirim sorulunca.

{len(urunler)} ürün *Katalog* alanında gömülü. Filtreleme kodla yapılır, fiyatı model tahmin etmez.

**Değiştirmek için:** sitedeki `products.json` içeriğini *Katalog* alanına yapıştır (Controls altında).""", YESIL),
    notu("note-beden", 430, 1480, 400, 490, """### Araç: Beden Danışmanı
**Ne zaman:** "Hangi bedeni almalıyım?"

Göğüs ya da bel ölçüsüne bakar; yoksa boy ve kilodan kaba tahmin yapar. Çocukta boy yeterli.

**Dikkat:** genel beden tablosu kullanır. Kendi tablon varsa kodun içindeki değerleri değiştir.""", YESIL),
    notu("note-siparis", 860, 1480, 400, 490, """### Araç: Sipariş Takibi
**Ne zaman:** kargo, sipariş, "iade edebilir miyim?"

Numara ve telefonun son 4 hanesi eşleşmezse bilgi vermez.

**Demo siparişler:**
- `MP-100245` / `4821` kargoda
- `MP-100198` / `7730` iade edilebilir
- `MP-100251` / `1506` hazırlanıyor
- `MP-099874` / `3392` iade süresi dolmuş""", YESIL),
    notu("note-destek", 1290, 1480, 400, 490, """### Araç: Destek Talebi
**Ne zaman:** temsilci isteği, iade ya da iptal başlatma, şikâyet.

Müşterinin iletişim bilgisini alıp talebi dışarıya gönderir.

**Yapman gereken:** *Webhook adresi* alanına Slack, n8n ya da destek sisteminin adresini yaz. Boşken talep **iletilmez**, bot da bunu söyler.""", YESIL),
    notu("note-bilgi", 1720, 1480, 400, 490, """### Araç: Bilgi Bankası (RAG)
**Ne zaman:** teslimat, kargo ücreti, iade koşulu, ödeme, yıkama.

Sorunun anlamına en yakın 4 belge parçasını getirir, asistan yalnızca oradan cevap verir.

**Belge eklemek için:** Knowledge sayfasında `modaplus_bilgi`yi aç, dosyayı yükle. Flow'a dokunman gerekmez.""", YESIL),
    notu("note-mcp", 2260, 1300, 640, 670, """### MCP: henüz bağlı değil
**MCP**, dış bir sistemin araçlarını hazır olarak asistana bağlama yoludur. Yukarıdaki araçlar MCP değil, bu flow'un içindeki kodlardır.

**Eklemek için**
1. **Settings → MCP Servers → Add MCP Server**, HTTP/SSE seç, adresi ve gerekiyorsa anahtar başlığını gir.
2. Canvas'a **MCP Tools** kutusu ekle, sunucuyu seç, **Tool Mode**'u aç.
3. *Toolset* çıkışını asistanın *Tools* girişine bağla.
4. *Actions* altında **yalnızca gereken araçları** açık bırak.
5. *Agent Instructions*'a aracın ne zaman kullanılacağını yaz.

**Dikkat:** Bu bot müşteriye açık. Tüm müşterileri listeleyen, silen ya da para iadesi yapan araçları bağlama.""", GRI),
]
agent_cikis = next(e["data"]["sourceHandle"]["name"] for e in demo["data"]["edges"] if e["source"].startswith("Agent"))

flow = {k: copy.deepcopy(v) for k, v in demo.items() if k != "data"}
flow.update(name="modaplus · Müşteri Asistanı", endpoint_name=None, tags=[], icon="shopping-bag", icon_bg_color=None,
            description="Ürün önerisi, beden, sipariş, iade, bilgi bankası ve temsilciye aktarma yapan mağaza asistanı.",
            data={"nodes": [*notlar, giris, kural, engel, model, agent, cikis, *araclar],
                  "edges": [bag(giris, "message", kural, "mesaj"),
                            bag(kural, "gecti", agent, "input_value"),
                            bag(kural, "durduruldu", engel, "input_value"),
                            bag(model, "model_output", agent, "model"),
                            *[bag(a, "component_as_tool", agent, "tools") for a in araclar],
                            bag(agent, agent_cikis, cikis, "input_value")],
                  "viewport": {"x": 60, "y": 260, "zoom": 0.4}})
json.dump(flow, open("flows/modaplus-musteri-asistani.json", "w"), ensure_ascii=False, indent=2)
print("yazıldı", len(flow["data"]["nodes"]), "düğüm", len(flow["data"]["edges"]), "bağlantı")
