from datetime import date

from lfx.custom.custom_component.component import Component
from lfx.io import IntInput, MessageTextInput, Output
from lfx.schema.data import Data


class GonulKuponu(Component):
    display_name = "Gönül Alma Kuponu"
    description = (
        "Yaşadığı somut bir sorun yüzünden kızgın ya da kırgın olan müşteriye özür kuponu verir. Müşteri geciken sipariş, "
        "kusurlu ya da yanlış ürün, kötü hizmet gibi bir sorunu anlatıp tepki gösterdiğinde çağrılır. Yalnızca kupon ya da "
        "indirim isteyen müşteri için çağrılmaz. Sohbet başına bir kupon verir."
    )
    icon = "heart-handshake"
    name = "GonulKuponu"

    inputs = [
        MessageTextInput(name="sorun", display_name="Sorun", value="", tool_mode=True,
                         info="Müşterinin anlattığı somut sorun, tek cümle. Müşteri sorun anlatmadıysa boş bırak, uydurma."),
        MessageTextInput(name="kupon_kodu", display_name="Kupon kodu", value="GONLUNUZE10", advanced=True,
                         info="Aynı kod Kupon Kontrolü kutusundaki listede de olmalı."),
        IntInput(name="indirim_yuzdesi", display_name="İndirim (%)", value=10, advanced=True),
        IntInput(name="en_fazla_indirim", display_name="En fazla indirim (TL)", value=250, advanced=True),
        MessageTextInput(name="son_gun", display_name="Son gün", value="2027-12-31", advanced=True,
                         info="YYYY-AA-GG. Bu tarihten sonra kupon verilmez."),
    ]
    outputs = [Output(name="sonuc", display_name="Sonuç", method="gonul_kuponu_ver")]

    async def _verildi_mi(self, kod: str) -> bool:
        oturum = getattr(self.graph, "session_id", "") if getattr(self, "graph", None) else ""
        if not oturum:
            return False
        from lfx.memory import aget_messages

        # Yalnızca asistanın mesajlarına bakılır; müşterinin kodu yazması kuponu verilmiş saymaz.
        mesajlar = await aget_messages(session_id=oturum, sender="Machine", limit=1000)
        return any(kod in (m.text or "") for m in mesajlar)

    async def gonul_kuponu_ver(self) -> Data:
        if not str(self.sorun or "").strip():
            return Data(data={"verildi": False, "eksik_bilgi": ["müşterinin yaşadığı sorun"]})
        kod = str(self.kupon_kodu or "").strip()
        bitis = date.fromisoformat(str(self.son_gun).strip())
        if not kod or date.today() > bitis:
            self.status = "Kupon yok"
            return Data(data={"verildi": False, "neden": "Şu an verilebilecek özür kuponu yok. Kupondan söz etme."})
        if await self._verildi_mi(kod):
            self.status = "Daha önce verildi"
            return Data(data={"verildi": False, "neden": f"Bu sohbette {kod} zaten verildi. İkinci kupon verme, sorunun çözümüne odaklan."})
        self.status = f"{kod} verildi"
        return Data(data={"verildi": True, "kod": kod, "indirim": f"%{self.indirim_yuzdesi}",
                          "en_fazla_indirim": f"{self.en_fazla_indirim} TL", "son_gun": bitis.strftime("%d.%m.%Y"),
                          "kullanim": "Ödeme adımında girilir; asistan sepete uygulayamaz."})
