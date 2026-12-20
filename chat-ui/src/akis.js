import "@fontsource-variable/nunito-sans";
import "./akis.css";
import { createElement, MessageSquare, ShieldCheck, Bot, ShoppingBag, Ruler, Truck, Headset, BookOpen, Brain, Wrench, Send, Box } from "lucide";
import { parseBotUrl } from "./api.js";
import { loadConfig } from "./config.js";
import { fetchFlow, fetchTraces, fetchTrace, buildGraph, matchSpans, buildSteps, summarize } from "./trace.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sec = (ms) => (ms == null ? "" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn`);
const money = (n) => Number(n).toLocaleString("tr-TR", { minimumFractionDigits: 2 }) + " TL";
const ICONS = { "shield-check": ShieldCheck, bot: Bot, "shopping-bag": ShoppingBag, ruler: Ruler, truck: Truck, headset: Headset, "book-open": BookOpen, MessagesSquare: MessageSquare };
const PLAY = `<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>`, PAUSE = `<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>`;

const cfg = loadConfig();
let bot, graph, runs = [], page = 1, pages = 1, filter = "all", selected = null, steps = [], at = -1, timer = null, loadToken = 0, queued = null, products = new Map();

// ---------- Çizim ----------
const iconOf = (n) => ICONS[n.icon] ?? (/ChatOutput/.test(n.kind) ? Send : /model/i.test(n.kind) ? Brain : n.tools.length ? Wrench : Box);

function pathOf(e) {
  const a = graph.nodes.get(e.from), b = graph.nodes.get(e.to);
  if (e.sub) { // alttaki araçtan asistana
    const y1 = a.y - 28, y2 = b.y + 34, mid = (y1 + y2) / 2;
    return `M${a.x} ${y1} C${a.x} ${mid} ${b.x} ${mid} ${b.x} ${y2}`;
  }
  const x1 = a.x + 84, x2 = b.x - 84, d = Math.max(30, (x2 - x1) / 2);
  return `M${x1} ${a.y} C${x1 + d} ${a.y} ${x2 - d} ${b.y} ${x2} ${b.y}`;
}

function drawGraph() {
  const { x1, x2, y1, y2 } = graph.box, w = x2 - x1, h = y2 - y1;
  const svg = `<svg class="wires" viewBox="${x1} ${y1} ${w} ${h}" width="${w}" height="${h}">
    ${graph.edges.map((e) => `<g data-edge="${esc(e.id)}" class="${e.sub ? "sub" : ""}"><path class="base" d="${pathOf(e)}"/><path class="flow" d="${pathOf(e)}"/></g>`).join("")}</svg>`;
  $("canvas").innerHTML = `<div class="board" style="width:${w}px;height:${h}px">${svg}</div>`;
  const board = $("canvas").firstElementChild;
  for (const n of graph.nodes.values()) {
    const el = document.createElement("button");
    el.className = `node ${n.main ? "main" : "sub"}`;
    el.dataset.node = n.id;
    el.style.left = `${n.x - x1}px`;
    el.style.top = `${n.y - y1}px`;
    const label = Object.assign(document.createElement("span"), { textContent: n.name });
    const icon = document.createElement("i");
    icon.append(createElement(iconOf(n)));
    el.append(icon, label, Object.assign(document.createElement("small"), { className: "time" }));
    el.onclick = () => { // kutuya tıklayınca o kutunun (sıradaki) adımına git
      const hits = steps.flatMap((s, i) => (s.node === n.id ? [i] : []));
      if (hits.length) { pause(); go(hits.find((i) => i > at) ?? hits[0]); }
    };
    board.append(el);
  }
  fit();
}

function fit() {
  const board = $("canvas").firstElementChild;
  if (!board) return;
  const k = Math.min(1.15, ($("canvas").clientWidth - 24) / board.offsetWidth, ($("canvas").clientHeight - 16) / board.offsetHeight);
  board.style.transform = `translate(-50%, -50%) scale(${k})`;
}
addEventListener("resize", fit);

