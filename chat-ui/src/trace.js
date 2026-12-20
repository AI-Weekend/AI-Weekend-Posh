// Langflow kaydını (trace) ve flow'u, ekranda oynatılabilir adımlara çevirir. DOM'a dokunmaz.

const call = async (origin, key, path) => {
  const res = await fetch(origin + path, { headers: key ? { "x-api-key": key } : {} });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error(key ? "API anahtarı bu flow'un kayıtlarına erişemiyor." : "Langflow oturumunuz kapanmış. Yeniden giriş yapın.");
    throw new Error(`Langflow ${res.status} hatası döndürdü.`);
  }
  return maskCards(await res.json());
};

// Giriş Kuralları kart numarasını sohbetten siler ama Langflow kaydı mesajın ilk halini tutar; ekranda gösterme.
const luhn = (d) => [...d].reverse().reduce((n, c, i) => { const x = c * (i % 2 ? 2 : 1); return n + (x > 9 ? x - 9 : x); }, 0) % 10 === 0;
export function maskCards(v) {
  if (typeof v === "string") return v.replace(/(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g, (m) => (luhn(m.replace(/\D/g, "")) ? "[kart numarası gizlendi]" : m));
  if (Array.isArray(v)) return v.map(maskCards);
  return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskCards(x)])) : v;
}
export const fetchFlow = ({ origin, flowId }, key) => call(origin, key, `/api/v1/flows/${encodeURIComponent(flowId)}`);
export const fetchTraces = ({ origin }, key, id, page = 1, size = 40) =>
  call(origin, key, `/api/v1/monitor/traces?flow_id=${encodeURIComponent(id)}&page=${page}&size=${size}`);
export const fetchTrace = ({ origin }, key, id) => call(origin, key, `/api/v1/monitor/traces/${encodeURIComponent(id)}`);

const messageText = (v) => (typeof v === "string" ? v : v?.data?.text ?? v?.text);
const time = (s) => new Date(s).getTime();

// ---------- Flow → çizim ----------
// Asistana "tools"/"model" girişinden bağlananlar n8n'deki gibi onun altına dizilir; kalanlar soldan sağa akar.
export function buildGraph(flow) {
  const nodes = new Map();
  for (const n of flow.data.nodes) {
    if (n.type === "noteNode" || n.data.type === "note") continue;
    const node = n.data.node ?? {};
    const code = node.template?.code?.value ?? "";
    nodes.set(n.id, {
      id: n.id, kind: n.data.type, name: node.display_name ?? n.data.type, icon: node.icon,
      // Kayıtlarda kutunun canvas'taki adı değil, bileşenin kendi adı geçer.
      className: /class\s+\w+[\s\S]*?display_name(?::\s*\w+)?\s*=\s*["']([^"']+)["']/.exec(code)?.[1] ?? node.display_name,
      outputs: Object.fromEntries((node.outputs ?? []).map((o) => [o.name, o.display_name ?? o.name])),
      tools: (node.template?.tools_metadata?.value || []).map((t) => t.name),
      labels: Object.fromEntries(Object.entries(node.template ?? {}).map(([k, v]) => [k, v?.display_name ?? k])),
    });
  }
  const edges = flow.data.edges.filter((e) => nodes.has(e.source) && nodes.has(e.target)).map((e) => ({
    id: `${e.source}>${e.target}>${e.data?.targetHandle?.fieldName}`, canvasId: e.id, from: e.source, to: e.target,
    output: e.data?.sourceHandle?.name, field: e.data?.targetHandle?.fieldName,
    sub: (e.data?.sourceHandle?.output_types ?? []).some((t) => t === "Tool" || t === "LanguageModel"),
  }));
  const subs = new Set(edges.filter((e) => e.sub).map((e) => e.from));
  const main = [...nodes.values()].filter((n) => !subs.has(n.id));
  const flowEdges = edges.filter((e) => !e.sub && !subs.has(e.from));

  const depth = new Map(main.map((n) => [n.id, 0]));
  for (let i = 0; i < main.length; i++) {
    for (const e of flowEdges) depth.set(e.to, Math.min(main.length, Math.max(depth.get(e.to), depth.get(e.from) + 1)));
  }
  const childrenOf = (id) => [...new Set(edges.filter((e) => e.sub && e.to === id).map((e) => e.from))]
    .sort((a, b) => (nodes.get(b).tools.length === 0) - (nodes.get(a).tools.length === 0));
  const cols = [];
  for (const n of main) (cols[depth.get(n.id)] ??= []).push(n);
  let x = 0;
  const SUB = 132;
  const placed = new Set();
  for (const col of cols.filter(Boolean)) {
    // Asistan sütunun ana satırında dursun, yan yollar üste çıksın.
    col.sort((a, b) => childrenOf(b.id).length - childrenOf(a.id).length);
    col.forEach((n, row) => Object.assign(n, { x: x + 90, y: -row * 110, main: true }));
    for (const n of col) {
      const kids = childrenOf(n.id).filter((k) => !placed.has(k));
      kids.forEach((k, i) => { placed.add(k); Object.assign(nodes.get(k), { x: n.x + (i - (kids.length - 1) / 2) * SUB, y: n.y + 175 }); });
    }
    x += 250;
  }
  // Alttaki geniş dizi sola taşarsa çizim alanı buna göre büyür.
  const all = [...nodes.values()];
  const box = { x1: Math.min(...all.map((n) => n.x)) - 100, x2: Math.max(...all.map((n) => n.x)) + 100, y1: Math.min(...all.map((n) => n.y)) - 50, y2: Math.max(...all.map((n) => n.y)) + 75 };
  return { nodes, edges, box };
}

