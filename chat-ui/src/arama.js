// Ürün araması: kelime başı ve çekim eki eşleşmesi; sonuç yoksa küçük yazım hatalarına izin verir.
export const norm = (s) => s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const CAT_WORDS = { kadin: "kadın", erkek: "erkek", cocuk: "çocuk", aksesuar: "aksesuar" };
const SYNONYMS = {
  Saat: "kol saati", Jean: "kot pantolon denim", Tişört: "tshirt", Sweatshirt: "svetşört", "Mont & Ceket": "kışlık",
  "Güneş Gözlüğü": "gözlük", "Eşofman Altı": "jogger", Takı: "aksesuar mücevher", "Şal & Fular": "atkı eşarp",
};
const words = (s) => norm(s).replace(/t-shirt/g, "tshirt").split(/[^a-z0-9]+/).filter(Boolean);

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
// "saati" -> "saat", "elbiseler" -> "elbise": sorgu ürün kelimesinden en çok 3 harf uzun olabilir.
const exact = (w, t) => t.startsWith(w) || (t.length >= 3 && w.startsWith(t) && w.length - t.length <= 3) || (/^\d{3,}$/.test(w) && t.includes(w));
const fuzzy = (w, t) => exact(w, t) || (w.length >= 4 && Math.abs(w.length - t.length) <= 2 && distance(w, t) <= (w.length >= 8 ? 2 : 1));

/** { list, approximate } */
export function searchProducts(products, query) {
  const q = words(query);
  if (!q.length) return { list: [], approximate: false };
  const indexed = products.map((p) => [p, words(`${p.name} ${p.type} ${p.color} ${CAT_WORDS[p.category]} ${p.code} ${SYNONYMS[p.type] ?? ""}`)]);
  const run = (match) => indexed.filter(([, tokens]) => q.every((w) => tokens.some((t) => match(w, t)))).map(([p]) => p);
  const list = run(exact);
  if (list.length) return { list, approximate: false };
  const near = run(fuzzy);
  return { list: near, approximate: near.length > 0 };
}