function paint() {
  const past = steps.slice(0, Math.max(0, at)), now = steps[at];
  const done = at >= 0 && at === steps.length - 1 && !timer;
  const used = new Map();
  for (const s of [...past, ...(now ? [now] : [])]) used.set(s.node, (used.get(s.node) ?? 0) + s.ms);
  document.querySelectorAll(".node").forEach((el) => {
    const id = el.dataset.node, isNow = now?.node === id;
    const mine = steps.slice(0, at + 1).filter((s) => s.node === id);
    const state = mine.some((s) => s.error) ? "error" : mine.some((s) => s.stopped) ? "stopped" : isNow && !done ? "now" : mine.length ? "done"
      : past.concat(now ?? []).some((s) => s.also?.includes(id)) ? "done" : "";
    el.className = `node ${el.classList.contains("main") ? "main" : "sub"} ${state} ${isNow ? "focus" : ""} ${!done && now?.also?.includes(id) ? "helper" : ""} ${steps.length && !steps.some((s) => s.node === id || s.also?.includes(id)) ? "unused" : ""}`;
    el.querySelector(".time").textContent = used.get(id) >= 1 ? sec(used.get(id)) : "";
  });
  document.querySelectorAll("[data-edge]").forEach((g) => {
    const live = now?.edges.includes(g.dataset.edge);
    g.classList.toggle("now", !!live && !done);
    g.classList.toggle("back", !!live && !!now.reverse && g.classList.contains("sub"));
    g.classList.toggle("done", steps.slice(0, at + 1).some((s) => s.edges.includes(g.dataset.edge)));
  });
  document.querySelectorAll("#steps button, #bar button").forEach((b) => {
    const i = Number(b.dataset.i);
    b.classList.toggle("past", i < at);
    if (i === at) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
  });
  $("steps").querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  $("prev").disabled = $("first").disabled = at <= 0;
  $("next").disabled = at >= steps.length - 1;
  $("play").innerHTML = timer ? `${PAUSE} Duraklat` : `${PLAY} ${at >= steps.length - 1 && at > 0 ? "Tekrar oynat" : "Flow'da oynat"}`;
  renderStep(now);
}

// ---------- Adım ayrıntısı ----------
const human = (k) => ({ urunler: "Ürünler", durum: "Durum", toplam: "Bulunan", gosterilen: "Gösterilen", onerilen_beden: "Önerilen beden", rahat_isterse: "Rahat isterse", dayanak: "Dayanak", uyari: "Uyarı", siparis_no: "Sipariş no", siparis_tarihi: "Sipariş tarihi", toplam_tl: "Toplam (TL)", fiyat_tl: "Fiyat (TL)", tahmini_teslim: "Tahmini teslim", teslim_tarihi: "Teslim tarihi", eksik_bilgi: "Eksik bilgi", ulasilamadi: "Ulaşılamadı", bulunamadi: "Bulunamadı", iletildi: "İletildi", talep_no: "Talep no", iade: "İade", parcalar: "Belgeden bulunanlar", not: "Not" }[k] ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toLocaleUpperCase("tr-TR")));

const productCards = (codes) => {
  const list = [...new Set(codes)].map((c) => products.get(c)).filter(Boolean);
  return list.length ? `<div class="cards">${list.map((p) => `<a href="/#/urun/${p.code}" target="_blank"><span><img src="${p.image}" alt=""></span>${esc(p.name)}<b>${money(p.price)}</b></a>`).join("")}</div>` : "";
};

function value(v) {
  if (v == null || v === "") return "–";
  if (typeof v === "boolean") return v ? "Evet" : "Hayır";
  if (Array.isArray(v)) {
    if (!v.length) return "–";
    const codes = v.map((x) => x?.kod).filter(Boolean);
    if (codes.length && codes.every((c) => products.has(c))) return productCards(codes);
    if (v.every((x) => typeof x !== "object")) return v.some((x) => String(x).length > 60) ? v.map((x) => `<blockquote>${esc(x)}</blockquote>`).join("") : esc(v.join(", "));
    return v.map((x) => table(x)).join("");
  }
  return typeof v === "object" ? table(v) : esc(v);
}
const table = (o) => `<dl>${Object.entries(o).map(([k, v]) => `<dt>${esc(human(k))}</dt><dd>${value(v)}</dd>`).join("")}</dl>`;