// ---------- Araç çıktısı ----------
// Langflow araç sonucunu Python metni olarak saklar: content='{...}' name='urun_ara' ...
export function parseToolOutput(outputs) {
  let raw = outputs?.output ?? outputs;
  if (typeof raw !== "string") return raw;
  const m = /^content=(['"])([\s\S]*?)\1 name=/.exec(raw);
  if (m) raw = m[2].replace(/\\(x[0-9a-f]{2}|u[0-9a-f]{4}|[\s\S])/gi, (_, c) =>
    c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: "\n", r: "\r", t: "\t" }[c] ?? c));
  try { return JSON.parse(raw); } catch { return raw; }
}

// Langflow her kutunun span kimliğini uuid5(kayıt kimliği + kutu kimliği) ile üretir; aynı adlı kutular böyle ayrılır.
// Bu bir iç ayrıntı: değişirse nodeId boş kalır ve buildSteps isimle eşleştirmeye döner.
const SPAN_NAMESPACE = "a3e1c2d45b6f7890abcdef1234567890";
async function spanId(traceId, nodeId) {
  const ns = SPAN_NAMESPACE.match(/../g).map((h) => parseInt(h, 16));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", new Uint8Array([...ns, ...new TextEncoder().encode(`${traceId}-${nodeId}`)]))).slice(0, 16);
  hash[6] = (hash[6] & 15) | 80;
  hash[8] = (hash[8] & 63) | 128;
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
}
export async function matchSpans(trace, graph) {
  if (!globalThis.crypto?.subtle) return trace; // http üzerinden açıldıysa yok
  const byId = new Map(await Promise.all([...graph.nodes.keys()].map(async (id) => [await spanId(trace.id, id), id])));
  return { ...trace, spans: (trace.spans ?? []).map((s) => ({ ...s, nodeId: byId.get(s.id) })) };
}

const rememberedText = (n, user) => (n > 0 ? `Aynı sohbetten ${n} ${user.toLocaleLowerCase("tr-TR")} mesajını hatırladı` : "Yok, sohbetin ilk mesajı");

