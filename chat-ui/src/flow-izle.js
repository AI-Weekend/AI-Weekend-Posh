// Langflow editörünün içinde çalışır: biten bir çalışmayı gerçek kutuların üzerinde adım adım oynatır.
// Langflow'un kodunu ve flow verisini değiştirmez; yalnızca kendi <style> etiketini ve kartını ekler.
// Giriş için sayfanın kendi çerezi kullanılır, API anahtarı yoktur.
import { fetchFlow, fetchTraces, fetchTrace, buildGraph, matchSpans, buildSteps, summarize } from "./trace.js";

const server = { origin: location.origin };
const POLL_MS = 5000, RUNS = 15;
const flowIdOf = () => /^\/flow\/([0-9a-f-]{36})/i.exec(location.pathname)?.[1] ?? null;
const sec = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn`);
const css = (s) => `"${String(s).replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let flowId = null, graph = null, runs = [], selected = null, steps = [], at = -1, timer = null, polling = null, isOpen = false, token = 0;

// ---------- Kart ----------
const host = el("div", { id: "flow-izle" });
host.style.cssText = "position:fixed;z-index:40;display:none";
const root = host.attachShadow({ mode: "open" });
root.innerHTML = `<style>
  :host { font: 13px/1.45 Inter, system-ui, sans-serif; color: #18181b; }
  * { box-sizing: border-box; }
  button, select { font: inherit; color: inherit; background: #fff; border: 1px solid #d4d4d8; border-radius: 7px; padding: 5px 9px; cursor: pointer; }
  button:hover:not(:disabled) { background: #f4f4f5; }
  button:disabled { opacity: .4; cursor: default; }
  button:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; }
  .open { font-weight: 600; box-shadow: 0 2px 8px #0002; }
  .card { width: 320px; max-height: min(460px, 70vh); display: flex; flex-direction: column; gap: 9px; padding: 11px; background: #fff; border: 1px solid #d4d4d8; border-radius: 11px; box-shadow: 0 6px 24px #0003; }
  .row { display: flex; align-items: center; gap: 6px; }
  .row b { flex: 1; }
  select { width: 100%; text-overflow: ellipsis; }
  .play { flex: 1; background: #2563eb; border-color: #2563eb; color: #fff; font-weight: 600; }
  .play:hover:not(:disabled) { background: #1d4ed8; }
  .count { color: #52525b; font-variant-numeric: tabular-nums; }
  .step { overflow: auto; overflow-wrap: anywhere; border-top: 1px solid #e4e4e7; padding-top: 8px; }
  .step h3 { margin: 0 0 3px; font-size: 13px; }
  .step p { margin: 0 0 6px; white-space: pre-wrap; }
  .err { color: #b91c1c; }
  .note { margin: 0; color: #52525b; }
  pre { margin: 4px 0; padding: 7px; max-height: 150px; overflow: auto; background: #f4f4f5; border-radius: 6px; font-size: 11px; white-space: pre-wrap; }
  label { display: flex; gap: 6px; align-items: center; color: #52525b; }
  [hidden] { display: none !important; }
</style>
<button class="open">▶ Flow'da oynat</button>
<div class="card" role="region" aria-label="Flow'da oynat" hidden>
  <div class="row"><b>Flow'da oynat</b><button class="close" aria-label="Kapat">✕</button></div>
  <select class="runs" aria-label="Çalışma seç"></select>
  <div class="row"><button class="prev" aria-label="Önceki adım">‹</button><button class="play"></button><button class="next" aria-label="Sonraki adım">›</button><span class="count"></span></div>
  <label><input type="checkbox" class="auto" checked> Yeni mesaj gelince kendiliğinden oynat</label>
  <p class="note" role="status"></p>
  <div class="step" hidden></div>
</div>`;
const $ = (c) => root.querySelector(`.${c}`);
for (const type of ["keydown", "keyup", "paste", "copy"]) host.addEventListener(type, (e) => e.stopPropagation()); // Langflow kısayolları tetiklenmesin
const paintStyle = el("style", { id: "flow-izle-boya" });

// ---------- Canvas boyama ----------
// Kutuların class'ına dokunulmaz (React silerdi); boya, kutu kimliğine göre yazılan CSS kurallarıdır.
const nodeSel = (id) => `.react-flow__node[data-id=${css(id)}]`;
const COLORS = { now: "#2563eb", helper: "#60a5fa", done: "#16a34a", stopped: "#d97706", error: "#dc2626" };