function renderStep(s) {
  if (!s) return;
  const args = Object.entries(s.args ?? {}).filter(([, v]) => v !== "" && v !== 0 && v !== false && v != null);
  $("step").innerHTML = `
    <header><h2>${esc(s.title)}</h2><span>${sec(s.ms)}</span></header>
    ${s.error ? `<p class="err">${esc(typeof s.error === "string" ? s.error : JSON.stringify(s.error))}</p>` : ""}
    ${s.text ? `<p class="text">${esc(s.text)}</p>` : ""}
    ${s.products ? productCards(String(s.text ?? "").match(/MP\d+/g) ?? []) : ""}
    ${s.tool ? `<div class="io"><section><h3>Asistan ne sordu</h3>${args.length ? `<dl>${args.map(([k, v]) => `<dt>${esc(s.labels[k] ?? human(k))}</dt><dd>${value(v)}</dd>`).join("")}</dl>` : "<p>Ek bilgi vermeden çağırdı.</p>"}</section>
      <section><h3>Araç ne cevap verdi</h3>${s.result && typeof s.result === "object" ? table(s.result) : `<p class="text">${esc(s.result || "Boş cevap")}</p>`}</section></div>` : ""}
    ${s.facts ? `<dl class="facts">${s.facts.filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
    ${s.raw ? `<details><summary>Ham veri</summary><pre></pre></details>` : ""}`;
  // Ham veri büyük olabilir; yalnızca açılınca yazılır.
  $("step").querySelector("details")?.addEventListener("toggle", (e) => { e.target.querySelector("pre").textContent = JSON.stringify(s.raw, null, 2); }, { once: true });
}

// ---------- Oynatma ----------
function go(i) {
  at = Math.max(0, Math.min(steps.length - 1, i));
  paint();
}
function pause() { clearTimeout(timer); timer = null; if (steps.length) paint(); }
function wait(s) {
  const speed = $("speed").value;
  return speed === "real" ? Math.max(120, s.ms) : Math.min(2600, 1100 + s.ms / 4) * Number(speed);
}
function tick() {
  timer = setTimeout(() => {
    if (at >= steps.length - 1) { pause(); return playQueued(); }
    at++;
    tick();
    paint();
  }, wait(steps[at]));
}
function play() {
  if (!steps.length) return;
  clearTimeout(timer);
  if (at < 0 || at >= steps.length - 1) at = 0;
  tick();
  paint();
}

async function open(id, autoplay) {
  const token = ++loadToken;
  clearTimeout(timer); timer = null;
  selected = id;
  renderRuns();
  try {
    const trace = await matchSpans(await fetchTrace(bot, cfg.apiKey, id), graph);
    if (token !== loadToken) return; // bu arada başka çalışma seçildi
    steps = buildSteps(trace, graph);
    at = 0;
    notice(steps.length ? "" : "Bu çalışmada gösterilecek adım kaydı yok.");
    $("player").hidden = !steps.length;
    document.querySelector(".detail").hidden = !steps.length;
    $("steps").innerHTML = steps.map((s, i) => `<li><button data-i="${i}" class="${s.error ? "error" : s.stopped ? "stopped" : ""}"><span>${esc(s.title)}</span><small>${sec(s.ms)}</small></button></li>`).join("");
    $("bar").innerHTML = steps.map((s, i) => `<button data-i="${i}" class="${s.error ? "error" : s.stopped ? "stopped" : ""}" style="flex-grow:${Math.max(1, Math.sqrt(s.ms))}" title="${esc(s.title)}, ${sec(s.ms)}" aria-label="${i + 1}. adım: ${esc(s.title)}"></button>`).join("");
    fit();
    if (!steps.length) return paintEmpty();
    autoplay ? play() : paint();
  } catch (err) {
    if (token === loadToken) notice(err.message, true);
  }
}
function paintEmpty() { document.querySelectorAll(".node").forEach((n) => (n.className = `node ${n.classList.contains("main") ? "main" : "sub"}`)); }

// ---------- Liste ----------
const STATUS = { ok: "", stopped: "Kural durdurdu", error: "Hata", running: "Sürüyor" };
const dayOf = (d) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" });

function renderRuns() {
  const q = $("q").value.trim().toLocaleLowerCase("tr-TR");
  const list = runs.filter((r) => (filter === "all" || r.status === filter) && (!q || `${r.question} ${r.answer}`.toLocaleLowerCase("tr-TR").includes(q)));
  let day = "";
  $("runs").innerHTML = list.map((r) => {
    const head = dayOf(r.when) !== day ? `<h2>${(day = dayOf(r.when))}</h2>` : "";
    return `${head}<div class="run ${r.status}" ${r.id === selected ? 'aria-current="true"' : ""}>
      <button class="pick" data-id="${r.id}"><b>${esc(r.question)}</b>
        <span><time>${r.when.toLocaleTimeString("tr-TR")}</time><span>${sec(r.ms)}</span><span title="Oturum: ${esc(r.session)}">${r.via}</span></span>
        ${STATUS[r.status] ? `<em>${STATUS[r.status]}</em>` : r.tools.length ? `<i>${esc(r.tools.join(", "))}</i>` : ""}</button>
      <button class="run-play" data-play="${r.id}" aria-label="Flow'da oynat" title="Flow'da oynat">${PLAY}</button></div>`;
  }).join("") || `<p class="none">${runs.length ? "Bu filtreyle eşleşen çalışma yok." : "Henüz çalışma yok. Mağazadan ya da Langflow'dan bir mesaj gönderin, birkaç saniye içinde burada görünür."}</p>`;
  $("more").hidden = page >= pages;
  const finished = runs.filter((r) => r.ms);
  $("summary").textContent = runs.length ? `Son ${runs.length} çalışma, ortalama ${sec(finished.reduce((n, r) => n + r.ms, 0) / (finished.length || 1))}, ${runs.filter((r) => r.status === "error").length} hata` : "";
}

const notice = (t, bad) => { $("notice").textContent = t; $("notice").className = bad ? "bad" : ""; };

async function load(p = 1) {
  const res = await fetchTraces(bot, cfg.apiKey, graph.id, p);
  const known = new Map(runs.map((r) => [r.id, r]));
  const fresh = [];
  for (const t of res.traces) {
    if (!known.has(t.id)) fresh.push(t.id);
    known.set(t.id, summarize(t, graph));
  }
  if (p > 1 || res.pages) pages = Math.max(pages, res.pages);
  runs = [...known.values()].sort((a, b) => b.when - a.when);
  return fresh;
}

// Oynatma sürerken gelen mesaj bekler, biten oynatmanın ardından başlar.
function playQueued() {
  if (!queued || timer) return;
  const id = queued;
  queued = null;
  if ($("auto").checked) open(id, true);
}

async function poll() {
  if (!document.hidden) {
    try {
      const fresh = await load();
      if ($("notice").className === "bad") notice("");
      if (fresh.length) {
        renderRuns();
        // Kayıt, çalışma bittikten sonra düşer; ondan sonra oynatılır.
        queued = runs.find((r) => fresh.includes(r.id)).id;
        playQueued();
      }
    } catch (err) { notice(`Yeni çalışmalar alınamadı: ${err.message}`, true); }
  }
  setTimeout(poll, 4000);
}

async function start() {
  $("player").hidden = true;
  document.querySelector(".detail").hidden = true;
  if (!cfg.url || !cfg.apiKey) {
    $("notice").innerHTML = `Önce <a href="/admin.html">admin panelinden</a> flow adresini ve API anahtarını girin.`;
    return;
  }
  notice("Flow yükleniyor…");
  try {
    products = new Map((await (await fetch("/products.json")).json()).map((p) => [p.code, p]));
    bot = parseBotUrl(cfg.url);
    const flow = await fetchFlow(bot, cfg.apiKey);
    graph = buildGraph(flow);
    graph.id = flow.id;
    drawGraph();
    await load();
    notice("");
    renderRuns();
    if (runs.length) await open(runs[0].id, false);
    setTimeout(poll, 4000);
  } catch (err) {
    notice(err instanceof TypeError ? "Langflow'a ulaşılamıyor. Bağlantınızı kontrol edip sayfayı yenileyin." : err.message, true);
  }
}

$("runs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) open(b.dataset.play ?? b.dataset.id, !!b.dataset.play);
});
for (const id of ["steps", "bar"]) $(id).addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) { pause(); go(Number(b.dataset.i)); }
});
$("play").onclick = () => (timer ? pause() : play());
$("prev").onclick = () => { pause(); go(at - 1); };
$("next").onclick = () => { pause(); go(at + 1); };
$("first").onclick = () => { pause(); go(0); };
$("q").oninput = renderRuns;
$("filters").onclick = (e) => {
  if (!e.target.dataset.f) return;
  filter = e.target.dataset.f;
  $("filters").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === e.target));
  renderRuns();
};
$("more").onclick = async () => { try { await load(++page); renderRuns(); } catch (err) { page--; notice(err.message, true); } };
addEventListener("keydown", (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || !steps.length) return;
  if (e.key === "ArrowRight") { pause(); go(at + 1); }
  else if (e.key === "ArrowLeft") { pause(); go(at - 1); }
  else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); timer ? pause() : play(); }
});
start();
