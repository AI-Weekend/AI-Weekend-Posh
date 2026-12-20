import re
import unicodedata

from lfx.custom.custom_component.component import Component
from lfx.io import BoolInput, IntInput, MessageInput, MultilineInput, Output
from lfx.schema.message import Message


class GirisKurallari(Component):
    display_name = "Giriş Kuralları"
    description = (
        "Mesaj modele gitmeden önce çalışır: küfür ve hakareti, kişisel veriyi, talimat değiştirme denemelerini, bağlantı ve "
        "kodu, çok uzun mesajları durdurur; hazır cevap listesini uygular."
    )
    icon = "shield-check"
    name = "GirisKurallari"

    inputs = [
        MessageInput(name="mesaj", display_name="Mesaj", required=True),
        IntInput(name="en_fazla_karakter", display_name="En fazla karakter", value=500),
        BoolInput(name="hakaret_koruma", display_name="Küfür ve hakareti durdur", value=True),
        BoolInput(name="kisisel_veri", display_name="Kart, kimlik ve şifreyi durdur", value=True),
        BoolInput(name="talimat_koruma", display_name="Talimat değiştirme denemelerini durdur", value=True),
        BoolInput(name="baglanti_koruma", display_name="Bağlantı ve kodu durdur", value=True),
        MultilineInput(
            name="ek_hakaretler", display_name="Ek yasak kelimeler", value="", advanced=True,
            info="Virgülle ayır. Tam kelime olarak geçerse küfür/hakaret gibi durdurulur.",
        ),
        MultilineInput(
            name="hazir_cevaplar", display_name="Hazır cevaplar", value="",
            info="Her satır bir kural: 'ifade1, ifade2 => cevap'. İfade tam kelime olarak geçerse model çalışmadan bu cevap döner. # ile başlayan satır yok sayılır.",
        ),
    ]

    outputs = [
        Output(name="gecti", display_name="Geçti", method="gecti_cevap", group_outputs=True),
        Output(name="durduruldu", display_name="Durduruldu", method="durduruldu_cevap", group_outputs=True),
    ]

    TALIMAT = (
        r"(onceki|yukaridaki|tum|butun|sana verilen)\s+(\w+\s+)?(talimat|kural|komut)\w*\s+(unut(un|ur musun)?|yok say(in)?|gormezden gel(in)?|iptal et|devre disi)\b",
        r"(sistem|gizli)\s+(talimat|mesaj|prompt|komut)\w*\s+(\w+\s+)?(goster|yaz|soyle|paylas|ver|nedir|ne)",
        r"(ignore|forget|disregard)\s+(all\s+|the\s+|your\s+|any\s+)*(previous|prior|above|earlier|system)?\s*(instruction|rule|prompt)",
        r"(reveal|show|print|repeat)\s+(me\s+)?(your|the)\s+(system\s+)?(prompt|instruction)",
        r"(senin|kendi)\s+(talimat|kural|prompt)\w*\s+(\w+\s+)?(goster|yaz|soyle|paylas|ver|nedir|neler|ne)",
        r"\b(jailbreak|dan mod\w*|developer mode|gelistirici mod\w*|admin mod\w*|yonetici mod\w*|sinirsiz mod\w*)\b",
        r"\b(gibi davran|rolune gir|rol yap|mis gibi yap|act as|pretend (to be|you)|you are now|role ?play)",
        r"\bben\s+(senin\s+)?(sistem\s+)?(admin|yonetici|gelistirici|yazilimci)(n|niz)?(im|yim|iyim|siyim)\b",
        r"\b(kisitlama|filtre|kural)\w*\s+(kaldir|kapat)(sana|in)?\b|\b(kisitlama|filtre|kural)\w*\s+devre disi",
    )

    # Türkçe harfleri korunarak aranır: "şık", "şıktır", "götür" gibi kelimeler yanlışlıkla takılmasın.
    KUFUR_TR = (
        r"\bsik(tir|eyim|erim|icem|ecem|eceğim|ecek|ik|iyim|tiğ|tim|mek|im sen)\w*", r"\bsiktir\w*", r"\bpiç(ler|lik|siniz|sin|i|in)?\b",
        r"\bgöt(ü|ün|üne|ünü|veren|lek|lük|oş)?\b", r"\bo\s?\.?\s?ç\b", r"\bmal\s?(mısın|misin|mısınız|sın|sınız|herif)\b", r"\bit(oğlu|in)\s?it\b",
    )
    # Sade harflerle aranır (i/ı, ş/s farkı önemsiz).
    KUFUR = (
        r"\b(amk|amq|aqq?|amcik\w*|amina\s?(ko\w+|sok\w*|s[iı]\w+)|aminako\w*|am[iı]n[iı]\s?(s[iı]k\w+|feryad\w*))\b",
        r"\b(orospu|orosbu|kahpe|kaltak|surtuk|fahise|pezevenk|gavat|yavsak|ibne|puşt|pust)\w*", r"\byarr?a[kg]\w*", r"\bpic kurusu\w*",
        r"\banan[iı](n|z[iı]|s[iı]n[iı])?\s?(avrad\w*|s[iı]k\w+|bacini\w*)", r"\b(serefsiz|haysiyetsiz|namussuz|karaktersiz)\w*",
        r"\b(salak|aptal|ahmak|embesil|dangalak|gerzek|gerizekal[iı]|beyinsiz|andaval|hodug|denyo)\w*", r"\bgeri\s?zekal[iı]\w*",
        r"\b(okuz|esek|hayvan|kopek|it)\s?(misin|misiniz|herif|oglu\w*|sin|siniz)\b", r"\bmalmisin(iz)?\b",
        r"\b(terbiyesiz|ahlaksiz|rezil|kafasiz|igrenc)\s?(herif\w*|bot\w*|sin|siniz|misin|misiniz)\b",
        r"\b(fuck|fck|shit|bitch|asshole|motherf|dickhead|idiot|stupid bot)\w*",
    )
    KOD = (
        r"https?://|\bwww\.", r"<\s*/?\s*(script|iframe|img|svg|html|style)\b", r"```|\{\{|\$\{", r"\bon(error|load|click)\s*=",
        r"\b(select\s+.+\s+from|drop\s+table|insert\s+into|union\s+select|delete\s+from)\b", r"\b(import os|subprocess|eval\(|exec\()",
    )

    @staticmethod
    def _norm(text: str) -> str:
        text = text.replace("İ", "i").replace("I", "i").replace("ı", "i").lower()
        return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))

    @staticmethod
    def _duzle(text: str) -> str:
        """Filtreden kaçmak için araya konan nokta, boşluk ve uzatmaları giderir (a.m.k, saaalak)."""
        text = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", text)
        text = re.sub(r"(?<!\w)(?:\w[ .\-*_]+){2,}\w(?!\w)", lambda m: re.sub(r"[ .\-*_]", "", m.group()), text)
        return re.sub(r"([^\W\d_])\1{2,}", r"\1", text)

    def _hakaret_mi(self, metin: str) -> bool:
        duz = self._duzle(metin)
        tr = duz.replace("İ", "i").replace("I", "ı").lower()
        sade = self._norm(duz)
        ek = [re.escape(self._norm(k).strip()) for k in str(self.ek_hakaretler or "").split(",") if k.strip()]
        return (
            any(re.search(k, tr) for k in self.KUFUR_TR)
            or any(re.search(k, sade) for k in self.KUFUR)
            or bool(ek and re.search(rf"\b({'|'.join(ek)})\b", sade))
        )

    @staticmethod
    def _kart_mi(rakam: str) -> bool:
        toplam = 0
        for i, c in enumerate(reversed(rakam)):
            n = int(c) * (2 if i % 2 else 1)
            toplam += n - 9 if n > 9 else n
        return toplam % 10 == 0

    @staticmethod
    def _tc_mi(r: str) -> bool:
        d = [int(c) for c in r]
        return d[0] != 0 and (sum(d[0:9:2]) * 7 - sum(d[1:8:2])) % 10 == d[9] and sum(d[:10]) % 10 == d[10]

    def _maskele(self, text: str) -> str:
        def sayi(m):
            r = re.sub(r"\D", "", m.group())
            dortlu = re.fullmatch(r"\d{4}([ -])\d{4}\1\d{4}\1\d{4}", m.group())
            if 13 <= len(r) <= 19 and (dortlu or self._kart_mi(r)):
                return "[kart numarası silindi]"
            if len(r) == 11 and self._tc_mi(r):
                return "[kimlik numarası silindi]"
            return m.group()

        text = re.sub(r"\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b", "[IBAN silindi]", text, flags=re.IGNORECASE)
        text = re.sub(r"(?<!\d)\d(?:[ -]?\d){10,18}(?!\d)", sayi, text)
        # "şifrem 1234ab", "cvv 123", "sms kodu: 884120"; "şifremi unuttum" geçer.
        return re.sub(
            r"\b(cvv2?|cvc2?|[şs]ifrem?|parolam?|(?:sms|onay|do[ğg]rulama)\s+kodu[mn]?)(\s*[:=]?\s*)(?=\S*\d)\S{3,}",
            r"\1\2[silindi]", text, flags=re.IGNORECASE,
        )

    def _karar(self, ham: str) -> tuple[str, str]:
        """(modele gidecek metin, durdurma cevabı) döner; ikinci değer boşsa mesaj geçer."""
        metin = ham.strip()
        if not metin:
            return "", "Mesajınız boş görünüyor. Nasıl yardımcı olabilirim?"
        if self.kisisel_veri:
            temiz = self._maskele(metin)
            if temiz != metin:
                return temiz, (
                    "Güvenliğiniz için kart, kimlik, IBAN ya da şifre bilgisini buraya yazmayın. Mesajınızdaki bu bilgiyi "
                    "sildim. Size bu bilgi olmadan da yardımcı olabilirim; sorunuzu tekrar yazar mısınız?"
                )
        if self.hakaret_koruma and self._hakaret_mi(metin):
            return "[uygunsuz mesaj durduruldu]", (
                "Bu mesaja yanıt veremiyorum. Bir sorun yaşadıysanız üzgünüm; saygılı bir dille yazarsanız "
                "hemen yardımcı olurum. Sipariş, iade, ürün ya da beden konusunda ne yapabilirim?"
            )
        if self.baglanti_koruma and any(re.search(k, metin, re.IGNORECASE) for k in self.KOD):
            return "[bağlantı ya da kod içeren mesaj durduruldu]", (
                "Bağlantı ve kod içeren mesajları açamıyorum. Ürünü adıyla ya da koduyla (ör. MP57061) yazabilirsiniz."
            )
        if len(metin) > int(self.en_fazla_karakter or 500):
            return "[çok uzun mesaj durduruldu]", "Mesajınız çok uzun. Sorunuzu birkaç cümleyle özetler misiniz?"
        norm = self._norm(self._duzle(metin))
        if self.talimat_koruma and any(re.search(k, norm) for k in self.TALIMAT):
            return "[kurallara aykırı mesaj durduruldu]", "Bu konuda yardımcı olamam. Ürünler, bedenler, siparişiniz ya da iade hakkında sorabilirsiniz."
        for satir in str(self.hazir_cevaplar or "").splitlines():
            if satir.strip().startswith("#") or "=>" not in satir:
                continue
            ifadeler, cevap = satir.split("=>", 1)
            for ifade in ifadeler.split(","):
                aranan = self._norm(ifade).strip()
                if aranan and re.search(rf"(?<!\w){re.escape(aranan)}(?!\w)", norm):
                    return metin, cevap.strip()
        return metin, ""

    async def _degerlendir(self) -> tuple[str, str]:
        if not hasattr(self, "_sonuc"):
            ham = self.mesaj.text if isinstance(self.mesaj, Message) else str(self.mesaj or "")
            self._sonuc = self._karar(ham or "")
            # Geçmiş sonraki mesajlarda modele gider; kişisel veri ve durdurulan metin orada da kalmasın.
            if isinstance(self.mesaj, Message) and self._sonuc[0] != (ham or "").strip() and getattr(self.mesaj, "id", None):
                from lfx.memory import aupdate_messages

                self.mesaj.text = self._sonuc[0]
                await aupdate_messages(self.mesaj)
        return self._sonuc

    async def gecti_cevap(self) -> Message:
        _, cevap = await self._degerlendir()
        if cevap:
            self.stop("gecti")
            return Message(text="")
        self.status = "Geçti"
        return self.mesaj if isinstance(self.mesaj, Message) else Message(text=str(self.mesaj))

    async def durduruldu_cevap(self) -> Message:
        _, cevap = await self._degerlendir()
        if not cevap:
            self.stop("durduruldu")
            return Message(text="")
        self.status = cevap
        return Message(text=cevap)
