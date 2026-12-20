import json
import unicodedata

from lfx.custom.custom_component.component import Component
from lfx.io import BoolInput, FloatInput, IntInput, MessageTextInput, MultilineInput, Output
from lfx.schema.data import Data


class UrunKatalogu(Component):
    display_name = "Ürün Kataloğu"
    description = (
        "modaplus mağazasının ürün kataloğunda arama yapar; ad, kod, fiyat, renk, beden ve stok bilgisini döner. "
        "Ürün önermeden, fiyat ya da beden söylemeden önce mutlaka bu araç çağrılır. Tüm alanlar isteğe bağlıdır."
    )
    icon = "shopping-bag"
    name = "UrunKatalogu"

    inputs = [
        MessageTextInput(
            name="arama", display_name="Arama", value="", tool_mode=True,
            info="Ürün adında aranacak 1-2 kelime (ör. 'boğazlı', 'ekose', 'blazer'). Tip, renk ve fiyatı buraya yazma.",
        ),
        MessageTextInput(
            name="kategori", display_name="Kategori", value="", tool_mode=True,
            info="kadin, erkek, cocuk ya da aksesuar (çanta, ayakkabı, saat, gözlük, kemer, takı vb.). Kız/erkek çocuk için cocuk seç, 'kız' ya da 'erkek çocuk' kelimesini arama alanına yaz.",
        ),
        MessageTextInput(
            name="tip", display_name="Ürün tipi", value="", tool_mode=True,
            info="Virgülle birden çok olabilir: Elbise, Ceket & Yelek, Mont & Ceket, Bluz, Gömlek, Kazak, Sweatshirt, Tişört, Tunik, Jean, Pantolon, Şort, Eşofman Altı, Etek, Çanta, Sırt Çantası, Ayakkabı, Cüzdan, Saat, Güneş Gözlüğü, Kemer, Şal & Fular, Takı, Şapka.",
        ),
        MessageTextInput(
            name="renk", display_name="Renk", value="", tool_mode=True,
            info="Türkçe renk adı, virgülle birden çok olabilir (ör. 'Siyah, Antrasit').",
        ),
        MessageTextInput(
            name="beden", display_name="Beden", value="", tool_mode=True,
            info="Tek beden (ör. M, 38, 32, 6-7 Yaş). Sadece bu bedeni stokta olan ürünler döner.",
        ),
        FloatInput(name="min_fiyat", display_name="En düşük fiyat", value=0, tool_mode=True, info="TL. Sınır yoksa 0."),
        FloatInput(name="max_fiyat", display_name="En yüksek fiyat", value=0, tool_mode=True, info="TL. Sınır yoksa 0."),
        BoolInput(
            name="sadece_indirimli", display_name="Sadece indirimli", value=False, tool_mode=True,
            info="Yalnızca indirimdeki ürünler isteniyorsa true.",
        ),
        MessageTextInput(
            name="siralama", display_name="Sıralama", value="", tool_mode=True,
            info="ucuz (artan fiyat), pahali (azalan fiyat), indirim (en yüksek indirim) ya da boş.",
        ),
        MessageTextInput(
            name="urun_kodu", display_name="Ürün kodu", value="", tool_mode=True,
            info="Belirli ürünlerin ayrıntısı için kod (ör. MP57061), virgülle birden çok olabilir. Doluysa diğer alanlar yok sayılır.",
        ),
        IntInput(name="limit", display_name="En fazla sonuç", value=8, advanced=True, info="Bir aramada dönen ürün sayısı."),
        MultilineInput(
            name="katalog", display_name="Katalog (products.json)", value="[]", advanced=True,
            info="Sitedeki products.json dosyasının içeriği. Ürünler değişirse yeni içeriği buraya yapıştır.",
        ),
    ]

    outputs = [Output(name="sonuc", display_name="Sonuç", method="urun_ara")]

    @staticmethod
    def _norm(text) -> str:
        text = str(text or "").replace("İ", "i").replace("I", "i").replace("ı", "i").lower()
        return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c)).strip()

    def _liste(self, text) -> list[str]:
        return [p for p in (self._norm(x) for x in str(text or "").split(",")) if p]

    @staticmethod
    def _sayi(value) -> float:
        try:
            return float(value or 0)
        except (TypeError, ValueError):
            return 0.0

    def _tip_uyar(self, p: dict, tipler: list[str]) -> bool:
        # Kelime başından karşılaştır: "sort" (şort), "tisort" (tişört) içinde de geçiyor.
        tip = f" {self._norm(p['type'])}"
        return any(f" {t}" in tip or tip in f" {t}" for t in tipler)

    def _kategori_uyar(self, p: dict, kategori: str, tipler: list[str]) -> bool:
        if not kategori:
            return True
        if p["category"] == kategori:
            return True
        # Ayakkabı ve aksesuarlar 'aksesuar' altında; erkek modellerin adı 'Erkek', ortak modellerin adı 'Unisex' ile başlar.
        if p["category"] == "aksesuar" and self._tip_uyar(p, tipler):
            ad = self._norm(p["name"])
            if ad.startswith("unisex"):
                return kategori in ("kadin", "erkek")
            return kategori == ("erkek" if ad.startswith("erkek") else "kadin")
        return False

    def _ozet(self, p: dict) -> dict:
        ozet = {
            "kod": p["code"],
            "ad": p["name"],
            "kategori": p["category"],
            "tip": p["type"],
            "renk": p["color"],
            "fiyat_tl": p["price"],
            "stoktaki_bedenler": [s for s in p["sizes"] if s not in p["soldOut"]],
            "tukenen_bedenler": p["soldOut"],
        }
        if p.get("oldPrice"):
            ozet["eski_fiyat_tl"] = p["oldPrice"]
            ozet["indirim_yuzdesi"] = round((1 - p["price"] / p["oldPrice"]) * 100)
        return ozet

    def urun_ara(self) -> Data:
        urunler = json.loads(self.katalog or "[]")

        kodlar = self._liste(self.urun_kodu)
        if kodlar:
            bulunan = [p for p in urunler if self._norm(p["code"]) in kodlar]
            return self._cevap(bulunan, "" if bulunan else "Bu kodla ürün yok.")

        kategori = self._norm(self.kategori)
        tipler, renkler, beden = self._liste(self.tip), self._liste(self.renk), self._norm(self.beden)
        alt, ust = self._sayi(self.min_fiyat), self._sayi(self.max_fiyat)
        kelimeler = self._norm(self.arama).split()

        kapsam = [p for p in urunler if self._kategori_uyar(p, kategori, tipler)]
        filtreler = {
            "ürün tipi": lambda p: not tipler or self._tip_uyar(p, tipler),
            "arama kelimesi": lambda p: all(k in self._norm(f"{p['name']} {p['type']} {p['color']}") for k in kelimeler),
            "renk": lambda p: not renkler or self._norm(p["color"]) in renkler,
            "beden": lambda p: not beden or beden in [self._norm(s) for s in p["sizes"] if s not in p["soldOut"]],
            "fiyat": lambda p: p["price"] >= alt and (not ust or p["price"] <= ust),
            "indirim": lambda p: not self.sadece_indirimli or bool(p.get("oldPrice")),
        }
        sonuc = [p for p in kapsam if all(f(p) for f in filtreler.values())]
        if sonuc:
            return self._cevap(self._sirala(sonuc))

        # Tam eşleşme yoksa hangi koşul gevşetilince ürün çıktığını söyle.
        for ad in ("renk", "arama kelimesi", "beden", "fiyat", "indirim"):
            yakin = [p for p in kapsam if all(f(p) for k, f in filtreler.items() if k != ad)]
            if yakin:
                if ad == "fiyat":
                    yakin.sort(key=lambda p: abs(p["price"] - (ust or alt)))
                else:
                    yakin = self._sirala(yakin)
                return self._cevap(yakin, f"TAM EŞLEŞME YOK. Bu ürünler '{ad}' koşuluna uymuyor; müşteriye bunu açıkça söyle.")
        tip_listesi = sorted({p["type"] for p in (kapsam or urunler)})
        return self._cevap([], f"Eşleşen ürün yok. Bu kapsamdaki ürün tipleri: {', '.join(tip_listesi)}.")

    def _sirala(self, liste: list[dict]) -> list[dict]:
        s = self._norm(self.siralama)
        if s.startswith("ucuz"):
            return sorted(liste, key=lambda p: p["price"])
        if s.startswith("pahali"):
            return sorted(liste, key=lambda p: -p["price"])
        if s.startswith("indirim"):
            return sorted(liste, key=lambda p: p["price"] / p["oldPrice"] if p.get("oldPrice") else 1)
        return liste

    def _cevap(self, liste: list[dict], not_: str = "") -> Data:
        gosterilen = liste[: max(1, int(self.limit or 8))]
        veri = {"toplam": len(liste), "gosterilen": len(gosterilen), "urunler": [self._ozet(p) for p in gosterilen]}
        if not_:
            veri["not"] = not_
        self.status = f"{len(liste)} ürün"
        return Data(data=veri)