function paint() {
  const now = steps[at];
  if (!isOpen || !now) { paintStyle.textContent = ""; renderStep(); return; }
  const past = steps.slice(0, at + 1), done = at === steps.length - 1 && !timer;
  const zoom = new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport") ?? document.body).transform).a || 1;
  const rules = [`.react-flow__node,.react-flow__edge{transition:opacity .25s}.react-flow__node{opacity:.28}.react-flow__edge{opacity:.2}
    @keyframes flow-izle{to{stroke-dashoffset:-24}}`];
  for (const n of graph.nodes.values()) {
    const mine = past.filter((s) => s.node === n.id), helped = past.some((s) => s.also?.includes(n.id));
    const state = mine.some((s) => s.error) ? "error" : mine.some((s) => s.stopped) ? "stopped" : now.node === n.id && !done ? "now"
      : now.also?.includes(n.id) && !done ? "helper" : mine.length || helped ? "done" : null;
    if (!state) continue;
    const ms = mine.reduce((t, s) => t + s.ms, 0), w = 3 / zoom;
    rules.push(`${nodeSel(n.id)}{opacity:1;outline:${w}px solid ${COLORS[state]};outline-offset:${w}px;border-radius:12px}`);
    if (ms >= 1) rules.push(`${nodeSel(n.id)}::after{content:${css(sec(ms))};position:absolute;left:0;bottom:100%;margin-bottom:${8 / zoom}px;padding:${1 / zoom}px ${6 / zoom}px;border-radius:${5 / zoom}px;background:${COLORS[state]};color:#fff;font:600 ${12 / zoom}px/1.5 Inter,sans-serif;white-space:nowrap;pointer-events:none}`);
  }
  for (const e of graph.edges) {
    const live = !done && now.edges.includes(e.id);
    if (!live && !past.some((s) => s.edges.includes(e.id))) continue;
    const sel = `.react-flow__edge[data-id=${css(e.canvasId)}]`;
    rules.push(`${sel}{opacity:1}${sel} path.react-flow__edge-path{stroke:${live ? COLORS.now : COLORS.done}!important;stroke-width:${(live ? 3 : 2) / zoom}px!important;${live ? "stroke-dasharray:8 4!important;animation:flow-izle .6s linear infinite!important" : ""}}`);
  }
  rules.push("@media (prefers-reduced-motion:reduce){.react-flow__edge path.react-flow__edge-path{animation:none!important}}");
  paintStyle.textContent = rules.join("\n");
  renderStep();
}

function renderStep() {
  const s = steps[at];
  $("play").textContent = timer ? "Duraklat" : at > 0 && at === steps.length - 1 ? "Tekrar oynat" : "Oynat";
  $("play").disabled = !steps.length;
  $("prev").disabled = at <= 0;
  $("next").disabled = at >= steps.length - 1;
  $("count").textContent = steps.length ? `${at + 1}/${steps.length}` : "";
  $("step").hidden = !s;
  if (!s) return;
  const name = graph.nodes.get(s.node)?.name ?? "";
  const show = (v) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));
  const kids = [el("h3", { textContent: s.title }), el("p", { className: "note", textContent: [name, sec(s.ms)].filter(Boolean).join(", ") })];
  if (s.error) kids.push(el("p", { className: "err", textContent: show(s.error) }));
  if (s.text) kids.push(el("p", { textContent: s.text }));
  for (const [k, v] of s.facts ?? []) if (v) kids.push(el("p", { className: "note", textContent: `${k}: ${v}` }));
  if (s.tool) kids.push(el("h3", { textContent: "Araca giden" }), el("pre", { textContent: show(s.args) ?? "" }), el("h3", { textContent: "Araçtan dönen" }), el("pre", { textContent: show(s.result) ?? "" }));
  $("step").replaceChildren(...kids);
  $("step").scrollTop = 0;
}

// ---------- Oynatma ----------
const pause = () => { clearTimeout(timer); timer = null; paint(); };
const go = (i) => { at = Math.max(0, Math.min(steps.length - 1, i)); paint(); };
function tick() {
  timer = setTimeout(() => {
    if (at >= steps.length - 1) { pause(); playNewest(); return; }
    at++;
    tick();
    paint();
  }, Math.min(2600, 1100 + steps[at].ms / 4));
}
function play() {
  if (!steps.length) return;
  clearTimeout(timer);
  if (at < 0 || at >= steps.length - 1) at = 0;
  tick();
  paint();
}

