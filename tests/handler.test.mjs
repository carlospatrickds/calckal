import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../supabase/functions/analyze-meal/handler.ts";

const JPEG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(40).fill(1)]).toString("base64");
const food = { name: "Arroz", portion: "4 colheres", grams: 120, kcal: -5, protein_g: 3, carbs_g: 33, fat_g: 99999, confidence: "alta" };
const answer = (o) => Response.json({
  status: "completed",
  output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(o) }] }],
});
console.error = () => {};

function setup(over = {}) {
  const calls = [];
  const h = createHandler({
    origin: "*", model: "gpt-6-luna",
    getUserId: async (t) => (t === "ok" ? "u1" : null), consume: async () => 19,
    openai: async (b) => { calls.push(b); return answer({ is_food: true, items: [food], notes: "" }); },
    ...over,
  });
  const post = (body, token = "ok") => h(new Request("http://x", {
    method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
  }));
  return { h, post, calls };
}

test("sucesso: limita valores e pede para não guardar", async () => {
  const { post, calls } = setup();
  const r = await post({ image: JPEG });
  assert.equal(r.status, 200);
  const { items, remaining } = await r.json();
  assert.deepEqual([items[0].kcal, items[0].fat_g, remaining], [0, 1000, 19]);
  assert.equal(calls[0].store, false);
  assert.equal(calls[0].text.format.strict, true);
});
test("sem sessão ou com token inválido: 401 e sem custo", async () => {
  const { post, calls } = setup();
  assert.equal((await post({ image: JPEG }, null)).status, 401);
  assert.equal((await post({ image: JPEG }, "ruim")).status, 401);
  assert.equal(calls.length, 0);
});
test("imagem inválida é recusada antes de gastar cota", async () => {
  let used = 0;
  const { post } = setup({ consume: async () => ++used });
  for (const image of [undefined, "https://x/y.jpg", "data:image/svg+xml;base64,AAAA", "data:image/png;base64," + JPEG.split(",")[1],
    "data:image/jpeg;base64," + "A".repeat(3_400_000)]) assert.equal((await post({ image })).status, 400);
  assert.equal(used, 0);
});
test("limite diário: 429 sem chamar a OpenAI", async () => {
  const { post, calls } = setup({ consume: async () => -1 });
  assert.equal((await post({ image: JPEG })).status, 429);
  assert.equal(calls.length, 0);
});
test("falhas da OpenAI viram 502", async () => {
  for (const openai of [async () => Response.json({ error: { code: "x" } }, { status: 429 }), async () => Response.json({ status: "incomplete", output: [] })])
    assert.equal((await setup({ openai }).post({ image: JPEG })).status, 502);
});
test("foto sem comida devolve lista vazia; preflight responde", async () => {
  const { post, h } = setup({ openai: async () => answer({ is_food: false, items: [food], notes: "" }) });
  assert.deepEqual((await (await post({ image: JPEG })).json()).items, []);
  assert.equal((await h(new Request("http://x", { method: "OPTIONS" }))).status, 204);
});

test("rótulo: devolve valores ou recusa foto ilegível", async () => {
  const label = { found: true, name: "Goma X", group: "carbo", kcal: 242, protein_g: 0, carbs_g: 60, fat_g: 0 };
  const ok = await setup({ openai: async () => answer(label) }).post({ mode: "label", image: JPEG });
  assert.equal((await ok.json()).kcal, 242);
  assert.equal((await setup({ openai: async () => answer({ ...label, found: false }) }).post({ mode: "label", image: JPEG })).status, 422);
});
test("semana: envia só o resumo, sem imagem, e limita o tamanho", async () => {
  const calls = [];
  const { post } = setup({ openai: async (b) => { calls.push(b); return answer({ summary: "ok", points: ["a", "b"] }); } });
  assert.deepEqual((await (await post({ mode: "week", week: { kcal: 1 } })).json()).points, ["a", "b"]);
  assert.equal(calls[0].input[0].content.length, 1);
  assert.equal((await post({ mode: "week", week: { x: "a".repeat(9000) } })).status, 400);
  assert.equal((await post({ mode: "outro", image: JPEG })).status, 400);
  assert.equal(calls.length, 1);
});

test("despensa: só aceita correspondência que exista na lista", async () => {
  const items = [{ name: "Arroz Tio X", quantity: "2 kg", food: "Arroz branco cozido" }, { name: "Cuscuz", quantity: "", food: "Inventado" }, { name: " ", quantity: "", food: "" }];
  const sent = [...items.map((i) => ({ ...i, type: "alimento" })), { name: "Detergente", type: "outro", quantity: "2", food: "" }];
  const r = await setup({ openai: async () => answer({ items: sent }) }).post({ mode: "pantry", image: JPEG, foods: ["Arroz branco cozido"] });
  assert.deepEqual((await r.json()).items, [items[0], { ...items[1], food: "" }]);
});

