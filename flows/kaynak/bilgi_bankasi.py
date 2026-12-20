from copy import deepcopy

from lfx.components.files_and_knowledge.retrieval import KnowledgeBaseComponent
from lfx.io import Output
from lfx.schema.data import Data


def _girdiler():
    """Langflow'un Knowledge alanları; modele yalnızca arama metni bırakılır."""
    sonuc = []
    for girdi in deepcopy(KnowledgeBaseComponent.inputs):
        if getattr(girdi, "tool_mode", False) and girdi.name != "search_query":
            girdi.tool_mode = False
        if girdi.name == "mode":
            girdi.value, girdi.show = "Retrieve", False
        elif girdi.name == "knowledge_base":
            girdi.display_name, girdi.value = "Bilgi bankası", "modaplus_bilgi"
            girdi.info = "Langflow'un Knowledge sayfasında oluşturduğun bilgi bankası. Listede yoksa yenile düğmesine bas."
        elif girdi.name == "search_query":
            girdi.display_name = "Soru"
            girdi.info = "Aranacak konu, kısa ve açık bir Türkçe ifadeyle (ör. 'iade süresi ve koşulları')."
        elif girdi.name == "top_k":
            girdi.display_name, girdi.value, girdi.advanced = "Getirilecek parça", 4, True
        elif girdi.name == "include_metadata":
            girdi.advanced = True
        sonuc.append(girdi)
    return sonuc


class BilgiBankasi(KnowledgeBaseComponent):
    display_name = "Bilgi Bankası"
    description = (
        "Mağaza belgelerinde arar: teslimat, kargo ücreti, iade ve iptal koşulları, ödeme, taksit, yıkama, çalışma saatleri. "
        "Genel mağaza kurallarıyla ilgili her soruda cevaptan önce çağrılır."
    )
    icon = "book-open"
    name = "BilgiBankasi"
    legacy = False
    replacement = None

    inputs = _girdiler()
    outputs = [Output(name="sonuc", display_name="Sonuç", method="bilgi_bankasi_ara")]

    def update_outputs(self, frontend_node: dict, field_name: str, field_value) -> dict:  # noqa: ARG002
        return frontend_node

    def _apply_mode_visibility(self, build_config, field_name=None, field_value=None):  # noqa: ARG002
        sonuc = super()._apply_mode_visibility(build_config, "mode", "Retrieve")
        sonuc["mode"]["show"] = False  # bu araç yalnızca okur; belge yükleme Knowledge sayfasından yapılır
        return sonuc

    async def _additional_model_provider_policy_ids(self, purpose, parameters=None) -> tuple[str, ...]:
        # Bilgi bankası henüz oluşturulmadıysa embedding sağlayıcısı da yoktur; bot yine de çalışabilsin.
        # Oluşturulmuşsa Langflow'un sağlayıcı kontrolü aynen uygulanır.
        degerler = parameters or getattr(self, "_parameters", None) or {}
        ad = degerler.get("knowledge_base", getattr(self, "knowledge_base", None))
        if isinstance(ad, str) and ad.strip() and not await self._get_kb_metadata(ad.strip()):
            return ()
        return await super()._additional_model_provider_policy_ids(purpose, parameters)

    async def bilgi_bankasi_ara(self) -> Data:
        if not str(self.search_query or "").strip():
            return Data(data={"eksik_bilgi": "Aranacak konu"})
        if not self.knowledge_base or not await self._get_kb_metadata():
            self.status = "Bilgi bankası bulunamadı"
            return Data(data={"ulasilamadi": "Bilgi bankası henüz kurulmamış. Tahminle cevap verme."})
        try:
            tablo = await self.retrieve_data()
        except Exception as e:  # noqa: BLE001 - teknik hata müşteriye yansımasın, Langflow logunda kalsın
            self.log(str(e), name="Bilgi bankası hatası")
            self.status = f"Hata: {e}"
            return Data(data={"ulasilamadi": "Bilgi bankasına şu an ulaşılamıyor. Tahminle cevap verme."})
        parcalar = [str(satir.get("content", "")) for satir in tablo.to_dict(orient="records")]
        self.status = f"{len(parcalar)} parça"
        return Data(data={"parcalar": parcalar} if parcalar else {"bulunamadi": "Belgelerde bu konu yok."})