// ---------- Veri ----------
const note = (t = "") => { $("note").textContent = t; };
let pending = null; // oynatma sürerken gelen en yeni çalışma
const playNewest = () => { if (pending && $("auto").checked) { graph = pending.graph; const { id } = pending; pending = null; select(id, true); } };

async function select(id, autoplay) {
  const mine = ++token;
  clearTimeout(timer); timer = null;
  selected = id; renderRuns();
  try {
    const trace = await matchSpans(await fetchTrace(server, "", id), graph);
    if (mine !== token) return;
    steps = buildSteps(trace, graph, { user: "Kullanıcı" });
    at = steps.length ? 0 : -1;
    note(steps.length ? "" : "Bu çalışmada gösterilecek adım yok. Flow sonradan değişmiş olabilir.");
    autoplay ? play() : paint();
  } catch (err) { if (mine === token) note(err.message); }
}

function renderRuns() {
  $("runs").replaceChildren(...runs.map((r) => el("option", {
    value: r.id, selected: r.id === selected,
    textContent: `${r.when.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} ${r.status === "error" ? "(hata) " : ""}${r.question.slice(0, 70)}`,
  })));
  $("runs").hidden = !runs.length;
}

async function refresh(first) {
  const mine = flowId;
  const { traces } = await fetchTraces(server, "", mine, 1, RUNS);
  if (mine !== flowId || !isOpen) return;
  const known = new Set(runs.map((r) => r.id));
  const list = traces.map((t) => summarize(t, graph)).sort((a, b) => b.when - a.when);
  const fresh = list.filter((r) => !known.has(r.id));
  if (!fresh.length) { if (first) note("Henüz çalışma yok. Playground'dan bir mesaj gönderin."); return; }
  runs = list;
  renderRuns();
  if (first) return select(list[0].id, false);
  if (!$("auto").checked) return;
  // Kullanıcı bu arada flow'u değiştirmiş olabilir; çizimi yenile.
  const next = buildGraph(await fetchFlow({ ...server, flowId: mine }, ""));
  if (mine !== flowId) return;
  if (timer) pending = { id: fresh[0].id, graph: next }; else { graph = next; select(fresh[0].id, true); }
}

async function openCard() {
  isOpen = true;
  const mine = flowId;
  $("card").hidden = false; $("open").hidden = true;
  note("Yükleniyor…");
  try {
    const g = buildGraph(await fetchFlow({ ...server, flowId: mine }, ""));
    if (mine !== flowId || !isOpen) return;
    graph = g; runs = [];
    note();
    await refresh(true);
  } catch (err) { note(err.message); }
  clearInterval(polling);
  if (isOpen) polling = setInterval(() => { if (!document.hidden && graph) refresh(!runs.length).catch((e) => note(e.message)); }, POLL_MS);
}
function closeCard() {
  isOpen = false; token++; pending = null;
  clearInterval(polling); clearTimeout(timer); timer = null;
  graph = null; runs = []; steps = []; at = -1; selected = null;
  $("card").hidden = true; $("open").hidden = false;
  note(); renderRuns(); paint();
}

$("open").onclick = openCard;
$("close").onclick = closeCard;
$("play").onclick = () => (timer ? pause() : play());
$("prev").onclick = () => { clearTimeout(timer); timer = null; go(at - 1); };
$("next").onclick = () => { clearTimeout(timer); timer = null; go(at + 1); };
$("runs").onchange = (e) => select(e.target.value, false);

// Langflow tek sayfalık uygulama: flow değişimini ve canvas'ın yerini izle.
function place() {
  const id = flowIdOf(), pane = document.querySelector(".react-flow");
  if (id !== flowId) { if (isOpen) closeCard(); flowId = id; }
  host.style.display = id && pane ? "" : "none";
  if (!pane) return;
  const r = pane.getBoundingClientRect();
  host.style.left = `${r.left + 14}px`;
  host.style.bottom = `${innerHeight - r.bottom + 14}px`;
}
if (!document.getElementById("flow-izle")) {
  document.head.append(paintStyle);
  document.body.append(host);
  place();
  setInterval(place, 500);
}
