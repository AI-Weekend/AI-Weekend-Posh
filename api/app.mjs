// modaplus API: sipariş, sipariş takibi, stok bildirimi ve asistan aracısı. Ek paket yok (node:http + node:sqlite).
import { DatabaseSync } from "node:sqlite";
import { randomInt } from "node:crypto";
import { kuponHesapla } from "../chat-ui/src/kupon.js";
import { shippingFor } from "../chat-ui/src/insider.js";
import { STEPS, orderStep } from "../chat-ui/src/bilgi.js";
import { contextLine } from "../chat-ui/src/asistan.js";

const DAY = 864e5, KEEP_DAYS = 30;
const round = (n) => Math.round(n * 100) / 100;
const EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new HttpError(status, message); };
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function readJson(req) {
  need(/^application\/json/.test(req.headers["content-type"] ?? ""), "JSON bekleniyor.", 415);
  let size = 0;
  const chunks = [];
  for await (const c of req) { need((size += c.length) <= 10_000, "İstek çok büyük.", 413); chunks.push(c); }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    need(body && typeof body === "object" && !Array.isArray(body), "Geçersiz istek.");
    return body;
  } catch (err) { throw err instanceof HttpError ? err : new HttpError(400, "Geçersiz JSON."); }
}

/** products: products.json içeriği. langflow: { url, key } ya da null. */
export function createApi({ products, dbPath = ":memory:", langflow = null, version = "yerel", now = Date.now }) {
  const byCode = new Map(products.map((p) => [p.code, p]));
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, created INTEGER, email TEXT, name TEXT, phone4 TEXT, data TEXT);
    CREATE INDEX IF NOT EXISTS orders_email ON orders (email);
    CREATE TABLE IF NOT EXISTS alerts (code TEXT, size TEXT, email TEXT, created INTEGER, PRIMARY KEY (code, size, email));`);
  let purged = 0;
  const purge = () => {
    if (now() - purged < DAY / 24) return;
    purged = now();
    for (const t of ["orders", "alerts"]) db.prepare(`DELETE FROM ${t} WHERE created < ?`).run(now() - KEEP_DAYS * DAY);
  };

  // IP başına 10 dakikalık sınır; asistan için ayrıca günlük toplam sınır (model maliyeti).
  let hits = new Map(), windowStart = 0, chatDay = "", chatCount = 0;
  const limit = (req, name, max) => {
    if (now() - windowStart > 6e5) { hits = new Map(); windowStart = now(); }
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",").pop().trim();
    const n = (hits.get(`${name} ${ip}`) ?? 0) + 1;
    hits.set(`${name} ${ip}`, n);
    need(n <= max, "Çok fazla istek gönderildi, birkaç dakika sonra yeniden deneyin.", 429);
  };
  const publicOrder = (row) => {
    const data = JSON.parse(row.data);
    const lines = data.lines.map((l) => ({ ...l, name: byCode.get(l.code)?.name ?? l.code }));
    return { ...data, lines, id: row.id, createdAt: row.created, status: STEPS[orderStep(row.created, now())] };
  };

  const routes = {
    "GET /api/health": () => ({ ok: true, version }),
    "GET /api/config": () => ({ chat: !!langflow }),

    "POST /api/orders": async (req) => {
      limit(req, "order", 10);
      const b = await readJson(req);
      const email = text(b.email, 120).toLowerCase(), name = text(b.name, 80), phone = String(b.phone ?? "").replace(/\D/g, "");
      need(name, "Ad gerekli.");
      need(EMAIL.test(email), "Geçerli bir e-posta yazın.");
      need(phone.length >= 10 && phone.length <= 13, "Geçerli bir cep telefonu yazın.");
      need(Array.isArray(b.lines) && b.lines.length >= 1 && b.lines.length <= 50, "Sepet boş ya da çok büyük.");
      // Fiyat ve stok tarayıcıdan alınmaz, katalogdan okunur.
      const lines = b.lines.map((l) => {
        const p = byCode.get(l?.code);
        need(p, "Sepetteki bir ürün artık satışta değil.", 409);
        need(p.sizes.includes(l.size), "Geçersiz beden.");
        need(!p.soldOut.includes(l.size), `${p.name} ürününün ${l.size} bedeni tükendi.`, 409);
        need(Number.isInteger(l.qty) && l.qty >= 1 && l.qty <= 20, "Bir üründen en fazla 20 adet alabilirsiniz.");
        return { code: p.code, size: l.size, qty: l.qty, price: p.price };
      });
      const sub = round(lines.reduce((n, l) => n + l.price * l.qty, 0));
      let discount = 0, coupon = null;
      if (b.coupon) {
        const ilkSiparis = !db.prepare("SELECT 1 FROM orders WHERE email = ? LIMIT 1").get(email);
        const k = kuponHesapla(b.coupon, sub, { ilkSiparis, bugun: new Date(now()) });
        need(!k.hata, k.hata, 409);
        ({ indirim: discount, kod: coupon } = k);
      }
      const shipping = shippingFor(sub);
      const data = JSON.stringify({ lines, discount, coupon, shipping, total: round(sub - discount + shipping) });
      const insert = db.prepare("INSERT OR IGNORE INTO orders VALUES (?, ?, ?, ?, ?, ?)");
      for (let i = 0; i < 5; i++) {
        const id = `MP-${randomInt(10_000_000, 100_000_000)}`;
        if (insert.run(id, now(), email, name, phone.slice(-4), data).changes) return [201, publicOrder({ id, created: now(), data })];
      }
      throw new Error("sipariş numarası üretilemedi");
    },

    "POST /api/orders/lookup": async (req) => {
      limit(req, "lookup", 40); // asistanın sorguları da tek adresten gelir
      const b = await readJson(req);
      const row = db.prepare("SELECT * FROM orders WHERE id = ?").get(`MP-${String(b.id ?? "").replace(/\D/g, "")}`);
      // Numara doğru, telefon yanlışsa da aynı cevap: başkasının siparişi hakkında ipucu verilmez.
      need(row && row.phone4 === String(b.phone4 ?? ""), "Bu sipariş numarası ve telefon bilgisiyle eşleşen kayıt yok.", 404);
      return publicOrder(row);
    },

    "POST /api/alerts": async (req) => {
      limit(req, "alert", 10);
      const b = await readJson(req), email = text(b.email, 120).toLowerCase(), p = byCode.get(b.code);
      need(EMAIL.test(email), "Geçerli bir e-posta yazın.");
      need(p?.soldOut.includes(b.size), "Bu beden şu an stokta ya da bulunamadı.", 409);
      db.prepare("INSERT OR IGNORE INTO alerts VALUES (?, ?, ?, ?)").run(p.code, b.size, email, now());
      return [201, { ok: true }];
    },

    "POST /api/chat": async (req, res) => {
      need(langflow, "Asistan henüz bağlı değil.", 503);
      limit(req, "chat", 20);
      const b = await readJson(req), message = text(b.text, 500), session = text(b.sessionId, 64);
      need(message && /^[\w-]{8,64}$/.test(session), "Geçersiz mesaj.");
      const day = new Date(now()).toISOString().slice(0, 10);
      if (day !== chatDay) { chatDay = day; chatCount = 0; }
      need(++chatCount <= 500, "Asistan bugünlük sınırına ulaştı.", 429);
      const u = new URL(langflow.url), flow = u.pathname.match(/\/(?:flow|playground|run)\/([^/]+)/)?.[1];
      const up = await fetch(`${u.origin}/api/v1/run/${flow}?stream=true`, {
        method: "POST", headers: { "x-api-key": langflow.key, "Content-Type": "application/json" }, signal: AbortSignal.timeout(120_000),
        body: JSON.stringify({ input_value: message + contextLine(b.context, byCode, 500 - message.length), input_type: "chat", output_type: "chat", session_id: `web-${session}` }),
      });
      if (!up.ok) { console.error("langflow", up.status); throw new HttpError(502, "Asistana şu an ulaşılamıyor."); }
      res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
      for await (const chunk of up.body) res.write(chunk);
      res.end();
    },
  };

  return async function handler(req, res) {
    const path = new URL(req.url, "http://x").pathname;
    try {
      const route = Object.hasOwn(routes, `${req.method} ${path}`) && routes[`${req.method} ${path}`];
      need(route, "Bulunamadı.", 404);
      purge();
      const out = await route(req, res);
      if (res.headersSent) return;
      const [status, body] = Array.isArray(out) ? out : [200, out];
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      if (res.headersSent) return res.destroy();
      res.writeHead(err.status ?? 500, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify({ error: err instanceof HttpError ? err.message : "Beklenmeyen bir hata oluştu." }));
    }
  };
}