test("sugestão: descarta alimento que não há em casa", async () => {
  const options = [{ meal: "jantar", title: "A", tip: "", items: [{ food: "Ovo", grams: 100 }, { food: "Cuscuz", grams: 120 }, { food: "Salmão", grams: 90 }] },
    { meal: "jantar", title: "B", tip: "", items: [{ food: "Ovo", grams: 100 }, { food: "Salmão", grams: 1 }] },
    { meal: "cafe", title: "C", tip: "", items: [{ food: "Ovo", grams: 100 }, { food: "Cuscuz", grams: 120 }] }];
  const r = await (await setup({ openai: async () => answer({ options }) }).post({ mode: "suggest", suggest: { meals: [{ meal: "jantar", foods: ["Ovo", "Cuscuz"] }] } })).json();
  assert.deepEqual(r.options.map((o) => [o.title, o.items.length]), [["A", 2]]);
});

test("relato em texto: usa a lista da casa e valida o tamanho", async () => {
  const calls = [];
  const { post } = setup({ openai: async (b) => { calls.push(b); return answer({ is_food: true, notes: "", items: [{ ...food, food: "Arroz branco cozido" }, { ...food, food: "Outro" }] }); } });
  const r = await (await post({ mode: "text", text: "comi arroz", foods: ["Arroz branco cozido"] })).json();
  assert.deepEqual(r.items.map((i) => i.food), ["Arroz branco cozido", ""]);
  assert.equal(calls[0].input[0].content.length, 1);
  assert.match(calls[0].input[0].content[0].text, /comi arroz/);
  for (const text of ["", 5, "a".repeat(801)]) assert.equal((await post({ mode: "text", text })).status, 400);
});

test("gravação: transcreve e segue como relato; áudio falso é recusado", async () => {
  const WEBM = "data:audio/webm;base64," + Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Array(40).fill(1)]).toString("base64");
  const calls = [], files = [];
  const openai = async (b) => { calls.push(b); return answer({ is_food: true, notes: "", items: [{ ...food, food: "" }] }); };
  const transcribe = async (blob, name) => { files.push([blob.type, blob.size, name]); return Response.json({ text: "comi cuscuz" }); };
  const { post } = setup({ openai, transcribe });
  const r = await (await post({ mode: "audio", audio: WEBM })).json();
  assert.deepEqual([r.transcript, r.items.length, files[0]], ["comi cuscuz", 1, ["audio/webm", 44, "relato.webm"]]);
  assert.match(calls[0].input[0].content[0].text, /comi cuscuz/);
  assert.equal((await post({ mode: "audio", audio: WEBM.replace("webm", "mp4") })).status, 400);
  assert.equal((await setup({ transcribe: async () => Response.json({ text: " " }) }).post({ mode: "audio", audio: WEBM })).status, 422);
  assert.equal(calls.length, 1);
});

test("pergunta: devolve a resposta e recusa pedido vazio", async () => {
  const { post } = setup({ openai: async () => answer({ answer: " Pode sim. ", options: [
    { meal: "cafe", title: "A", tip: "", items: [{ food: "Ovo", grams: 100 }, { food: "Cuscuz", grams: 120 }, { food: "Inventado", grams: 1 }] }] }) });
  const out = await (await post({ mode: "ask", ask: { question: "monte um café" }, names: ["Ovo", "Cuscuz"] })).json();
  assert.deepEqual([out.answer, out.options[0].items.length], ["Pode sim.", 2]);
  assert.equal((await post({ mode: "ask" })).status, 400);
});

test("pratos: cria vários de uma vez, por texto ou voz, com a lista do que já existe", async () => {
  const calls = [];
  const good = { meal: "almoco", number: 2, title: "frango com batata", prep: "", items: [{ ...food, food: "Arroz branco cozido" }] };
  const openai = async (b) => { calls.push(b); return answer({ notes: "", dishes: [good, { ...good, meal: "qualquer", number: 0 }, { ...good, items: [] }] }); };
  const { post } = setup({ openai, transcribe: async () => Response.json({ text: "crie a opção 2" }) });
  const r = await (await post({ mode: "dishes", text: "opção 2...", foods: ["Arroz branco cozido"], dishes: ["Opção 1: x"] })).json();
  assert.deepEqual(r.dishes.map((d) => [d.meal, d.number, d.items[0].food]), [["almoco", 2, "Arroz branco cozido"], [null, 0, "Arroz branco cozido"]]);
  assert.match(calls[0].input[0].content[0].text, /Opção 1: x/);
  const WEBM = "data:audio/webm;base64," + Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Array(40).fill(1)]).toString("base64");
  const v = await (await post({ mode: "audio", purpose: "dishes", audio: WEBM })).json();
  assert.deepEqual([v.transcript, v.dishes.length], ["crie a opção 2", 2]);
});
