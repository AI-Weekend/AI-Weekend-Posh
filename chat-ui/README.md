# modaplus: Shopping Agent demo mağazası (yerel)

    npm install
    npm run dev   # site ve ../api birlikte

- `/`: mağaza (ana sayfa, kategori + filtre, ürün detayı, arama, favoriler, sepet, kupon, deneme siparişi, hesabım, yardım) ve **Asistana Sor** sohbeti
- `/admin.html`: Langflow flow URL'si, API anahtarı, asistan başlığı ve karşılama mesajı
- `/akis.html`: flow'un tüm çalışmaları ve "Flow'da oynat" ile adım adım izleme (Langflow trace API'si)
- `/products.json`: 471 ürünlük katalog. Flow'a bilgi kaynağı olarak eklenebilir.

Asistan yanıtında ürün kodu (`MP57061`) ya da tam ürün adı geçerse sohbette tıklanabilir ürün kartı çıkar.
A2A agent'larında A2A, diğer flow'larda `/api/v1/run` (akışlı) kullanılır.
Ayarlar (anahtar dahil) tarayıcının localStorage'ında durur; sadece kendi bilgisayarınızda kullanın.

## Insider

Web SDK veri katmanı ve system rules: `insider/README.md`. Test: `npm test`.

## Langflow editöründe "Flow'da oynat"

`src/flow-izle.js`, aynı izlemeyi Langflow'un kendi canvas'ında yapar ve langflow.aiweekend.net'te yayındadır.
`src/trace.js` iki ekranda ortaktır; değiştirince ikisini de dene.

    npx vite build -c vite.flow-izle.config.js   # dist-flow-izle/flow-izle.js


Görseller: [PestoRosso/lamoda-fashion-product-images](https://huggingface.co/datasets/PestoRosso/lamoda-fashion-product-images)
(veri setinde MIT olarak işaretli; kaynağı Kaggle Fashion Product Images). Türkçe adlar, fiyatlar ve bedenler demo için yazıldı.
