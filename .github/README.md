# modaplus

Alışveriş asistanlı demo moda mağazası. Gerçek satış yapılmaz; hesap, sepet ve siparişler ziyaretçinin tarayıcısında tutulur.

| Yol | İçerik |
|---|---|
| `chat-ui/` | Mağaza (Vite, 471 ürün), sohbet penceresi, akış izleme sayfası |
| `chat-ui/insider/` | Siteye gömülü Insider kuralları ve veri katmanı dokümanı |
| `flows/` | Langflow müşteri asistanı, bileşen kaynakları ve bilgi bankası |

    cd chat-ui
    npm install
    npm run dev      # yerel site
    npm test         # testler
    npm run build    # dist/

Asistanı bağlamak için `/admin.html` sayfasına Langflow adresini ve API anahtarını girin. Anahtar tarayıcıda saklanır; bu sayfayı yalnızca kendi bilgisayarınızda kullanın.
