# modaplus

Alışveriş asistanlı demo moda mağazası. Gerçek satış yapılmaz, ödeme alınmaz.

Canlı: https://shop.aiweekend.net (hafta sonları açık)

| Yol | İçerik |
|---|---|
| `chat-ui/` | Mağaza (Vite, 471 ürün), sohbet penceresi, akış izleme sayfası |
| `api/` | Sipariş, sipariş takibi, stok bildirimi ve asistan aracısı (Node, SQLite; ek paket yok) |
| `chat-ui/insider/` | Siteye gömülü Insider kuralları ve veri katmanı dokümanı |
| `flows/` | Langflow müşteri asistanı, bileşen kaynakları ve bilgi bankası |

    cd chat-ui
    npm install
    npm run dev      # site ve API birlikte (Node 24+)
    npm test         # testler
    npm run build    # dist/

Asistanı bağlamak için `/admin.html` sayfasına Langflow adresini ve API anahtarını girin. Anahtar tarayıcıda saklanır; bu sayfayı yalnızca kendi bilgisayarınızda kullanın.

Katkı vermek için: [CONTRIBUTING.md](CONTRIBUTING.md)
