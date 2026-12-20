import unicodedata

from lfx.custom.custom_component.component import Component
from lfx.io import FloatInput, MessageTextInput, Output
from lfx.schema.data import Data


class BedenDanismani(Component):
    display_name = "Beden Danışmanı"
    description = (
        "Ölçülere göre beden önerir. Müşteri hangi bedeni alması gerektiğini sorduğunda çağrılır. Yetişkinde göğüs/bel "
        "(cm) varsa onu, yoksa boy ve kiloyu kullan; çocukta boy yeterlidir. Bilinmeyen ölçüyü 0 bırak, tahmin etme."
    )
    icon = "ruler"
    name = "BedenDanismani"

    inputs = [
        MessageTextInput(name="kime", display_name="Kime", value="", tool_mode=True, info="kadin, erkek ya da cocuk."),
        MessageTextInput(name="urun_tipi", display_name="Ürün tipi", value="", tool_mode=True,
                         info="Katalogdaki ürün tipi (ör. Kazak, Elbise, Jean, Pantolon)."),
        FloatInput(name="boy_cm", display_name="Boy (cm)", value=0, tool_mode=True, info="Bilinmiyorsa 0."),
        FloatInput(name="kilo_kg", display_name="Kilo (kg)", value=0, tool_mode=True, info="Bilinmiyorsa 0."),
        FloatInput(name="gogus_cm", display_name="Göğüs (cm)", value=0, tool_mode=True, info="Bilinmiyorsa 0."),
        FloatInput(name="bel_cm", display_name="Bel (cm)", value=0, tool_mode=True, info="Bilinmiyorsa 0."),
    ]
    outputs = [Output(name="sonuc", display_name="Sonuç", method="beden_oner")]

    # (beden, üst sınır). Genel beden tablosu; markanın kendi tablosu varsa buradan değiştir.
    GOGUS = {"kadin": [("XS", 82), ("S", 88), ("M", 94), ("L", 102), ("XL", 110)],
             "erkek": [("S", 94), ("M", 102), ("L", 110), ("XL", 118), ("XXL", 126)]}
    BEL = {"kadin": [("26", 66), ("27", 69), ("28", 71), ("29", 74), ("30", 77), ("32", 82)],
           "erkek": [("30", 77), ("31", 80), ("32", 83), ("33", 85), ("34", 88), ("36", 93)]}
    COCUK = [("4-5 Yaş", 110), ("6-7 Yaş", 122), ("8-9 Yaş", 134), ("10-11 Yaş", 146), ("12-13 Yaş", 158)]

    @staticmethod
    def _norm(text) -> str:
        text = str(text or "").replace("İ", "i").replace("I", "i").replace("ı", "i").lower().strip()
        return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))

    @staticmethod
    def _sayi(value) -> float:
        try:
            return max(0.0, float(value or 0))
        except (TypeError, ValueError):
            return 0.0

    @staticmethod
    def _bul(tablo, olcu):
        for i, (beden, ust) in enumerate(tablo):
            if olcu <= ust:
                yakin = tablo[i + 1][0] if ust - olcu <= 1.5 and i + 1 < len(tablo) else None
                return beden, yakin
        return None, None

    def beden_oner(self) -> Data:
        kime, tip = self._norm(self.kime), self._norm(self.urun_tipi)
        boy, kilo = self._sayi(self.boy_cm), self._sayi(self.kilo_kg)
        gogus, bel = self._sayi(self.gogus_cm), self._sayi(self.bel_cm)
        if 0 < boy < 2.5:  # 1.75 gibi metre girilmişse
            boy *= 100
        alt_giyim = any(t in tip for t in ("jean", "pantolon"))

        if tip in ("ayakkabi", "canta"):
            return Data(data={"sonuc": "Bu araç ayakkabı ve çanta için beden önermez; müşteri her zamanki numarasını seçsin."})
        if kime.startswith(("cocuk", "kiz", "erkek cocuk")):
            if not boy:
                return Data(data={"eksik_bilgi": "Çocuğun boyu (cm)"})
            beden, yakin = self._bul(self.COCUK, boy)
            return self._cevap(beden, yakin, "çocuğun boyu")
        if kime not in self.GOGUS:
            return Data(data={"eksik_bilgi": "Ürün kimin için: kadın, erkek ya da çocuk"})

        if alt_giyim and bel:
            return self._cevap(*self._bul(self.BEL[kime], bel), "bel ölçüsü")
        if not alt_giyim and gogus:
            return self._cevap(*self._bul(self.GOGUS[kime], gogus), "göğüs ölçüsü")
        if not (boy and kilo):
            return Data(data={"eksik_bilgi": ("Bel" if alt_giyim else "Göğüs") + " ölçüsü ya da boy ve kilo"})
        if not (130 <= boy <= 220 and 35 <= kilo <= 200):
            return Data(data={"eksik_bilgi": "Boy (cm) ve kilo (kg) değerleri olağan dışı, müşteriden teyit iste"})

        # Boy-kilodan kaba ölçü tahmini.
        vki = kilo / (boy / 100) ** 2
        if alt_giyim:
            olcu = (vki - 22) * 2.5 + (72 if kime == "kadin" else 80) + (boy - (165 if kime == "kadin" else 177)) * 0.15
            return self._cevap(*self._bul(self.BEL[kime], olcu), "boy ve kilo (kaba tahmin)")
        olcu = (vki - 22) * 2.4 + (89 if kime == "kadin" else 98) + (boy - (165 if kime == "kadin" else 177)) * 0.2
        return self._cevap(*self._bul(self.GOGUS[kime], olcu), "boy ve kilo (kaba tahmin)")

    def _cevap(self, beden, yakin, dayanak) -> Data:
        if not beden:
            return Data(data={"sonuc": "Ölçüler mağazadaki beden aralığının üzerinde, uygun beden yok.", "dayanak": dayanak})
        veri = {"onerilen_beden": beden, "dayanak": dayanak,
                "uyari": "Genel beden tablosuna göre öneridir, ürünün kalıbına göre değişebilir. Stok için ürün kataloğuna bak."}
        if yakin:
            veri["rahat_isterse"] = yakin
        self.status = beden
        return Data(data=veri)