// ---------- Kayıt → adımlar ----------
export function buildSteps(trace, graph, { user = "Müşteri" } = {}) {
  const all = [...graph.nodes.values()];
  const spans = [...(trace.spans ?? [])].sort((a, b) => time(a.startTime) - time(b.startTime));
  const spanFor = (n) => {
    const exact = spans.filter((s) => s.nodeId === n.id);
    return exact.length ? exact : spans.filter((s) => !s.nodeId && (s.name === n.className || s.name === n.name));
  };
  const steps = [];
  const add = (s, node, extra) => steps.push({
    node: node.id, edges: [], ms: s ? Math.max(0, s.latencyMs ?? time(s.endTime) - time(s.startTime)) : 0,
    error: s && s.status === "error" ? s.error || "Bu adım hata verdi." : null, raw: s && { girdi: s.inputs, çıktı: s.outputs }, ...extra,
  });

  // Mesajın gerçekten izlediği yolu bul: çıkışı boş olan dal (ör. "Durduruldu") çalışmamıştır.
  const ran = (e) => {
    const span = spanFor(graph.nodes.get(e.from))[0];
    const v = span?.outputs?.[e.output];
    return !!span && !(Object.keys(span.outputs ?? {}).length > 1 && (v == null || messageText(v) === ""));
  };
  const seen = new Set(), waiting = new Set();
  const visit = (node, via) => {
    if (seen.has(node.id) || waiting.has(node.id)) return;
    const candidates = spanFor(node);
    const source = via && candidates.find((s) => s.inputs?.input_value?.data?.properties?.source?.id === via.from);
    const span = source ?? candidates[0];
    if (!span) return;
    // Kutuyu besleyenler önce gelir (ör. Message History, Prompt'tan önce). Span saatleri buna yetmiyor: xAI, router'dan önce başlamış görünebiliyor.
    waiting.add(node.id);
    const feeds = graph.edges.filter((e) => e.to === node.id && !e.sub && graph.nodes.get(e.from).main && ran(e));
    for (const e of feeds) visit(graph.nodes.get(e.from), null);
    seen.add(node.id);
    const edges = [...new Set([...(via ? [via.id] : []), ...feeds.map((e) => e.id)])];
    const isAgent = span.type === "agent" || /agent/i.test(node.kind);
    const model = graph.edges.find((e) => e.to === node.id && e.sub); // Smart Router gibi, modeli alttan alan kutular
    const out = Object.entries(span.outputs ?? {});
    const isOut = /ChatOutput/.test(node.kind), isIn = /ChatInput/.test(node.kind);

    if (isAgent) agentSteps(span, node, edges);
    else if (isIn) add(span, node, { edges, title: `${user} yazdı`, text: messageText(Object.values(span.outputs ?? {})[0]) || trace.input?.input_value });
    else if (isOut) add(span, node, { edges, title: "Cevap gönderildi", text: messageText(span.outputs?.message), products: true });
    else {
      const live = out.filter(([, v]) => messageText(v) !== "" && v != null);
      const branch = out.length > 1 ? live.map(([k]) => outputLabel(k, node)) : [];
      const stopped = live.some(([k]) => /durdur|block|engel/i.test(k));
      add(span, node, {
        edges: model ? [...edges, model.id] : edges, also: model ? [model.from] : [], stopped, title: branch.length ? `${node.name}: ${branch.join(", ")}` : `${node.name} çalıştı`,
        text: stopped ? "Mesaj yapay zekâya gitmeden durduruldu." : branch.length ? (live.some(([k]) => k === "gecti") ? "Sorun bulunmadı, mesaj asistana iletildi." : "Mesaj bu yola yönlendirildi.") : live.map(([, v]) => messageText(v)).find((t) => typeof t === "string"),
      });
    }
    for (const e of graph.edges) {
      if (e.from !== node.id || e.sub) continue;
      const v = span.outputs?.[e.output];
      if (out.length > 1 && (v == null || messageText(v) === "")) continue;
      visit(graph.nodes.get(e.to), e);
    }
  };
  const outputLabel = (k, node) => ({ gecti: "geçti", durduruldu: "durduruldu" }[k] ?? node.outputs[k] ?? k);

  function agentSteps(span, node, firstEdges) {
    const flat = [];
    const walk = (list) => list.forEach((s) => { if (s.type === "tool" || s.type === "llm") flat.push(s); walk(s.children ?? []); });
    walk(span.children ?? []);
    flat.sort((a, b) => time(a.startTime) - time(b.startTime));
    const modelEdge = graph.edges.find((e) => e.to === node.id && e.sub && !graph.nodes.get(e.from).tools.length);
    const toolNode = (name) => all.find((n) => n.tools.includes(name));
    flat.forEach((s, i) => {
      const edges = i === 0 ? [...firstEdges] : [];
      if (s.type === "llm") {
        const text = s.outputs?.generations?.[0]?.[0]?.text ?? "";
        const next = [];
        for (let j = i + 1; flat[j]?.type === "tool"; j++) next.push(toolNode(flat[j].name)?.name ?? flat[j].name);
        const messages = s.inputs?.messages?.[0] ?? [];
        if (modelEdge) edges.push(modelEdge.id);
        add(s, node, {
          edges, also: modelEdge ? [modelEdge.from] : [], products: true,
          title: next.length ? "Asistan düşündü" : "Asistan cevabı yazdı",
          text: next.length ? `${[...new Set(next)].join(" ve ")} aracını kullanmaya karar verdi.` : text,
          facts: [["Model", s.modelName ?? s.name.replace(/^Chat\w+\s*/, "")], ["Önceki mesajlar", rememberedText(messages.filter((m) => m.type === "human").length - 1, user)]],
        });
      } else {
        const t = toolNode(s.name);
        const edge = t && graph.edges.find((e) => e.from === t.id && e.to === node.id && e.sub);
        add(s, t ?? node, { edges: edge ? [...edges, edge.id] : edges, also: t ? [node.id] : [], reverse: true, title: `${t?.name ?? s.name} çalıştı`, tool: s.name, args: s.inputs, labels: t?.labels ?? {}, result: parseToolOutput(s.outputs) });
      }
    });
    if (!flat.length || (span.status === "error" && !flat.some((s) => s.status === "error"))) {
      add(span, node, { edges: flat.length ? [] : firstEdges, title: "Asistan", text: messageText(Object.values(span.outputs ?? {})[0]) });
    }
  }

  all.filter((n) => n.main && !graph.edges.some((e) => e.to === n.id)).forEach((n) => visit(n, null));
  // Çizimle eşleşmeyen (flow sonradan değişmiş) hatalı adımlar kaybolmasın.
  for (const s of spans) {
    if (s.status === "error" && !steps.some((x) => x.error)) {
      const n = graph.nodes.get(s.nodeId) ?? all.find((n) => n.className === s.name || n.name === s.name);
      if (n) add(s, n, { title: `${n.name} hata verdi` });
    }
  }
  return steps;
}

// ---------- Liste satırı ----------
export function summarize(t, graph) {
  const msg = t.output?.message?.data ?? {};
  const tools = [...new Set((msg.content_blocks ?? []).flatMap((b) => b.contents ?? []).filter((c) => c.type === "tool_use").map((c) => c.name))]
    .map((name) => [...graph.nodes.values()].find((n) => n.tools.includes(name))?.name ?? name);
  const source = graph.nodes.get(msg.properties?.source?.id);
  const session = t.sessionId ?? "";
  return {
    id: t.id, when: new Date(t.startTime), ms: t.totalLatencyMs, session, tools,
    question: t.input?.input_value || "(mesaj yok)", answer: msg.text ?? "",
    status: t.status === "error" ? "error" : t.status === "ok" ? (source && !graph.edges.some((e) => e.to === source.id && e.sub) ? "stopped" : "ok") : "running",
    // Langflow kaynağı ayrıca yazmaz; oturum numarasının biçiminden anlaşılır.
    via: session.includes(":") ? "A2A" : /^[0-9a-f-]{36}$/i.test(session) && session !== t.flowId ? "API" : "Langflow",
  };
}
