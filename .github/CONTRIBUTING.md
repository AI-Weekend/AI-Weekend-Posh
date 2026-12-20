# Özellik ekleme

`main` korumalıdır: doğrudan push hata verir, değişiklikler PR ile girer.

1. Depoyu fork'layın (ya da yazma izniniz varsa dal açın) ve `ozellik/kisa-ad` adında bir dal oluşturun.
2. `cd chat-ui && npm install && npm run dev` ile deneyin. Site ve API aynı adreste çalışır, yerel siparişler bellekte tutulur.
3. `npm test` komutunu hem `chat-ui` hem `api` klasöründe çalıştırın.
4. PR açın. Testler ve derleme kendiliğinden çalışır; `kontrol` geçmeden ve onay almadan birleştirilemez.
5. Birleşen değişiklik birkaç dakika içinde https://shop.aiweekend.net adresinde yayına girer. Site hafta içi kapalıdır; o sırada birleşenler cumartesi açılışta yayınlanır.

## Asistana yeni bir işlem eklemek

Asistan cevabına `[[sepet:MP57061:S]]` gibi bir işaret yazar, site bunu düğmeye çevirir. İşlem, müşteri düğmeye basınca yapılır.

1. `chat-ui/src/asistan.js` içindeki `ACTIONS` listesine işlemi ekleyin ve gelen değeri doğrulayın.
2. `chat-ui/src/store.js` içindeki `shop-action` dinleyicisine karşılığını yazın.
3. `chat-ui/test/asistan.test.js` dosyasına test ekleyin.
4. `flows/kaynak/talimat.md` dosyasına işaretin ne zaman kullanılacağını yazın. Canlı Langflow akışını ekip günceller.

## Kurallar

- API anahtarı, şifre ya da kişisel bilgi eklemeyin.
- Fiyat, stok ve kupon kontrolü sunucuda (`api/app.mjs`) yapılır; yalnızca tarayıcıdaki kontrole güvenmeyin.
- Yeni API uç noktasına test ekleyin. Sunucuda 512 MB bellek var, ağır paket eklemeyin.
- Kullanıcıdan gelen metni sayfaya basarken `esc()` kullanın.
