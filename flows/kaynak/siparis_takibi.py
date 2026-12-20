import json
import re
from datetime import date, datetime, timedelta

import httpx

from lfx.custom.custom_component.component import Component
from lfx.io import IntInput, MessageTextInput, MultilineInput, Output
from lfx.schema.data import Data


class SiparisTakibi(Component):
    display_name = "Sipariş Takibi"
    description = (
        "Siparişin durumunu, içeriğini, kargo bilgisini ve iade edilip edilemeyeceğini döner. Sipariş, kargo ya da iade "
        "sorusunda çağrılır. Hem sipariş numarası hem de siparişteki telefonun son 4 hanesi gerekir; ikisini de müşteriden iste."
    )
    icon = "truck"
    name = "SiparisTakibi"

    inputs = [
        MessageTextInput(name="siparis_no", display_name="Sipariş no", value="", tool_mode=True, info="Ör. MP-100245."),
        MessageTextInput(name="telefon_son4", display_name="Telefonun son 4 hanesi", value="", tool_mode=True,
                         info="Müşterinin yazdığı 4 rakam. Müşteri yazmadıysa boş bırak, uydurma."),
        IntInput(name="iade_gun", display_name="İade süresi (gün)", value=30, advanced=True,
                 info="Teslimden sonra kaç gün içinde iade edilebilir."),
        MultilineInput(name="siparisler", display_name="Siparişler (JSON)", value="[]", advanced=True,
                       info="Hazır demo siparişler. Listede olmayan numaralar mağaza API'sine sorulur."),
        MessageTextInput(name="magaza_api", display_name="Mağaza adresi", value="https://shop.aiweekend.net", advanced=True,
                         info="Sitede verilen siparişler buradan sorgulanır. Boşsa yalnızca demo siparişlere bakılır."),
    ]
    outputs = [Output(name="sonuc", display_name="Sonuç", method="siparis_sorgula")]

    def _magazadan(self, no: str, son4: str) -> dict | None:
        """Sitede verilen siparişi mağaza API'sinden getirir; eşleşme yoksa None döner."""
        cevap = httpx.post(f"{str(self.magaza_api).strip().rstrip('/')}/api/orders/lookup", json={"id": no, "phone4": son4}, timeout=8)
        if cevap.status_code == 404:
            return None
        cevap.raise_for_status()
        s = cevap.json()
        veri = {"siparis_no": s["id"], "durum": s["status"],
                "siparis_tarihi": datetime.fromtimestamp(s["createdAt"] / 1000).strftime("%d.%m.%Y"),
                "urunler": [{"kod": u["code"], "ad": u["name"], "beden": u["size"], "adet": u["qty"], "fiyat_tl": u["price"]} for u in s["lines"]],
                "toplam_tl": s["total"], "not": "Deneme siparişi: ödeme alınmadı, ürün gönderilmeyecek."}
        if s.get("coupon"):
            veri["kupon"] = s["coupon"]
        return veri

    def siparis_sorgula(self) -> Data:
        no = re.sub(r"\D", "", str(self.siparis_no or ""))
        son4 = re.sub(r"\D", "", str(self.telefon_son4 or ""))
        eksik = [ad for ad, tamam in (("sipariş numarası", no), ("telefonun son 4 hanesi", len(son4) == 4)) if not tamam]
        if eksik:
            return Data(data={"eksik_bilgi": eksik})

        siparis = next((s for s in json.loads(self.siparisler or "[]") if re.sub(r"\D", "", s["no"]) == no), None)
        if not siparis and str(self.magaza_api or "").strip():
            try:
                veri = self._magazadan(no, son4)
            except (httpx.HTTPError, KeyError, ValueError) as e:
                self.log(str(e))
                return Data(data={"hata": "Sipariş sistemine şu an ulaşılamıyor. Mağaza hafta sonları açıktır; daha sonra yeniden denenebilir."})
            if veri:
                self.status = veri["durum"]
                return Data(data=veri)
        # Numara var ama telefon yanlışsa da aynı cevap: başkasının siparişi hakkında ipucu verilmez.
        if not siparis or siparis["telefon_son4"] != son4:
            return Data(data={"bulunamadi": "Bu sipariş numarası ve telefon bilgisiyle eşleşen kayıt yok."})

        def tarih(gun_once):
            return (date.today() - timedelta(days=gun_once)).strftime("%d.%m.%Y")

        veri = {"siparis_no": siparis["no"], "durum": siparis["durum"], "siparis_tarihi": tarih(siparis["siparis_gun_once"]),
                "urunler": siparis["urunler"], "toplam_tl": siparis["toplam"]}
        if siparis.get("kargo"):
            veri["kargo"] = siparis["kargo"]
        if siparis.get("tahmini_teslim_gun") is not None:
            veri["tahmini_teslim"] = tarih(-siparis["tahmini_teslim_gun"])

        teslim = siparis.get("teslim_gun_once")
        if teslim is None:
            veri["iade"] = "Sipariş teslim edilmediği için iade henüz başlatılamaz."
            if siparis["durum"] == "Hazırlanıyor":
                veri["iade"] = "Henüz kargoya verilmedi; iptal için canlı destek talebi açılabilir."
        else:
            veri["teslim_tarihi"] = tarih(teslim)
            kalan = int(self.iade_gun or 30) - teslim
            veri["iade"] = (f"İade edilebilir, son gün {tarih(-kalan)}." if kalan >= 0
                            else f"İade süresi {tarih(-kalan)} tarihinde doldu.")
        self.status = veri["durum"]
        return Data(data=veri)
