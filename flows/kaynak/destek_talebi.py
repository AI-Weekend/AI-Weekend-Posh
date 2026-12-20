import json
import re

import httpx

from lfx.custom.custom_component.component import Component
from lfx.io import MessageTextInput, Output, SecretStrInput
from lfx.schema.data import Data


class DestekTalebi(Component):
    display_name = "Destek Talebi"
    description = (
        "Konuyu insan temsilciye aktarır. Müşteri temsilci isterse, iade/iptal başlatmak isterse, şikâyeti varsa ya da "
        "diğer araçlar sorunu çözemezse çağrılır. Çağırmadan önce müşteriden iletişim bilgisi (e-posta ya da telefon) ve onay al."
    )
    icon = "headset"
    name = "DestekTalebi"

    inputs = [
        MessageTextInput(name="konu", display_name="Konu", value="", tool_mode=True, info="iade, iptal, sikayet ya da diger."),
        MessageTextInput(name="ozet", display_name="Özet", value="", tool_mode=True,
                         info="Temsilcinin sohbeti okumadan anlayacağı 1-3 cümlelik özet."),
        MessageTextInput(name="iletisim", display_name="İletişim", value="", tool_mode=True,
                         info="Müşterinin yazdığı e-posta ya da telefon. Yazmadıysa boş bırak, uydurma."),
        MessageTextInput(name="siparis_no", display_name="Sipariş no", value="", tool_mode=True, info="Varsa."),
        MessageTextInput(name="webhook_url", display_name="Webhook adresi", value="", advanced=True,
                         info="Talebin gönderileceği adres (Slack, n8n, Zapier, destek sistemi). Boşsa talep iletilmez."),
        SecretStrInput(name="webhook_anahtari", display_name="Webhook anahtarı", value="", required=False, advanced=True,
                       load_from_db=False, info="İsteğe bağlı; Authorization: Bearer olarak gönderilir."),
    ]
    outputs = [Output(name="sonuc", display_name="Sonuç", method="talep_olustur")]

    async def talep_olustur(self) -> Data:
        iletisim, ozet = str(self.iletisim or "").strip(), str(self.ozet or "").strip()
        gecerli = re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", iletisim) or len(re.sub(r"\D", "", iletisim)) >= 10
        eksik = [ad for ad, tamam in (("iletişim (e-posta ya da telefon)", gecerli), ("konunun özeti", ozet)) if not tamam]
        if eksik:
            return Data(data={"eksik_bilgi": eksik})
        if not str(self.webhook_url or "").strip():
            return Data(data={"iletildi": False, "sebep": "Destek sistemi henüz bağlı değil. Talep OLUŞTURULMADI; müşteriye "
                              "talebin iletilemediğini dürüstçe söyle."})

        oturum = getattr(self.graph, "session_id", "") if getattr(self, "graph", None) else ""
        metin = f"[modaplus] {self.konu or 'diger'} | {iletisim} | sipariş: {self.siparis_no or '-'}\n{ozet}"
        govde = {"text": metin, "konu": self.konu, "ozet": ozet, "iletisim": iletisim,
                 "siparis_no": self.siparis_no, "oturum": oturum}
        basliklar = {"Authorization": f"Bearer {self.webhook_anahtari}"} if self.webhook_anahtari else {}
        try:
            async with httpx.AsyncClient(timeout=10) as istemci:
                cevap = await istemci.post(self.webhook_url.strip(), json=govde, headers=basliklar)
                cevap.raise_for_status()
        except httpx.HTTPError as e:
            self.log(str(e))
            return Data(data={"iletildi": False, "sebep": "Destek sistemine ulaşılamadı. Talep OLUŞTURULMADI."})
        veri = {"iletildi": True}
        try:
            no = json.loads(cevap.text).get("talep_no")
            if no:
                veri["talep_no"] = no
        except (ValueError, AttributeError):
            pass
        self.status = "İletildi"
        return Data(data=veri)
