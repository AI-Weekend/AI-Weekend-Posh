# Özellik ekleme

`main` korumalıdır: doğrudan push hata verir, değişiklikler PR ile girer.

1. Depoyu fork'layın (ya da yazma izniniz varsa dal açın) ve `ozellik/kisa-ad` adında bir dal oluşturun.
2. `cd chat-ui && npm install && npm run dev` ile deneyin. Site ve API aynı adreste çalışır, yerel siparişler bellekte tutulur.
3. `npm test` komutunu hem `chat-ui` hem `api` klasöründe çalıştırın.
4. PR açın. Testler ve derleme kendiliğinden çalışır; `kontrol` geçmeden ve onay almadan birleştirilemez.
5. Birleşen değişiklik birkaç dakika içinde https://shop.aiweekend.net adresinde yayına girer. Site hafta içi kapalıdır; o sırada birleşenler cumartesi açılışta yayınlanır.

## Kurallar

- API anahtarı, şifre ya da kişisel bilgi eklemeyin.
- Fiyat, stok ve kupon kontrolü sunucuda (`api/app.mjs`) yapılır; yalnızca tarayıcıdaki kontrole güvenmeyin.
- Yeni API uç noktasına test ekleyin. Sunucuda 512 MB bellek var, ağır paket eklemeyin.
- Kullanıcıdan gelen metni sayfaya basarken `esc()` kullanın.
