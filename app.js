import { ACTIVITY, GROUPS, MACROS, calculate, equivalents, fitMeal, habits, mealsLeft, planStatus, portion, splitRest, suitable, summarize } from "./calc.js";
import { allergyIn, parseAvoid } from "./allergy.js";
import { parsePantryFile } from "./pantry-file.js";
import { createStore, dayKey, isDemo } from "./store.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (n, d = 0) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: d });
const num = (v) => Number(String(v).trim().replace(",", "."));
const KINDS = { cafe: "Café da manhã", almoco: "Almoço", lanche: "Lanche", jantar: "Jantar" };
const sum = (items, k) => items.reduce((t, i) => t + Number(i[k] || 0), 0);

const main = $("main");
let store, me = null, who = null, tab = "hoje", day = new Date(), draft = null, drawId = 0;
let members = [], foods = [], pantry = [], dishes = [], people = {}; // people: { [id]: { profile, weights } }
let swap = { id: null, grams: 100 }, insight = null;

/* ---------- utilidades ---------- */
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  // Popover reaberto para ficar acima do painel de registro.
  if (t.matches(":popover-open")) t.hidePopover();
  t.showPopover();
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.hidePopover(), 4500);
}
async function busy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = btn.dataset.busy ?? "Salvando…";
  try { return await fn(); } catch (e) { toast(e.message); } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}
const atMidnight = (d, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
const localInput = (d) => `${dayKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const guessKind = (h = new Date().getHours()) => (h < 10 ? "cafe" : h < 15 ? "almoco" : h < 18 ? "lanche" : "jantar");

/* ---------- entrada ---------- */
let authMode = "entrar";
function drawAuth() {
  const text = {
    entrar: ["Entrar", "Entrar"], recuperar: ["Recuperar senha", "Enviar link"], nova: ["Nova senha", "Salvar senha"],
  }[authMode];
  document.body.classList.add("out");
  main.innerHTML = `<form class="auth" id="auth">
    <h1>${text[0]}</h1>
    ${authMode !== "nova" ? `<label>E-mail<input name="email" type="email" autocomplete="email" required></label>` : ""}
    ${authMode !== "recuperar" ? `<label>Senha<input name="password" type="password" ${authMode === "nova" ? `minlength="8"` : ""} required
      autocomplete="${authMode === "entrar" ? "current-password" : "new-password"}"></label>` : ""}
    <button class="primary" data-busy="Aguarde…">${text[1]}</button>
    ${authMode === "entrar"
      ? `<button type="button" class="link" data-auth="recuperar">Esqueci a senha</button>`
      : authMode !== "nova" ? `<button type="button" class="link" data-auth="entrar">Voltar</button>` : ""}
  </form>`;
}
async function submitAuth(f) {
  const { email, password } = Object.fromEntries(new FormData(f));
  await busy($(".primary", f), async () => {
    if (authMode === "entrar") await store.signIn(email, password);
    if (authMode === "recuperar") {
      await store.resetPassword(email);
      authMode = "entrar"; drawAuth();
      toast("Se houver conta com esse e-mail, o link chega em instantes.");
    }
    if (authMode === "nova") {
      await store.setPassword(password);
      authMode = "entrar"; toast("Senha alterada."); await load();
    }
  });
}

/* ---------- carga e navegação ---------- */
async function loadPerson(id) {
  const [profile, weights] = await Promise.all([store.profile(id), store.weights(id)]);
  people[id] = { profile, weights };
}
async function load() {
  members = await store.members();
  if (!members.some((m) => m.user_id === me)) {
    document.body.classList.add("out");
    main.innerHTML = `<div class="empty"><p>Sua conta ainda não foi liberada para esta casa.</p>
      <button class="secondary" id="out">Sair</button></div>`;
    return;
  }
  document.body.classList.remove("out");
  members.sort((a, b) => (b.user_id === me) - (a.user_id === me));
  who = me;
  [foods, pantry, dishes] = await Promise.all([store.foods(), store.pantry(), store.dishes(), ...members.map((m) => loadPerson(m.user_id))]);
  if (!people[me].profile || !people[me].weights.length) tab = "perfil";
  await draw();
}
async function draw() {
  const id = ++drawId;
  document.querySelectorAll("nav [data-tab]").forEach((b) =>
    b.toggleAttribute("aria-current", b.dataset.tab === tab));
  const html = await { hoje: viewDay, evolucao: viewProgress, despensa: viewPantry, trocas: viewSwaps, perfil: viewProfile }[tab]();
  if (id === drawId) { main.innerHTML = html; previewPlan(); }
}
const avoidOf = (id) => people[id]?.profile?.avoid ?? [];
const safeForMe = (name) => !allergyIn(name, avoidOf(me));
/** Nomes de quem da casa não pode comer isso. */
const whoCannot = (...names) => members.filter((m) => names.some((n) => n && allergyIn(n, avoidOf(m.user_id)))).map((m) => m.name);
const cannotHtml = (...names) => { const w = whoCannot(...names); return w.length ? ` <em class="no">${esc(w.join(" e "))} não pode</em>` : ""; };
const result = (id) => {
  const { profile, weights } = people[id];
  return profile && weights.length ? calculate(profile, weights.at(-1).weight_kg) : null;
};
const switcher = () => (members.length < 2 ? "" : `<div class="who" role="group" aria-label="De quem são os dados">${members.map((m) =>
  `<button data-who="${esc(m.user_id)}" aria-pressed="${m.user_id === who}">${esc(m.name)}</button>`).join("")}</div>`);
const alertsHtml = (r) => (r?.alerts ?? []).map((a) => `<p class="alert">${esc(a)}</p>`).join("");

const planHtml = (r) => {
  const p = r?.target ? r.plan : null;
  if (!p?.active) return "";
  const done = p.lost > 0 ? `${nf(p.lost, 1)} kg a menos` : p.lost < 0 ? `${nf(-p.lost, 1)} kg a mais` : "peso igual ao do início";
  return `<section class="plan"><p><b>Dia ${p.day} de ${p.days}</b><span>${done} (objetivo: ${nf(p.kg, 1)} kg)</span></p>
    <progress max="${p.days}" value="${p.day}">${p.day}</progress></section>`;
};

/* ---------- hoje ---------- */
function plate(meals, target) {
  const totals = Object.keys(KINDS).map((k) => [k, sum(meals.filter((m) => m.kind === k).flatMap((m) => m.meal_items), "kcal")]);
  const total = totals.reduce((t, [, v]) => t + v, 0);
  const full = Math.max(target ?? 0, total, 1);
  const C = 2 * Math.PI * 84;
  let off = 0;
  const arcs = totals.filter(([, v]) => v > 0).map(([k, v]) => {
    const len = (v / full) * C;
    const arc = `<circle class="arc ${k}" cx="100" cy="100" r="84" stroke-dasharray="${Math.max(len - 3, 1)} ${C}" stroke-dashoffset="${-off}"/>`;
    off += len;
    return arc;
  }).join("");
  const diff = target ? Math.round(target - total) : 0;
  const line = !target ? "registradas" : `de ${nf(target)} estimadas`;
  return `<section class="plate">
    <svg viewBox="0 0 200 200" role="img" aria-label="${nf(total)} kcal ${line}">
      <circle class="rim" cx="100" cy="100" r="98"/><circle class="track" cx="100" cy="100" r="84"/>
      <g transform="rotate(-90 100 100)">${arcs}</g><circle class="well" cx="100" cy="100" r="68"/>
    </svg>
    <div class="center"><strong>${nf(total)}</strong><span>kcal</span><small>${line}</small></div>
  </section>
  ${target && total ? `<p class="status">${diff >= 0 ? `${nf(diff)} kcal até a estimativa do dia` : `${nf(-diff)} kcal acima da estimativa. Um dia isolado muda pouco.`}</p>` : ""}`;
}
/* Refeições que a pessoa avisou que vai pular hoje. Vale só neste aparelho e só por hoje. */
const skipKey = () => `skip:${me}:${dayKey()}`;
let skipMemory = {};
function skipped() {
  try { return JSON.parse(localStorage.getItem(skipKey()) ?? "[]"); } catch { return skipMemory[skipKey()] ?? []; }
}
function setSkipped(list) {
  skipMemory = { [skipKey()]: list };
  try {
    Object.keys(localStorage).filter((k) => k.startsWith("skip:") && !k.endsWith(dayKey())).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(skipKey(), JSON.stringify(list));
  } catch { /* sem armazenamento: fica só na memória */ }
}
const left = (meals) => mealsLeft(meals.map((m) => m.kind), guessKind()).filter((k) => !skipped().includes(k));
/** Refeições de horários que já passaram, sem registro e sem "Não comi". */
const missedOf = (meals) => {
  const order = Object.keys(KINDS), logged = meals.map((m) => m.kind);
  return order.slice(0, order.indexOf(guessKind())).filter((k) => !logged.includes(k) && !skipped().includes(k));
};
/** Divide o saldo também com as que estão sem registro, que podem ter sido comidas. */
const budgetFor = (meals, target, extra = []) =>
  splitRest([...new Set([...missedOf(meals), ...left(meals), ...extra])], target, sum(meals.flatMap((m) => m.meal_items), "kcal"));
function restHtml(meals, target) {
  const kinds = left(meals), missed = missedOf(meals);
  const undo = skipped().length ? `<button class="link" id="unskip">Desfazer as refeições puladas</button>` : "";
  const rest = budgetFor(meals, target);
  const past = missed.length ? `<section class="card rest"><h2>Ainda sem registro</h2><ul>${missed.map((k) =>
    `<li><span><i class="dot ${k}"></i>${KINDS[k]}</span><b>cerca de ${nf(rest[k])} kcal</b>
      <span class="acts"><button class="link" data-skip="${k}">Não comi</button><button class="link" data-log="${k}">Registrar</button></span></li>`).join("")}</ul>
    <p class="hint tight">Essas calorias estão reservadas. Se você não comeu, toque em Não comi e elas passam para as próximas refeições.</p></section>` : "";
  if (!kinds.length) return past + undo;
  return `${past}<section class="card rest"><h2>Para o resto do dia</h2><ul>${kinds.map((k) =>
    `<li><span><i class="dot ${k}"></i>${KINDS[k]}</span><b>cerca de ${nf(rest[k])} kcal</b>
      <span class="acts"><button class="link" data-skip="${k}">Não vou comer</button><button class="link" data-log="${k}">Registrar</button></span></li>`).join("")}</ul>
    ${kinds.some((k) => rest[k] > 1000) ? `<p class="hint tight">Se for muito de uma vez, divida em mais refeições.</p>` : ""}
    <button class="secondary" id="suggest-day">Sugerir refeições</button>${undo}</section>`;
}
let shown = []; // refeições na tela, para abrir a edição
async function viewDay() {
  const meals = shown = await store.meals(who, atMidnight(day), atMidnight(day, 1));
  const r = result(who), mine = who === me;
  const items = meals.flatMap((m) => m.meal_items);
  const isToday = dayKey(day) === dayKey();
  const label = isToday ? "Hoje" : day.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" });
  return `${switcher()}<header class="day">
      <button class="icon" data-day="-1" aria-label="Dia anterior">‹</button><h1>${label}</h1>
      <button class="icon" data-day="1" aria-label="Próximo dia" ${isToday ? "disabled" : ""}>›</button>
    </header>
    ${mine && isToday ? `<button class="primary ask-btn" id="ask">Pedir uma ideia à IA</button>
      <div class="two ask-btn"><button class="secondary" id="all-dishes">Pratos prontos</button><button class="secondary" id="pantry">${pantry.length ? "Despensa" : "Encher despensa"}</button></div>` : ""}
    ${planHtml(r)}
    ${plate(meals, r?.target)}
    <dl class="macros">${[["protein_g", "Proteína"], ["carbs_g", "Carboidrato"], ["fat_g", "Gordura"]]
      .map(([k, l]) => `<div><dt>${l}</dt><dd>${nf(sum(items, k))} g</dd></div>`).join("")}</dl>
    ${mine && isToday && r?.target ? restHtml(meals, r.target) : ""}
    ${mine ? alertsHtml(r) : ""}
    ${meals.length ? `<ul class="meals">${meals.map((m) => `<li>
        <i class="dot ${m.kind}"></i>
        <div><h2>${KINDS[m.kind]} <time>${new Date(m.eaten_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></h2>
        <p>${m.meal_items.map((i) => esc(i.name)).join(", ")}</p>
        ${mine ? `<button class="link" data-meal="${esc(m.id)}">Editar ou acrescentar</button>` : ""}</div>
        <b>${nf(sum(m.meal_items, "kcal"))}</b>
        ${mine ? `<button class="icon" data-del="${esc(m.id)}" aria-label="Apagar ${KINDS[m.kind]}">×</button>` : ""}</li>`).join("")}</ul>`
      : `<p class="empty">Nenhuma refeição neste dia.${mine ? " Toque no + para registrar." : ""}</p>`}`;
}

/* ---------- registrar ---------- */
const sheet = $("#sheet");
const MEAL_TIME = { cafe: [7, 30], almoco: [12, 30], lanche: [16, 0], jantar: [19, 30] };
/** Horário comum da refeição naquele dia, sem passar de agora. */
function mealTime(kind, base) {
  const d = atMidnight(base);
  d.setHours(...MEAL_TIME[kind]);
  return d > new Date() ? new Date() : d;
}
/* Telas abertas a partir de outra: o × e o voltar do celular retornam à anterior, no mesmo ponto da lista. */
let screen = null, trail = [], find = { q: "" }; // find: busca e refeição escolhidas na lista de pratos
const leave = () => { if (sheet.open && screen) trail.push({ open: screen, top: sheet.scrollTop, find: { ...find } }); screen = null; };
function goBack() {
  const last = trail.pop();
  if (!last) return sheet.close();
  find = last.find;
  last.open();
  sheet.scrollTop = last.top;
}
sheet.addEventListener("close", () => { screen = null; trail = []; find = { q: "" }; });
sheet.addEventListener("cancel", (e) => { if (e.target === sheet && trail.length) { e.preventDefault(); goBack(); } });
let startKind = null; // refeição escolhida antes de registrar; null: pelo horário
function openStart(kind = null) {
  startKind = kind;
  screen = () => openStart(kind);
  draft = null;
  endRecorder();
  recPurpose = "meal";
  sheet.innerHTML = `<div class="sheet-head"><h1>${kind ? `Registrar ${KINDS[kind].toLowerCase()}` : "Registrar refeição"}</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
    <div class="ways">
      <label class="photo mini"><input type="file" id="photo" accept="image/*"><strong>Usar foto</strong></label>
      <div id="recorder">${recorderHtml()}</div>
      <button class="secondary" id="write" aria-expanded="false">Escrever</button>
      <button class="secondary" id="manual">Alimentos</button></div>
    <form id="tell" class="tell" hidden><label>O que comeu<textarea name="text" rows="2" maxlength="800" placeholder="Ex.: 2 pães com ovo e um copo de café com leite"></textarea></label>
      <button class="secondary" data-busy="Calculando…">Calcular</button></form>
    <h2 class="list-title">Pratos prontos</h2>
    ${dishFinder(kind ?? guessKind())}
    <button class="link center-btn" id="all-dishes">Cadastrar ou editar pratos</button>
    ${result(me)?.target ? `<button class="link center-btn" id="suggest">Sugerir com o que temos em casa</button>` : ""}
    <p class="hint">Foto, gravação e texto vão para a OpenAI só para a análise. Foto e gravação não são guardadas neste app.
      Evite fotos com rostos ou documentos.</p>`;
  if (!sheet.open) sheet.showModal();
}
/* ---------- pratos prontos ---------- */
const dishText = (d) => [d.name, d.prep, ...d.items.map((i) => i.name)].join(" | ");
const dishRow = (d, edit) => `<li><button data-dish="${esc(d.id)}"><span>${esc(d.name)}${cannotHtml(dishText(d))}<small>${d.items.map((i) => esc(i.name)).join(", ")}</small></span>
    <b>${nf(sum(d.items, "kcal") * portionOf(d.id))} kcal</b></button>${edit ? `<button class="link" data-dish-edit="${esc(d.id)}">Editar</button>` : ""}</li>`;
/* Lista de pratos com busca: o texto procura em todas as refeições; sem texto, vale a refeição marcada. */
const DISH_TABS = { todos: "Todos", cafe: "Café", almoco: "Almoço", lanche: "Lanche", jantar: "Jantar" };
const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function dishList() {
  const words = plain(find.q).split(/\s+/).filter(Boolean), edit = screen === openDishes;
  const hits = dishes.filter((d) => words.length ? words.every((w) => plain(`${d.name} ${d.items.map((i) => i.name).join(" ")}`).includes(w))
    : find.kind === "todos" || d.kind === find.kind || !d.kind);
  const groups = [...Object.entries(KINDS), [null, "Qualquer refeição"]].map(([k, l]) => [l, hits.filter((d) => (d.kind ?? null) === k)]).filter(([, d]) => d.length);
  return groups.map(([l, list]) => `${groups.length > 1 ? `<h2>${l}</h2>` : ""}<ul>${list.map((d) => dishRow(d, edit)).join("")}</ul>`).join("")
    || `<p class="empty">${words.length ? "Nenhum prato com esse nome ou ingrediente." : "Nenhum prato aqui ainda."}</p>`;
}
function dishFinder(kind) {
  find.kind ??= kind;
  return `<div class="find"><input type="search" id="dish-q" value="${esc(find.q)}" placeholder="Buscar: cuscuz, ovo, frango…" aria-label="Buscar prato" autocomplete="off">
    <div class="tabs">${Object.entries(DISH_TABS).map(([k, l]) => `<button data-dish-tab="${k}" aria-pressed="${!find.q.trim() && k === find.kind}">${l}</button>`).join("")}</div></div>
    <section class="dishes" id="dish-list">${dishList()}</section>`;
}
function drawDishes() {
  $("#dish-list").innerHTML = dishList();
  sheet.querySelectorAll("[data-dish-tab]").forEach((b) => b.setAttribute("aria-pressed", String(!find.q.trim() && b.dataset.dishTab === find.kind)));
}
function openDishes() {
  const top = trail.at(-1)?.open === openDishes ? trail.pop().top : 0; // voltou depois de salvar ou apagar
  screen = openDishes;
  draft = null;
  endRecorder();
  recPurpose = "dishes";
  sheet.innerHTML = `<div class="sheet-head"><h1>Pratos prontos</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
    <button class="secondary" id="write" aria-expanded="false">Cadastrar prato novo</button>
    <div id="create" hidden><p class="hint">A lista é da casa: vale para todos. Ao registrar, cada um escolhe a própria porção.</p>
    <div id="recorder">${recorderHtml()}</div>
    <form id="tell-dishes" class="tell"><label>Ou escreva os pratos<textarea name="text" rows="2" maxlength="3000" placeholder="Ex.: opção de almoço com 100 g de arroz, 100 g de feijão e 100 g de frango assado"></textarea></label>
      <button class="secondary" data-busy="Montando…">Montar com a IA</button></form>
    <button class="link center-btn" id="new-dish">Montar à mão</button></div>
    ${dishFinder("todos")}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = top;
}
/** Próximo número livre de "Opção N" naquela refeição. */
function optionNumber(kind, wanted = 0, taken = []) {
  const used = new Set([...taken, ...dishes.filter((d) => (d.kind ?? null) === kind).map((d) => Number(/^opção (\d+)/i.exec(d.name)?.[1]))]);
  if (wanted > 0 && !used.has(wanted)) return wanted;
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}
const dishLines = () => dishes.map((d) => `${d.name} (${KINDS[d.kind] ?? "qualquer"}): ${d.items.map((i) => `${i.name} ${nf(i.grams)} g`).join(", ")}`);
const dishRequest = () => ({ foods: foods.map((f) => f.name), dishes: dishLines() });
async function tellDishes(f) {
  const text = f.elements.text.value.trim();
  if (text.length < 3) return toast("Conte quais pratos quer criar.");
  await busy($("button", f), async () => {
    const r = await store.ai({ mode: "dishes", text, ...dishRequest() });
    if (f.isConnected) reviewDishes(r);
  });
}
/** Mostra os pratos montados pela IA; nada é gravado antes de a pessoa confirmar. */
function reviewDishes({ dishes: made, notes, transcript }) {
  if (!made.length) throw new Error("Não entendi quais pratos criar. Diga a refeição, os alimentos e as quantidades.");
  const taken = {};
  const rows = made.map((d) => {
    const number = optionNumber(d.meal, d.number, taken[d.meal] ??= []);
    taken[d.meal].push(number);
    const items = fromTable(d.items).map(({ name, grams, ...i }) => ({ name, grams, ...Object.fromEntries(MACROS.map((m) => [m, i[m]])) }));
    return { name: `Opção ${number}: ${d.title}`, kind: d.meal, prep: d.prep, items };
  });
  leave();
  sheet.innerHTML = `<form id="dishes-review"><div class="sheet-head"><h1>${rows.length === 1 ? "Confira o prato" : `Confira os ${rows.length} pratos`}</h1>
      <button type="button" class="icon" data-close aria-label="Fechar">×</button></div>
    ${transcript ? `<p class="hint tight">Você disse: “${esc(transcript)}”</p>` : ""}${notes ? `<p class="alert">${esc(notes)}</p>` : ""}
    ${rows.map((d, n) => `<section class="option"><label class="check"><input type="checkbox" name="on" value="${n}" checked>
      <span><b>${esc(d.name)}</b>${cannotHtml(dishText(d))}<small>${KINDS[d.kind] ?? "Qualquer refeição"}</small></span></label>
      <ul class="list">${d.items.map((i) => `<li><span>${esc(i.name)}, ${nf(i.grams)} g</span><b>${nf(i.kcal)}</b></li>`).join("")}
        <li><b>Total</b><b>${nf(sum(d.items, "kcal"))} kcal</b></li></ul></section>`).join("")}
    <p class="hint">Depois de salvar, dá para mudar qualquer um em Editar.</p>
    <button class="primary">Salvar</button></form>`;
  $("#dishes-review").rows = rows;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
async function saveDishes(f) {
  const rows = [...f.querySelectorAll("[name=on]:checked")].map((c) => f.rows[c.value]);
  if (!rows.length) return toast("Marque pelo menos um prato.");
  await busy($(".primary", f), async () => {
    try { for (const row of rows) await store.saveDish(row); } finally { dishes = await store.dishes(); }
    openDishes();
    toast(rows.length === 1 ? "Prato salvo." : `${rows.length} pratos salvos.`);
  });
}
/** Guarda uma sugestão da IA como opção da casa. */
async function keepOption(b) {
  const o = proposals[b.dataset.keep];
  await busy(b, async () => {
    const name = `Opção ${optionNumber(o.meal)}: ${o.title}`.slice(0, 80);
    await store.saveDish({ name, kind: o.meal, prep: o.tip, items: o.items.map(({ food, ...i }) => ({ ...i, name: food.name })) });
    dishes = await store.dishes();
    toast(`Guardado em ${KINDS[o.meal]} como “${name}”.`);
  });
}
/* Porção de cada pessoa para cada prato, lembrada neste aparelho. */
const portionKey = (id) => `portion:${me}:${id}`;
function portionOf(id) {
  try { const v = Number(localStorage.getItem(portionKey(id))); return v > 0 && v <= 5 ? v : 1; } catch { return 1; }
}
const scaleItems = (items, k) => items.map((i) => ({
  ...i, grams: Math.round(i.grams * k * 10) / 10, ...Object.fromEntries(MACROS.map((m) => [m, Math.round(Number(i[m] || 0) * k * 10) / 10])),
}));
function useDish(id) {
  const d = dishes.find((x) => x.id === id), k = portionOf(id);
  openReview("manual", scaleItems(d.items, k));
  draft.from = d; draft.factor = k;
  drawReview();
}
function setPortion(k) {
  keepMeta();
  try { localStorage.setItem(portionKey(draft.from.id), String(k)); } catch { /* só não lembra */ }
  draft.factor = k;
  draft.items = [...scaleItems(draft.from.items, k), ...draft.items.filter((i) => i.extra)];
  draft.items.forEach(setRate);
  drawReview();
}
/** Abre o cadastro do prato no mesmo editor de alimentos da refeição. */
function openDish(d = {}, items = [blank()]) {
  endRecorder();
  const own = d.items ? scaleItems(d.items, 1) : items.map((i) => ({ ...i, confidence: null }));
  own.forEach(setRate);
  draft = { source: "manual", items: own, notes: "", estimated: false, eaten: null, dish: { id: d.id, name: d.name ?? "", kind: d.kind ?? null, prep: d.prep ?? "" } };
  drawReview();
  if (!sheet.open) sheet.showModal();
}
async function saveDish(form, items) {
  const name = form.dish_name.value.trim();
  if (!name) { toast("Dê um nome ao prato."); return form.dish_name.focus(); }
  const row = { name, kind: form.kind.value || null, prep: form.prep.value.trim(), items };
  if (draft.dish.id) row.id = draft.dish.id;
  await busy($(".primary", form), async () => {
    await store.saveDish(row);
    dishes = await store.dishes();
    openDishes();
    toast("Prato salvo.");
  });
}

/* sugestão: a IA combina alimentos da despensa e o app calcula as porções */
const homeFoods = () => foods.filter((f) => safeForMe(f.name) && pantry.some((p) => p.food_id === f.id && safeForMe(p.name)));
async function openSuggest(whole) {
  const kinds = left(await store.meals(me, atMidnight(new Date()), atMidnight(new Date(), 1)));
  const enough = homeFoods().length >= 2;
  sheet.innerHTML = `<form id="suggest-form"><div class="sheet-head"><h1>O que comer?</h1>
      <button type="button" class="icon" data-close aria-label="Fechar">×</button></div>
    ${enough ? `<label>Sugerir para<select name="kind">
        ${kinds.length > 1 ? `<option value="dia">O resto do dia (${kinds.map((k) => KINDS[k].toLowerCase()).join(" e ")})</option>` : ""}
        ${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${k === (whole && kinds.length > 1 ? "" : kinds[0] ?? guessKind()) ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <p class="hint">Leva em conta o que você já comeu hoje, o que costuma comer em cada refeição, a despensa e a sua meta.</p>
      <button class="primary" data-busy="Pensando…">Ver sugestões</button><div id="options"></div>`
    : `<p class="empty">Coloque pelo menos dois alimentos com dados nutricionais na despensa.</p>
      <button type="button" class="secondary" id="pantry">Abrir despensa</button>`}</form>`;
  if (!sheet.open) sheet.showModal();
}
async function suggest(f) {
  const now = new Date(), pick = f.kind.value;
  await busy($(".primary", f), async () => {
    const log = await store.meals(me, atMidnight(now, -30), atMidnight(now, 1));
    const todayMeals = log.filter((m) => new Date(m.eaten_at) >= atMidnight(now));
    const eaten = todayMeals.flatMap((m) => m.meal_items), pending = left(todayMeals);
    // O saldo é dividido com todas as refeições em aberto, mesmo quando se pede uma só.
    const kinds = pick === "dia" ? pending : [pick];
    const budget = budgetFor(todayMeals, result(me).target, kinds);
    const plan = kinds.map((kind) => {
      const { usual } = habits(log, kind, now);
      return { meal: kind, kcal: budget[kind], usual, foods: suitable(homeFoods(), kind, usual).slice(0, 80).map((x) => x.name) };
    }).filter((m) => m.foods.length >= 2);
    if (!plan.length) throw new Error("A despensa tem poucos alimentos para isso. Inclua mais alguns.");
    const { options } = await store.ai({ mode: "suggest", suggest: {
      meals: plan, recent: habits(log, "", now).recent, avoid: avoidOf(me),
      today: todayMeals.map((m) => ({ meal: m.kind, foods: m.meal_items.map((i) => i.name) })),
    } });
    if (!f.isConnected) return;
    if (!options.length) throw new Error("Não consegui montar uma sugestão agora. Tente de novo.");
    const safe = options.filter(isSafeOption);
    if (!safe.length) throw new Error("As sugestões continham algo da sua lista de alergias e foram descartadas. Tente de novo.");
    const fitted = safe.map((o) => fitOption(o, budget[o.meal]));
    const extra = sum(fitted.flatMap((o) => o.items), "kcal") + sum(eaten, "kcal");
    proposals = [];
    $("#options").innerHTML = fitted.map((o) => proposalHtml(o, kinds.length > 1)).join("")
      + (pick === "dia" ? `<p class="status">O dia fecharia em cerca de <b>${nf(Math.round(extra / 10) * 10)}</b> de ${nf(result(me).target)} kcal.</p>` : "");
  });
}
/** Pratos sugeridos na tela; o botão de registrar aponta para a posição nesta lista. */
let proposals = [];
function proposalHtml(o, showKind) {
  const n = proposals.push(o) - 1;
  const missing = pantry.length ? o.items.filter((i) => !atHome(i.food.id)).map((i) => i.food.name) : [];
  return `<section class="option">${showKind ? `<small>${KINDS[o.meal]}</small>` : ""}
    <h2>${esc(o.title)} <b>${nf(sum(o.items, "kcal"))} kcal</b></h2>
    <p>${o.items.map((i) => `${nf(i.grams)} g de ${esc(i.food.name)}`).join(", ")}. ${nf(sum(o.items, "protein_g"))} g de proteína.</p>
    ${missing.length ? `<p class="missing">Não está na despensa: ${esc(missing.join(", "))}.</p>` : ""}
    <p class="hint">${esc(o.tip)}</p><button type="button" class="secondary" data-option="${n}">Registrar quando comer</button>
    <button type="button" class="link center-btn" data-keep="${n}">Guardar como opção</button></section>`;
}
const isSafeOption = (o) => safeForMe([o.title, o.tip, ...o.items.map((i) => i.food)].join(" | "));
const fitOption = (o, budget) => ({ ...o, items: fitMeal(o.items.map((i) => ({ food: foodByName(i.food), grams: i.grams })), budget) });
function useOption(n) {
  const o = proposals[n];
  day = new Date();
  openReview("manual", o.items.map(({ food, ...i }) => ({ ...i, name: food.name })));
  draft.kind = o.meal; draft.when = localInput(new Date());
  drawReview();
}
async function shrink(file, max = 1024) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch {
    throw new Error("Não consegui abrir essa imagem. Tente uma foto em JPEG ou PNG.");
  }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}
/** A IA diz o que é e quanto pesa; as calorias vêm da tabela da casa sempre que o alimento está nela. */
const fromTable = (items) => items.map((i) => {
  const f = i.food && foodByName(i.food);
  return f && i.grams > 0 ? { ...i, name: f.name, ...portion(f, i.grams) } : i;
});
async function tellMeal(f) {
  const text = f.elements.text.value.trim();
  if (text.length < 3) return toast("Conte o que você comeu.");
  await busy($("button", f), async () => {
    const r = await store.ai({ mode: "text", text, foods: foods.map((x) => x.name) });
    if (!f.isConnected) return;
    if (!r.items.length) throw new Error("Não entendi quais alimentos foram. Tente dizer de outro jeito.");
    openReview("manual", fromTable(r.items), r.notes, true);
  });
}
/* ---------- perguntas ---------- */
let chat = []; // { q, a, options }; fica só na memória, não é salvo
const EXAMPLES = ["Monte um café da manhã com o que temos em casa", "O que posso jantar hoje?", "Crie uma opção de jantar com cuscuz e frango"];
function openAsk() {
  proposals = [];
  sheet.innerHTML = `<div class="sheet-head"><h1>Pedir à IA</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
    <div id="chat" aria-live="polite">${chat.map(({ q, a, options }) => `<p class="q">${esc(q)}</p><p class="a">${esc(a)}</p>${answerWarning(a)}${options.map((o) => proposalHtml(o, true)).join("")}`).join("")
      || `<div class="examples">${EXAMPLES.map((e) => `<button class="link" data-example="${e}">${e}</button>`).join("")}</div>`}</div>
    <form id="ask-form" class="tell"><label>Peça uma refeição ou pergunte algo<textarea name="question" rows="2" maxlength="500" required></textarea></label>
      <button class="primary" data-busy="Pensando…">Enviar</button></form>
    <p class="hint">A IA vê sua meta, o que você registrou, a despensa e suas alergias. Ela pode errar e não substitui um profissional. A conversa não fica salva.</p>`;
  if (!sheet.open) sheet.showModal();
  if (chat.length) [...sheet.querySelectorAll(".q")].at(-1).scrollIntoView({ block: "start" });
}
function answerWarning(text) {
  const a = allergyIn(text, avoidOf(me));
  return a ? `<p class="allergy">Atenção: a resposta cita algo da sua lista de alergias (${esc(a)}). Não coma isso.</p>` : "";
}
async function askContext() {
  const now = new Date(), target = result(me)?.target ?? null;
  const log = await store.meals(me, atMidnight(now, -30), atMidnight(now, 1));
  const today = log.filter((m) => new Date(m.eaten_at) >= atMidnight(now));
  const eaten = sum(today.flatMap((m) => m.meal_items), "kcal"), w = await week(me);
  return { today, context: {
    time: now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), target,
    eaten: { kcal: Math.round(eaten), protein_g: Math.round(sum(today.flatMap((m) => m.meal_items), "protein_g")),
      meals: today.map((m) => ({ meal: KINDS[m.kind], items: m.meal_items.map((i) => `${i.name}, ${nf(i.grams)} g, ${nf(i.kcal)} kcal`) })) },
    rest: target ? budgetFor(today, target) : null,
    week: { days_logged: w.logged, avg_kcal: w.kcal, avg_protein_g: w.protein_g },
    usual: Object.fromEntries(Object.keys(KINDS).map((k) => [KINDS[k], habits(log, k, now).usual.slice(0, 6).map((u) => u.food)])),
    pantry: homeFoods().slice(0, 60).map((f) => f.name), avoid: avoidOf(me),
    foods: foods.filter((f) => safeForMe(f.name)).slice(0, 120).map((f) => `${f.name}: ${nf(f.kcal)} kcal, ${nf(f.protein_g, 1)} g`),
  } };
}
async function askAI(f) {
  const question = f.question.value.trim(), asker = me;
  if (question.length < 3) return toast("Escreva sua pergunta.");
  // "Crie/cadastre uma opção..." vai direto para o cadastro de pratos.
  if (/\b(cri[ae]r?|cadastr\w*|adicion\w*)\b.*\b(opç(ão|ões)|opc(ao|oes)|pratos?)\b/i.test(question)) {
    return busy($(".primary", f), async () => {
      const r = await store.ai({ mode: "dishes", text: question, ...dishRequest() });
      if (f.isConnected) reviewDishes(r);
    });
  }
  await busy($(".primary", f), async () => {
    const { today, context } = await askContext();
    // A despensa é a regra; fora dela, só se a pessoa falar em comprar ou se houver pouca coisa em casa.
    const home = homeFoods(), shopping = /compr|mercado|feira|supermerc/i.test(question);
    const allowed = home.length >= 4 && !shopping ? home : foods.filter((x) => safeForMe(x.name));
    const history = chat.slice(-3).map(({ q, a, options }) => ({ question: q, answer: a, dishes: options.map((o) => o.title) }));
    const r = await store.ai({ mode: "ask", ask: { question, history, context },
      names: allowed.map((x) => x.name) });
    if (me !== asker) return;
    const target = context.target;
    const options = target ? r.options.filter(isSafeOption).map((o) =>
      fitOption(o, budgetFor(today, target, [o.meal])[o.meal])) : [];
    const dropped = r.options.length > 0 && !options.length && target;
    chat.push({ q: question, a: dropped ? "A sugestão continha algo da sua lista de alergias e foi descartada. Pergunte de novo." : r.answer, options });
    if (f.isConnected) openAsk();
  });
}

/* ---------- gravador ---------- */
const MAX_SECONDS = 120;
let recPurpose = "meal"; // "meal": registrar o que comeu; "dishes": cadastrar pratos
let rec = null; // { media, stream, chunks, seconds, timer, state }
const clock = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
function recorderHtml() {
  if (!rec) return `<button class="secondary" id="rec-start"><i class="rec-dot"></i>${recPurpose === "dishes" ? "Falar os pratos" : "Gravar"}</button>`;
  if (rec.state === "sending") return `<p class="rec-box" role="status">Ouvindo a gravação…</p>`;
  const paused = rec.state === "paused";
  return `<div class="rec-box"><p><i class="rec-dot ${paused ? "" : "live"}"></i>${paused ? "Pausado" : "Gravando"}
      <b id="rec-time">${clock(rec.seconds)}</b><small>de ${clock(MAX_SECONDS)}</small></p>
    <div class="two"><button class="secondary" id="rec-pause">${paused ? "Continuar" : "Pausar"}</button>
      <button class="primary" id="rec-stop">Finalizar</button></div>
    <button class="link center-btn" id="rec-cancel">Descartar</button></div>`;
}
const drawRecorder = () => { const box = $("#recorder"); if (box) box.innerHTML = recorderHtml(); };
function endRecorder() {
  if (!rec) return;
  clearInterval(rec.timer);
  rec.media.onstop = null;
  if (rec.media.state !== "inactive") rec.media.stop();
  rec.stream.getTracks().forEach((t) => t.stop()); // desliga o microfone
  rec = null;
}
async function startRecorder() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    throw new Error(e.name === "NotAllowedError" ? "O microfone está bloqueado. Libere nas permissões do navegador ou escreva o que comeu."
      : "Não consegui usar o microfone. Você pode escrever o que comeu.");
  }
  if (!sheet.open || !$("#recorder") || rec) return stream.getTracks().forEach((t) => t.stop());
  const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t));
  const media = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 });
  rec = { media, stream, type, chunks: [], seconds: 0, state: "recording" };
  media.ondataavailable = (e) => { if (e.data.size) rec?.chunks.push(e.data); };
  media.start(1000);
  rec.timer = setInterval(() => {
    if (rec.state !== "recording") return;
    rec.seconds += 1;
    const t = $("#rec-time");
    if (t) t.textContent = clock(rec.seconds);
    if (rec.seconds >= MAX_SECONDS) { toast("Chegou ao limite de 2 minutos."); finishRecorder(); }
  }, 1000);
  drawRecorder();
}
function pauseRecorder() {
  const resume = rec.state === "paused";
  resume ? rec.media.resume() : rec.media.pause();
  rec.state = resume ? "recording" : "paused";
  drawRecorder();
}
async function finishRecorder() {
  if (!rec || rec.state === "sending") return;
  const { media, chunks, type, seconds } = rec;
  clearInterval(rec.timer);
  if (seconds < 1) { endRecorder(); drawRecorder(); return toast("A gravação ficou curta demais."); }
  rec.state = "sending";
  const mine = rec;
  drawRecorder();
  try {
    await new Promise((done) => { media.onstop = done; media.stop(); });
    mine.stream.getTracks().forEach((t) => t.stop());
    const audio = await new Promise((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = () => fail(new Error("Não consegui ler a gravação."));
      reader.readAsDataURL(new Blob(chunks, { type }));
    });
    const forDishes = recPurpose === "dishes";
    const r = await store.ai({ mode: "audio", audio, ...(forDishes ? { purpose: "dishes", ...dishRequest() } : { foods: foods.map((f) => f.name) }) });
    if (rec !== mine) return; // a pessoa fechou ou descartou
    rec = null;
    if (forDishes) {
      if (r.dishes.length) return reviewDishes(r);
      drawRecorder();
      $("#tell-dishes").elements.text.value = r.transcript;
      return toast("Não identifiquei os pratos. Ajuste o texto e toque em Montar com a IA.");
    }
    if (!r.items.length) {
      drawRecorder();
      $("#tell").elements.text.value = r.transcript;
      return toast("Não identifiquei os alimentos. Confira o texto e toque em Calcular.");
    }
    openReview("manual", fromTable(r.items), `Você disse: “${r.transcript}” ${r.notes}`, true);
  } catch (e) {
    if (rec !== mine) return;
    rec = null;
    drawRecorder();
    toast(e.message);
  }
}
sheet.addEventListener("close", endRecorder);
document.addEventListener("visibilitychange", () => { if (document.hidden && rec?.state === "recording") pauseRecorder(); });

let analysis = 0;
async function analyze(file) {
  const id = ++analysis;
  const current = () => id === analysis && sheet.open;
  try {
    const image = await shrink(file);
    if (!current()) return;
    sheet.innerHTML = `<div class="sheet-head"><h1>Analisando a foto…</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
      <img class="shot" alt="Foto enviada" src="${image}"><p class="hint" role="status">Costuma levar alguns segundos.</p>`;
    const r = await store.ai({ mode: "meal", image, foods: foods.map((f) => f.name) });
    if (!current()) return;
    if (!r.items.length) { toast("Não encontrei comida nessa foto. Você pode digitar os alimentos."); return openReview("manual", [blank()]); }
    openReview("foto", fromTable(r.items), r.notes);
  } catch (e) {
    if (!current()) return;
    toast(e.message);
    openStart(startKind);
  }
}
const blank = () => ({ name: "", grams: "", kcal: "", protein_g: 0, carbs_g: 0, fat_g: 0 });
const foodByName = (name) => foods.find((f) => f.name.toLowerCase() === String(name).trim().toLowerCase());
/** Guarda os valores por grama, para recalcular quando a porção muda. */
function setRate(i) {
  const g = num(i.grams);
  i.rate = g > 0 && i.kcal !== "" ? Object.fromEntries(MACROS.map((k) => [k, num(i[k]) / g])) : null;
}
function openReview(source, items, notes = "", estimated = source === "foto") {
  endRecorder();
  items.forEach(setRate);
  const isToday = dayKey(day) === dayKey();
  const kind = startKind ?? (isToday ? guessKind() : "almoco");
  const d = isToday && kind === guessKind() ? new Date() : mealTime(kind, day);
  draft = { source, items, notes, estimated, kind, when: localInput(d), eaten: null };
  drawReview();
  loadEaten();
}
/** Reabre uma refeição registrada para corrigir ou acrescentar alimentos. */
function openMeal(id) {
  const m = shown.find((x) => x.id === id);
  endRecorder();
  const items = scaleItems(m.meal_items, 1);
  items.forEach(setRate);
  draft = { id, source: m.source, items, notes: "", estimated: false, kind: m.kind, when: localInput(new Date(m.eaten_at)), eaten: null };
  drawReview();
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  loadEaten();
}
/** Junta os alimentos de um prato pronto à refeição aberta. */
function addDish(id) {
  const d = dishes.find((x) => x.id === id);
  keepMeta();
  const more = scaleItems(d.items, portionOf(id)).map((i) => ({ ...i, extra: true }));
  more.forEach(setRate);
  draft.items = [...draft.items.filter((i) => i.name.trim()), ...more];
  drawReview();
  toast("Prato incluído. Falta salvar.");
}
function drawReview() {
  const d = draft;
  sheet.innerHTML = `<form id="review" novalidate>
    <div class="sheet-head"><h1>${d.dish ? (d.dish.id ? "Editar prato" : "Novo prato") : d.id ? "Editar refeição" : d.from ? esc(d.from.name) : d.estimated ? "Confira antes de salvar" : "Alimentos"}</h1>
      <button type="button" class="icon" data-close aria-label="Fechar">×</button></div>
    ${d.estimated ? `<p class="status total-plate">Este prato: cerca de <b id="plate-total"></b></p>
      <p class="alert">O peso é estimado e pode errar bastante, e as calorias vão junto. Corrija o que souber.${d.notes ? " " + esc(d.notes) : ""}</p>` : ""}
    ${d.dish ? `<label>Nome do prato<input name="dish_name" maxlength="80" value="${esc(d.dish.name)}" placeholder="Pão com ovo"></label>
      <label>Costuma ser<select name="kind"><option value="">Qualquer refeição</option>${Object.entries(KINDS).map(([k, l]) =>
        `<option value="${k}" ${k === d.dish.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <p class="hint tight">Ingredientes de uma porção. Diga o nome e a quantidade, e o app calcula as calorias. Inclua margarina e óleo.</p>`
    : `<div class="two meta"><label>Refeição<select name="kind">${Object.entries(KINDS).map(([k, l]) =>
      `<option value="${k}" ${k === d.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Quando<input type="datetime-local" name="when" value="${d.when}" max="${localInput(new Date(Date.now() + 6e4))}"></label></div>${d.from ? `
      <fieldset class="portion"><legend>Quanto você comeu</legend>${[[0.5, "Meia"], [1, "1 porção"], [1.5, "1 e meia"], [2, "2 porções"]].map(([k, l]) =>
        `<button type="button" data-portion="${k}" aria-pressed="${k === d.factor}">${l}</button>`).join("")}</fieldset>
      ${d.from.prep ? `<details class="prep"><summary>Modo de preparo</summary><p>${esc(d.from.prep)}</p></details>` : ""}` : ""}`}
    <ol class="items">${d.items.map((i, n) => `<li data-n="${n}">
      <label class="wide">Alimento<input data-f="name" maxlength="120" list="foods" autocomplete="off" value="${esc(i.name)}"></label>
      <label>Quantidade<input data-f="grams" maxlength="40" placeholder="50 g, 75 ml, 1 unidade" value="${esc(i.grams)}"></label>
      <label>kcal<input data-f="kcal" inputmode="decimal" placeholder="automático" ${d.dish ? "readonly tabindex=\"-1\"" : ""} value="${esc(i.kcal)}"></label>
      <button type="button" class="icon" data-remove="${n}" aria-label="Remover item ${n + 1}">×</button>
      ${i.confidence ? `<small class="wide ${i.confidence === "baixa" ? "low" : ""}">${esc(i.portion)} · confiança ${{ baixa: "baixa, confira", media: "média", alta: "alta" }[i.confidence]}</small>` : ""}
      <p class="wide allergy" data-allergy>${allergyNote(i.name)}</p>
      <div class="wide swap" data-swap="${n}">${swapSelect(i, n)}</div>
    </li>`).join("")}</ol>
    <datalist id="foods">${foods.map((f) => `<option value="${esc(f.name)}"></option>`).join("")}</datalist>
    <button type="button" class="link" id="add">+ Adicionar alimento</button>
    ${!d.dish && dishes.length ? `<select data-add-dish aria-label="Juntar um prato pronto"><option value="">+ Juntar um prato pronto…</option>${[...Object.entries(KINDS), [null, "Qualquer refeição"]].map(([k, l]) => {
      const list = dishes.filter((x) => (x.kind ?? null) === k);
      return list.length ? `<optgroup label="${l}">${list.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${allergyIn(dishText(x), avoidOf(me)) ? " (você não pode)" : ""}</option>`).join("")}</optgroup>` : "";
    }).join("")}</select>` : ""}
    ${d.dish ? `<label>Modo de preparo<textarea name="prep" rows="3" maxlength="1500" placeholder="Ex.: derreta a margarina, frite o ovo e monte no pão aquecido.">${esc(d.dish.prep)}</textarea></label>
      ${d.dish.id ? `<button type="button" class="link danger" id="del-dish">Apagar prato</button>` : ""}`
    : d.from ? "" : `<button type="button" class="link" id="to-dish">Guardar como prato pronto</button>`}
    <p class="status" id="preview" aria-live="polite"></p>
    <div class="save"><p>Total <b id="total"></b></p><button class="primary">${d.dish ? "Salvar prato" : d.id ? "Salvar alterações" : "Salvar refeição"}</button></div></form>`;
  drawTotal();
}
/** Quanto já foi comido no dia da refeição, para simular o total antes de salvar. */
async function loadEaten() {
  const mine = draft, d = new Date(draft.when);
  if (isNaN(d)) return;
  try {
    const eaten = sum((await store.meals(me, atMidnight(d), atMidnight(d, 1))).filter((m) => m.id !== mine.id).flatMap((m) => m.meal_items), "kcal");
    if (draft === mine) { draft.eaten = eaten; if ($("#total")) drawTotal(); }
  } catch { /* sem a prévia, o registro continua funcionando */ }
}
/** Trocas de mesmo valor calórico para um item que está na lista da casa. */
const allergyNote = (name) => { const a = allergyIn(name, avoidOf(me)); return a ? `Atenção: está na sua lista de alergias (${esc(a)}).` : ""; };
function swapSelect(i, n) {
  const f = foodByName(i.name), g = num(i.grams);
  const list = f && g > 0 ? equivalents(f, g, foods.filter((x) => safeForMe(x.name))) : [];
  return list.length ? `<select data-use="${n}" aria-label="Trocar item ${n + 1}"><option value="">Trocar por…</option>${list.map((e) =>
    `<option value="${esc(e.food.id)}">${nf(e.grams)} g de ${esc(e.food.name)}${e.lessProtein ? " (menos proteína)" : ""}</option>`).join("")}</select>` : "";
}
function useSwap(select) {
  const i = draft.items[select.dataset.use];
  const e = equivalents(foodByName(i.name), num(i.grams), foods).find((x) => x.food.id === select.value);
  if (!e) return;
  Object.assign(i, { name: e.food.name, grams: e.grams, ...portion(e.food, e.grams), confidence: null });
  setRate(i);
  keepMeta();
  drawReview();
}
const keepMeta = () => {
  const f = $("#review");
  if (draft.dish) Object.assign(draft.dish, { name: f.dish_name.value, kind: f.kind.value || null, prep: f.prep.value });
  else { draft.kind = f.kind.value; draft.when = f.when.value; }
};
const drawTotal = () => {
  const total = draft.items.reduce((t, i) => t + (num(i.kcal) || 0), 0);
  $("#total").textContent = `${nf(total)} kcal`;
  if (draft.estimated) $("#plate-total").textContent = `${nf(total)} kcal`;
  const target = result(me)?.target, after = Math.round(draft.eaten + total);
  $("#preview").textContent = target && draft.eaten !== null && total
    ? `Com esta refeição, o dia fica em ${nf(after)} de ${nf(target)} kcal: ${after <= target ? `sobram ${nf(target - after)}` : `${nf(after - target)} acima`}.` : "";
};
function editItem(input) {
  const li = input.closest("li"), i = draft.items[li.dataset.n], f = input.dataset.f;
  const kcal = $("[data-f=kcal]", li), qty = $("[data-f=grams]", li);
  i[f] = input.value;
  if (f === "name") {
    $("[data-allergy]", li).innerHTML = allergyNote(i.name);
    i.rate = null; i.confidence = null;
    i.kcal = ""; kcal.value = "";
  }
  const known = foodByName(i.name);
  if (f === "name" && known) {
    const g = (!isBlank(i.grams) && toGrams(i.grams, known)) || Number(known.unit_grams) || 100;
    Object.assign(i, { grams: g, ...portion(known, g) });
    setRate(i);
    qty.value = g;
    kcal.value = i.kcal;
  }
  if (f === "grams") {
    const g = toGrams(i.grams, known);
    if (g > 0 && i.rate) {
      i.grams = g;
      MACROS.forEach((k) => { i[k] = Math.round(i.rate[k] * g * 10) / 10; });
    } else if (i.rate || draft.dish) i.kcal = ""; // vazio ou medida caseira: recalcula ao sair do campo
    kcal.value = i.kcal;
  }
  if (f === "kcal") setRate(i);
  $("[data-swap]", li).innerHTML = swapSelect(i, Number(li.dataset.n));
  drawTotal();
}
const isBlank = (v) => String(v ?? "").trim() === "";
const needsCalc = (i) => !!i.name.trim() && (isBlank(i.kcal) || !(num(i.grams) > 0));
/** "50", "50 g", "75 ml", "0,5 kg" ou, para alimento com medida na lista, "2 unidades". null: só a IA resolve. */
function toGrams(text, food) {
  const m = /^(\d+(?:[.,]\d+)?|meia?|uma?|duas|dois)\s*([a-zà-ú ]*)$/i.exec(String(text).trim());
  if (!m) return null;
  const word = m[1].toLowerCase(), n = { mei: 0.5, meia: 0.5, um: 1, uma: 1, dois: 2, duas: 2 }[word] ?? num(word), unit = m[2].trim().toLowerCase();
  if (!/^\d/.test(word) && !unit) return null;
  if (!unit || /^(g|gr|gramas?|ml)$/.test(unit)) return n;
  if (/^(kg|quilos?|l|litros?)$/.test(unit)) return n * 1000;
  const one = (t) => t.replace(/\b(unidade|fatia|colher)(e?s)\b/g, "$1").replace(/^(un|und|unid)$/, "unidade");
  return food?.unit_grams && one(unit) === one(food.unit_label.toLowerCase()) ? n * Number(food.unit_grams) : null;
}
/** Calcula um ingrediente: pela tabela da casa quando dá, senão pela IA. Mantém o nome escrito pela pessoa. */
function calcItem(i) {
  i.pending ??= (async () => {
    const name = i.name.trim(), asked = `${name}|${i.grams}`, known = foodByName(name);
    const g = isBlank(i.grams) ? known && (Number(known.unit_grams) || 100) : toGrams(i.grams, known);
    let result;
    if (known && g > 0) result = { grams: g, ...portion(known, g) };
    else {
      const amount = isBlank(i.grams) ? "uma porção comum de " : g > 0 ? `${g} g de ` : `${String(i.grams).trim()} de `;
      const { items } = await store.ai({ mode: "text", text: `Um único alimento: ${amount}${name}`, foods: foods.map((f) => f.name) });
      const found = fromTable(items), grams = sum(found, "grams");
      if (!(grams > 0)) throw new Error(`Não reconheci "${name}". Confira o nome.`);
      const k = (g > 0 ? g : grams) / grams;
      result = { grams: Math.round(grams * k * 10) / 10, ...Object.fromEntries(MACROS.map((m) => [m, Math.round(sum(found, m) * k * 10) / 10])) };
    }
    if (`${i.name.trim()}|${i.grams}` !== asked) return; // a pessoa mudou enquanto calculava
    Object.assign(i, result);
    setRate(i);
  })().finally(() => { i.pending = null; });
  return i.pending;
}
/** Calcula assim que a pessoa termina de preencher nome e quantidade. */
async function autoCalc(input) {
  const li = input.closest("li"), mine = draft, i = draft.items[li.dataset.n];
  if (!needsCalc(i) || isBlank(i.grams)) return;
  const kcal = $("[data-f=kcal]", li);
  kcal.placeholder = "calculando…";
  try { await calcItem(i); } catch (e) { toast(e.message); }
  if (draft !== mine || !li.isConnected) return;
  kcal.placeholder = "automático";
  if (needsCalc(i)) return;
  const qty = $("[data-f=grams]", li);
  if (document.activeElement !== qty) qty.value = i.grams;
  kcal.value = i.kcal;
  $("[data-swap]", li).innerHTML = swapSelect(i, Number(li.dataset.n));
  drawTotal();
}
async function saveReview(form) {
  const unknown = draft.items.filter(needsCalc);
  if (unknown.length) {
    keepMeta();
    const mine = draft, btn = $(".primary", form);
    btn.dataset.busy = "Calculando…";
    return busy(btn, async () => {
      await Promise.all(unknown.map(calcItem));
      if (draft !== mine || !sheet.open) return;
      keepMeta();
      drawReview();
      toast("Calculei o que faltava. Confira e toque em salvar.");
    });
  }
  // Linhas em branco são ignoradas quando há outras preenchidas.
  if (draft.items.some((i) => i.name.trim())) {
    const filled = draft.items.filter((i) => i.name.trim());
    if (filled.length < draft.items.length) { keepMeta(); draft.items = filled; drawReview(); form = $("#review"); }
  }
  const items = draft.items.map((i) => ({
    name: i.name.trim(), grams: num(i.grams), kcal: num(i.kcal),
    protein_g: i.protein_g, carbs_g: i.carbs_g, fat_g: i.fat_g, raw: i,
  }));
  const bad = items.findIndex((i) => !i.name || !(i.grams > 0 && i.grams <= 5000) || i.raw.kcal === "" || !(i.kcal >= 0 && i.kcal <= 10000));
  if (!items.length) return toast("Adicione pelo menos um alimento.");
  if (bad >= 0) {
    toast(`Complete nome, gramas e kcal do item ${bad + 1}.`);
    return form.querySelector(`[data-n="${bad}"] input`).focus();
  }
  const clean = items.map(({ raw, ...i }) => i);
  if (draft.dish) return saveDish(form, clean);
  const when = new Date(form.when.value);
  if (isNaN(when)) return toast("Informe a data e a hora.");
  await busy($(".primary", form), async () => {
    const meal = { kind: form.kind.value, source: draft.source, eaten_at: when.toISOString(), items: clean };
    const edited = Boolean(draft.id);
    await (edited ? store.updateMeal({ id: draft.id, ...meal }) : store.saveMeal(meal));
    sheet.close();
    day = when; tab = "hoje"; who = me; insight = null;
    await draw();
    toast(edited ? "Alterações salvas." : "Refeição salva.");
  });
}

/* ---------- evolução ---------- */
function chart(weights) {
  if (weights.length < 2) return `<p class="empty">Com duas pesagens, a evolução aparece aqui.</p>`;
  const xs = weights.map((w) => Date.parse(w.measured_on)), ys = weights.map((w) => Number(w.weight_kg));
  const lo = Math.floor(Math.min(...ys) - 0.5), hi = Math.ceil(Math.max(...ys) + 0.5);
  const X = (v) => 34 + ((v - xs[0]) / (xs.at(-1) - xs[0])) * 276;
  const Y = (v) => 130 - ((v - lo) / (hi - lo)) * 112;
  const fmt = (s) => new Date(s + "T12:00").toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
  return `<svg class="chart" viewBox="0 0 320 156" role="img" aria-label="Peso de ${nf(ys[0], 1)} kg em ${fmt(weights[0].measured_on)} a ${nf(ys.at(-1), 1)} kg em ${fmt(weights.at(-1).measured_on)}">
    ${[lo, (lo + hi) / 2, hi].map((v) => `<line x1="34" x2="310" y1="${Y(v)}" y2="${Y(v)}"/><text x="28" y="${Y(v) + 4}" text-anchor="end">${nf(v, 1)}</text>`).join("")}
    <polyline points="${xs.map((x, i) => `${X(x)},${Y(ys[i])}`).join(" ")}"/>
    ${xs.map((x, i) => `<circle cx="${X(x)}" cy="${Y(ys[i])}" r="${i === xs.length - 1 ? 5 : 3}"/>`).join("")}
    <text x="34" y="152">${fmt(weights[0].measured_on)}</text><text x="310" y="152" text-anchor="end">${fmt(weights.at(-1).measured_on)}</text></svg>`;
}
async function week(id) {
  const meals = await store.meals(id, atMidnight(new Date(), -6), atMidnight(new Date(), 1));
  const target = result(id)?.target ?? null;
  const days = Array.from({ length: 7 }, (_, i) => dayKey(atMidnight(new Date(), i - 6)))
    .map((key) => ({ key, meals: meals.filter((m) => dayKey(new Date(m.eaten_at)) === key) }));
  // Hoje aparece no gráfico, mas fica fora das médias: o dia ainda não acabou.
  return { target, ...summarize(days.slice(0, -1), target), rows: summarize(days, target).rows };
}
async function viewProgress() {
  const w = await week(who), mine = who === me, { weights } = people[who];
  const top = Math.max(w.target ?? 0, ...w.rows.map((r) => r.kcal), 1);
  return `${switcher()}<header><h1>Últimos 7 dias</h1></header>
    <div class="bars" role="img" aria-label="${w.rows.map((r) => `${r.key.slice(8)}: ${r.logged ? nf(r.kcal) + " kcal" : "sem registro"}`).join("; ")}">
      ${w.target ? `<i style="bottom:${(w.target / top) * 100}%"><span>meta ${nf(w.target)}</span></i>` : ""}
      ${w.rows.map((r) => `<div><b style="height:${(r.kcal / top) * 100}%"></b></div>`).join("")}</div>
    <div class="bar-labels" aria-hidden="true">${w.rows.map((r) => `<span>${new Date(r.key + "T12:00").toLocaleDateString("pt-BR", { weekday: "short" }).slice(0, 3)}<br>${r.logged ? nf(r.kcal) : "–"}</span>`).join("")}</div>
    <dl class="figures"><div><dt>Média por dia</dt><dd>${w.logged ? nf(w.kcal) : "—"}</dd></div>
      <div><dt>Proteína média</dt><dd>${w.logged ? nf(w.protein_g) + " g" : "—"}</dd></div>
      <div class="goal"><dt>Perto da meta</dt><dd>${w.near === null ? "—" : `${w.near} de ${w.logged}`}</dd></div></dl>
    <p class="hint">As médias contam só os dias completos com registro, sem hoje. "Perto da meta" é até 10% para mais ou para menos.</p>
    ${!mine ? "" : insight ? `<section class="card read"><h2>Leitura da semana</h2><p>${esc(insight.summary)}</p>
        <ul>${insight.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
        <p class="hint">Texto gerado por IA a partir dos números acima. Pode errar e não substitui um profissional.</p></section>`
      : w.logged ? `<button class="secondary" id="insight" data-busy="Lendo a semana…">Ler minha semana com IA</button>` : ""}
    <header class="next"><h1>Peso</h1></header>${chart(weights)}
    ${mine ? `<form id="weight" class="card"><div class="two">
      <label>Peso (kg)<input name="kg" inputmode="decimal" required></label>
      <label>Data<input name="on" type="date" value="${dayKey()}" max="${dayKey()}" required></label></div>
      <button class="primary">Salvar pesagem</button></form>` : ""}
    <p class="hint">O peso oscila de um dia para o outro por água, sal e intestino. Olhe a linha ao longo das semanas.</p>
    <ul class="list">${weights.slice(-6).reverse().map((x) => `<li><span>${new Date(x.measured_on + "T12:00").toLocaleDateString("pt-BR")}</span><b>${nf(x.weight_kg, 1)} kg</b></li>`).join("")}</ul>`;
}
async function readWeek(btn) {
  await busy(btn, async () => {
    const { rows, ...w } = await week(me);
    // Só números e nomes de alimentos: nada que identifique a pessoa.
    const read = await store.ai({ mode: "week", week: {
      ...w, days: rows.slice(0, -1).filter((r) => r.logged).map(({ kcal, protein_g }) => ({ kcal, protein_g })),
      foods: foods.filter((f) => !f.groups.includes("outro") && safeForMe(f.name)).slice(0, 80).map((f) => f.name),
      avoid: avoidOf(me),
      pantry: homeFoods().slice(0, 60).map((f) => f.name),
    } });
    insight = { summary: safeForMe(read.summary) ? read.summary : "", points: read.points.filter(safeForMe) };
    if (!insight.summary && !insight.points.length) { insight = null; throw new Error("A leitura citou algo da sua lista de alergias e foi descartada. Tente de novo."); }
    if (tab === "evolucao" && who === me) await draw();
  });
}
async function saveWeight(f) {
  const kg = num(f.kg.value);
  if (!(kg >= 30 && kg <= 350)) return toast("Informe um peso entre 30 e 350 kg.");
  await busy($(".primary", f), async () => {
    await store.saveWeight({ measured_on: f.on.value, weight_kg: kg });
    await loadPerson(me);
    await draw();
    toast("Pesagem salva.");
  });
}

/* ---------- trocas e alimentos ---------- */
const atHome = (foodId) => pantry.some((p) => p.food_id === foodId);
const foodOptions = (cur) => Object.entries(GROUPS).map(([g, label]) => {
  const list = foods.filter((f) => f.groups[0] === g);
  return list.length ? `<optgroup label="${label}">${list.map((f) => `<option value="${esc(f.id)}" ${f.id === cur ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</optgroup>` : "";
}).join("");
function swapList() {
  const f = foods.find((x) => x.id === swap.id), g = num(swap.grams);
  if (!f || !(g > 0)) return `<p class="empty">Informe a quantidade em gramas.</p>`;
  const p = portion(f, g);
  const list = equivalents(f, g, foods.filter((x) => safeForMe(x.name))).sort((a, b) => atHome(b.food.id) - atHome(a.food.id));
  const unit = (x, grams) => (x.unit_grams ? ` (${nf(grams / x.unit_grams, 1)} ${esc(x.unit_label)})` : "");
  return `<p class="status">${nf(g)} g${unit(f, g)}: <b>${nf(p.kcal)} kcal</b> e ${nf(p.protein_g)} g de proteína</p>
    ${list.length ? `<ul class="list swaps">${list.map((e) => `<li><span>${esc(e.food.name)}${atHome(e.food.id) ? ` <em>em casa</em>` : ""}${cannotHtml(e.food.name)}${e.lessProtein ? `<small>${nf(e.lessProtein)} g a menos de proteína</small>` : ""}</span>
      <b>${nf(e.grams)} g<small>${unit(e.food, e.grams).replace(/[()]/g, "")}</small></b></li>`).join("")}</ul>` : `<p class="empty">Não há troca cadastrada para este alimento.</p>`}
    <p class="hint">Mesmas calorias, com o alimento pronto para comer. Fonte de ${esc(f.name)}: ${esc(f.source)}.</p>`;
}
async function viewSwaps() {
  if (!foods.some((f) => f.id === swap.id)) swap.id = (foodByName("Arroz branco cozido") ?? foods[0])?.id ?? null;
  return `<header><h1>Trocas</h1></header>
    <div class="card two meta rev"><label>Alimento<select id="swap-food">${foodOptions(swap.id)}</select></label>
      <label>Gramas<input id="swap-grams" inputmode="decimal" value="${esc(swap.grams)}"></label></div>
    <div id="swap-list">${swapList()}</div>
    <button class="link center-btn" data-food="">Cadastrar alimento</button>
    ${swap.id ? `<button class="link center-btn" data-food="${esc(swap.id)}">Editar o alimento escolhido</button>` : ""}`;
}
/* despensa */
const foodLink = (cur) => `<option value="">Sem dados nutricionais</option>${foodOptions(cur)}`;
function openPantry() {
  sheet.innerHTML = `<div class="sheet-head"><h1>Despensa</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
    <label class="photo small"><input type="file" id="pantry-photo" accept="image/*" multiple><strong>Ler prints ou fotos</strong>
      <span>Selecione todos de uma vez, até ${MAX_PRINTS}</span></label>
    <label class="photo small file"><input type="file" id="pantry-file" accept=".json,application/json"><strong>Carregar arquivo do Despensa-ai</strong>
      <span>O JSON de alimentos, sem usar IA</span></label>
    <form id="pantry-add" class="two meta rev"><label>Adicionar item<input name="name" maxlength="120" required></label>
      <button class="primary" data-busy="…">Incluir</button></form>
    ${pantry.length ? `<ul class="list pantry">${pantry.map((p) => {
      const f = foods.find((x) => x.id === p.food_id);
      return `<li><span>${esc(p.name)}${p.quantity ? ` · ${esc(p.quantity)}` : ""}${cannotHtml(p.name, f?.name)}<small>${f ? esc(f.name) : "Sem dados nutricionais"}</small></span>
        ${f ? "" : `<button class="link" data-new-food="${esc(p.name)}">Cadastrar</button>`}
        <button class="icon" data-pantry-del="${esc(p.id)}" aria-label="Tirar ${esc(p.name)}">×</button></li>`;
    }).join("")}</ul>` : `<p class="empty">Nada na despensa ainda.</p>`}`;
  if (!sheet.open) sheet.showModal();
}
const MAX_PRINTS = 12;
/** Junta os itens de vários prints; nomes repetidos viram um só. */
function mergeItems(lists) {
  const byName = new Map();
  for (const i of lists.flat()) {
    const key = i.name.toLowerCase().replace(/\s+/g, " ").trim(), old = byName.get(key);
    byName.set(key, old ? { ...old, quantity: old.quantity || i.quantity, food: old.food || i.food } : i);
  }
  return [...byName.values()].slice(0, 200);
}
async function readPantry(input) {
  const files = [...input.files].slice(0, MAX_PRINTS);
  if (input.files.length > MAX_PRINTS) toast(`Vou ler os primeiros ${MAX_PRINTS}. Envie os outros depois.`);
  const strong = $("strong", input.closest("label"));
  input.disabled = true;
  let done = 0, lastError = null;
  const progress = () => { strong.textContent = files.length > 1 ? `Lendo os prints… ${done} de ${files.length}` : "Lendo a imagem…"; };
  progress();
  const lists = files.map(() => []), queue = files.map((file, n) => ({ file, n })), names = foods.map((f) => f.name);
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      if (!input.isConnected || !sheet.open) return;
      try {
        lists[job.n] = (await store.ai({ mode: "pantry", image: await shrink(job.file, 2000), foods: names })).items;
        done += 1;
      } catch (e) { lastError = e; }
      progress();
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
    const items = mergeItems(lists);
    if (!input.isConnected || !sheet.open) return;
    if (!items.length) throw lastError ?? new Error("Não encontrei alimentos nessas imagens.");
    reviewPantry(items);
    if (lastError) toast(`Li ${done} de ${files.length}. Salve estes e envie de novo só os que faltaram.`);
  } catch (e) {
    toast(e.message);
    input.disabled = false; input.value = "";
    strong.textContent = "Ler prints ou fotos";
  }
}
/** Conferência dos itens lidos. full: veio do arquivo, que é a despensa completa, e sempre substitui tudo. */
function reviewPantry(items, full = false) {
  // O que já foi ligado à mão na despensa atual continua ligado.
  const known = (name) => pantry.find((p) => p.name.toLowerCase() === name.toLowerCase())?.food_id;
  sheet.innerHTML = `<form id="pantry-review"><div class="sheet-head"><h1>Confira os ${items.length} itens</h1>
      <button type="button" class="icon" data-close aria-label="Fechar">×</button></div>
    <ul class="list pantry">${items.map((i, n) => `<li><label class="check"><input type="checkbox" name="on" value="${n}" ${i.sure === false ? "" : "checked"}>
      <span>${esc(i.name)}${i.quantity ? ` · ${esc(i.quantity)}` : ""}${i.sure === false ? "<small>Sem segmento no Despensa-ai. Marque se for alimento.</small>" : ""}</span></label>
      <select aria-label="Alimento correspondente a ${esc(i.name)}">${foodLink(known(i.name) ?? foodByName(i.food)?.id)}</select></li>`).join("")}</ul>
    ${!pantry.length ? "" : full ? `<p class="alert">Ao salvar, os ${pantry.length} itens atuais da despensa são apagados e fica só esta lista.</p>`
      : `<label class="check"><input type="checkbox" name="replace"><span>Trocar a despensa inteira por esta lista</span></label>`}
    <button class="primary">${full ? "Substituir a despensa" : "Salvar na despensa"}</button></form>`;
  Object.assign($("#pantry-review"), { items, full });
}
async function readPantryFile(input) {
  try {
    if (input.files[0].size > 1e6) throw new Error("Arquivo grande demais para ser uma despensa.");
    const items = parsePantryFile(await input.files[0].text());
    if (input.isConnected && sheet.open) reviewPantry(items, true);
  } catch (e) { toast(e.message); input.value = ""; }
}
async function savePantry(f, items, replace) {
  if (!items.length) return toast("Marque pelo menos um item.");
  await busy($(".primary", f), async () => {
    await store.savePantry(items, replace);
    pantry = await store.pantry();
    openPantry();
    await draw();
  });
}
const savePantryReview = (f) => savePantry(f, [...f.querySelectorAll("li")].filter((li) => $("input", li).checked).map((li) => {
  const { name, quantity } = f.items[$("input", li).value];
  return { name, quantity, food_id: $("select", li).value || null };
}), f.full || !!f.replace?.checked);
function addPantry(f) {
  const name = f.elements.name.value.trim();
  if (!name) return;
  return savePantry(f, [{ name, quantity: "", food_id: guessFood(name)?.id ?? null }], false);
}
/** Liga "arroz" a "Arroz branco cozido"; só quando o começo do nome bate com um único alimento. */
function guessFood(name) {
  const hits = foods.filter((f) => f.name.toLowerCase().startsWith(name.toLowerCase()));
  return foodByName(name) ?? (hits.length === 1 ? hits[0] : null);
}

async function viewPantry() {
  return `<header><h1>Despensa</h1></header>
    <p class="hint tight">O que vocês têm em casa. As ideias da IA saem daqui.</p>
    <button class="primary" id="pantry">${pantry.length ? "Atualizar a despensa" : "Preencher a despensa"}</button>
    ${pantry.length ? `<ul class="list pantry">${pantry.map((p) => {
      const f = foods.find((x) => x.id === p.food_id);
      return `<li><span>${esc(p.name)}${cannotHtml(p.name, f?.name)}</span><b>${esc(p.quantity)}</b></li>`;
    }).join("")}</ul>` : ""}`;
}
let editing = null;
function openFood(f) {
  editing = f;
  const v = (k) => esc(f?.[k] ?? "");
  sheet.innerHTML = `<form id="food" novalidate><div class="sheet-head"><h1>${f?.id ? "Editar alimento" : "Novo alimento"}</h1>
      <button type="button" class="icon" data-close aria-label="Fechar">×</button></div>
    ${f?.id ? "" : `<label class="photo small"><input type="file" id="label-photo" accept="image/*"><strong>Ler a foto do rótulo</strong><span>A IA preenche e você confere</span></label>`}
    <label>Nome<input name="name" maxlength="120" value="${v("name")}"></label>
    <label>Grupo de troca<select name="group">${Object.entries(GROUPS).map(([k, l]) => `<option value="${k}" ${k === (f?.groups?.[0] ?? "carbo") ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <p class="hint">Valores por 100 g:</p>
    <div class="two">${[["kcal", "kcal"], ["protein_g", "Proteína (g)"], ["carbs_g", "Carboidrato (g)"], ["fat_g", "Gordura (g)"]].map(([k, l]) =>
      `<label>${l}<input name="${k}" inputmode="decimal" value="${v(k)}"></label>`).join("")}</div>
    <div class="two"><label>Medida caseira<input name="unit_label" maxlength="40" placeholder="fatia" value="${v("unit_label")}"></label>
      <label>Gramas da medida<input name="unit_grams" inputmode="decimal" value="${v("unit_grams")}"></label></div>
    <button class="primary">Salvar alimento</button>
    ${f?.id ? `<button type="button" class="link danger" id="del-food">Apagar alimento</button>` : ""}</form>`;
  if (!sheet.open) sheet.showModal();
}
async function readLabel(input) {
  const strong = $("strong", input.closest("label"));
  input.disabled = true;
  strong.textContent = "Lendo o rótulo…";
  const form = input.form;
  try {
    const { group, remaining, ...r } = await store.ai({ mode: "label", image: await shrink(input.files[0], 1600) });
    if (form.isConnected) { openFood({ ...r, pantryName: editing?.pantryName, groups: [group], source: "Rótulo" }); toast("Confira os valores com o rótulo antes de salvar."); }
  } catch (e) {
    toast(e.message);
    input.disabled = false; input.value = "";
    strong.textContent = "Ler a foto do rótulo";
  }
}
async function saveFood(f) {
  const v = Object.fromEntries(new FormData(f)), n = (k) => num(v[k] || 0);
  if (!v.name.trim()) return toast("Informe o nome do alimento.");
  if (v.kcal === "" || !(n("kcal") >= 0 && n("kcal") <= 900)) return toast("Informe as kcal por 100 g, de 0 a 900.");
  if (["protein_g", "carbs_g", "fat_g"].some((k) => !(n(k) >= 0 && n(k) <= 100))) return toast("Proteína, carboidrato e gordura vão de 0 a 100 g.");
  const unit = n("unit_grams");
  if (!(unit >= 0 && unit <= 2000)) return toast("Confira as gramas da medida caseira.");
  const row = {
    name: v.name.trim(), kcal: n("kcal"), protein_g: n("protein_g"), carbs_g: n("carbs_g"), fat_g: n("fat_g"),
    groups: [v.group, ...(editing?.id && editing.groups[0] === v.group ? editing.groups.slice(1) : [])],
    unit_label: unit ? v.unit_label.trim() || "medida" : null, unit_grams: unit || null,
    source: editing?.source ?? "Cadastro",
  };
  if (editing?.id) row.id = editing.id;
  await busy($(".primary", f), async () => {
    await store.saveFood(row);
    foods = await store.foods();
    swap.id = foodByName(row.name)?.id ?? swap.id;
    const item = pantry.find((p) => !p.food_id && p.name === editing?.pantryName);
    if (item) { await store.savePantry([{ name: item.name, quantity: item.quantity, food_id: swap.id }], false); pantry = await store.pantry(); }
    sheet.close();
    await draw();
    toast("Alimento salvo.");
  });
}

/* ---------- perfil ---------- */
async function viewProfile() {
  const { profile, weights } = people[me];
  const p = profile ?? { goal: "perder", activity: 1.2 };
  const r = result(me);
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? "selected" : ""}>${l}</option>`).join("");
  return `<header><h1>${profile ? "Perfil e meta" : "Vamos começar"}</h1></header>
    ${r ? `${r.tdee ? `<dl class="figures">
      <div><dt>Metabolismo basal</dt><dd>${nf(r.bmr)}</dd></div><div><dt>Gasto estimado</dt><dd>${nf(r.tdee)}</dd></div>
      <div class="goal"><dt>Meta diária</dt><dd>${r.target ? nf(r.target) : "—"}</dd></div></dl>
      <p class="hint">Em kcal por dia, com o peso mais recente. IMC ${nf(r.bmi, 1)}. O gasto real costuma variar centenas de kcal em torno da fórmula.</p>` : ""}
      ${r.plan && !r.plan.active ? alertsHtml(r) : ""}` : ""}
    <form id="profile" class="card">
      <div class="two"><label>Sexo biológico<select name="sex" required><option value="">Escolha</option>${opt([["F", "Feminino"], ["M", "Masculino"]], p.sex)}</select></label>
      <label>Nascimento<input type="date" name="birth_date" value="${esc(p.birth_date ?? "")}" min="1905-01-01" max="${dayKey()}" required></label></div>
      <div class="two"><label>Altura (cm)<input name="height_cm" inputmode="decimal" value="${p.height_cm ? esc(Number(p.height_cm)) : ""}" required></label>
      ${weights.length ? "" : `<label>Peso hoje (kg)<input name="kg" inputmode="decimal" required></label>`}</div>
      <label>Atividade física<select name="activity">${opt(ACTIVITY, Number(p.activity))}</select></label>
      <label>Objetivo<select name="goal" id="goal">${opt([["perder", "Perder peso"], ["manter", "Manter o peso"]], p.goal)}</select></label>
      <div class="two" id="goal-plan" ${p.goal === "perder" ? "" : "hidden"}>
        <label>Quantos kg<input name="goal_kg" inputmode="decimal" value="${esc(nf(p.goal_kg ?? 1.5, 1))}"></label>
        <label>Em quantos dias<input name="goal_days" inputmode="numeric" value="${esc(p.goal_days ?? 40)}"></label></div>
      <label>Alergias ou o que você não pode comer<input name="avoid" maxlength="300" required placeholder="Ex.: amendoim, leite. Ou: nenhuma"
        value="${esc(profile ? (profile.avoid ?? []).join(", ") || "nenhuma" : "")}"></label>
      <p class="hint tight">O app tira isso das sugestões e avisa nos registros, mas não lê ingredientes nem contaminação. Confira sempre o rótulo e o preparo.</p>
      <div id="plan-preview" aria-live="polite"></div>
      <label class="check"><input type="checkbox" name="needs_professional" ${p.needs_professional ? "checked" : ""}>
        <span>Estou grávida ou amamentando, tenho ou tive transtorno alimentar, ou tenho uma doença ou uso um remédio que afeta peso ou alimentação.
        <small>Guardamos só esta marca, sem perguntar qual. Com ela, o app não sugere meta. Quem divide o app com você também vê este perfil.</small></span></label>
      <button class="primary">Salvar perfil</button></form>
    <p class="hint">Estimativas para adultos. Não substituem avaliação de médico ou nutricionista.</p>
    ${isDemo ? "" : `<button class="secondary" id="out">Sair</button>`}
    ${profile ? `<button class="link danger" id="wipe">Apagar meus dados</button>` : ""}`;
}
/** Mostra o déficit sugerido enquanto a pessoa preenche, antes de salvar. */
function previewPlan() {
  const f = $("#profile"), box = $("#plan-preview");
  if (!f || !box) return;
  const v = Object.fromEntries(new FormData(f));
  const kg = Number(people[me].weights.at(-1)?.weight_kg ?? num(v.kg ?? "")), height = num(v.height_cm);
  const goal_kg = num(v.goal_kg), goal_days = num(v.goal_days), lose = v.goal === "perder";
  box.innerHTML = "";
  if (!v.sex || !v.birth_date || !(height >= 120 && height <= 230) || !(kg >= 30 && kg <= 350)) return;
  if (lose && !(goal_kg >= 0.5 && goal_kg <= 10 && goal_days >= 14 && goal_days <= 365)) return;
  const r = calculate({ ...v, height_cm: height, needs_professional: f.needs_professional.checked,
    goal_kg, goal_days, goal_start: dayKey(), goal_start_kg: kg }, kg);
  box.innerHTML = `${r.target ? `<p class="suggestion">${r.deficit > 0 ? `Déficit sugerido: <b>${nf(r.deficit)} kcal por dia</b>` : "Sem déficit: manter o peso"}
    <span>Gasto estimado de ${nf(r.tdee)}, meta de <b>${nf(r.target)} kcal</b></span></p>` : ""}${alertsHtml(r)}`;
}
async function saveProfile(f) {
  const v = Object.fromEntries(new FormData(f));
  const height = num(v.height_cm), kg = num(v.kg);
  if (!(height >= 120 && height <= 230)) return toast("Informe a altura em centímetros, entre 120 e 230.");
  if ("kg" in v && !(kg >= 30 && kg <= 350)) return toast("Informe um peso entre 30 e 350 kg.");
  const avoid = parseAvoid(v.avoid);
  if (!v.avoid.trim()) return toast("Informe as alergias ou escreva nenhuma.");
  if (avoid.length > 20) return toast("Informe até 20 itens nas alergias.");
  const goal_kg = num(v.goal_kg), goal_days = num(v.goal_days), lose = v.goal === "perder";
  if (lose && !(goal_kg >= 0.5 && goal_kg <= 10)) return toast("O objetivo pode ir de 0,5 a 10 kg.");
  if (lose && !(Number.isInteger(goal_days) && goal_days >= 14 && goal_days <= 365)) return toast("O prazo pode ir de 14 a 365 dias.");
  // Mudar quilos ou prazo, ou salvar depois do fim, começa um plano novo hoje.
  const { profile: old, weights } = people[me];
  const keep = lose && old?.goal === "perder" && Number(old.goal_kg) === goal_kg && Number(old.goal_days) === goal_days && planStatus(old, 0).active;
  const plan = !lose ? { goal_kg: null, goal_days: null, goal_start: null, goal_start_kg: null }
    : { goal_kg, goal_days, goal_start: keep ? old.goal_start : dayKey(), goal_start_kg: keep ? old.goal_start_kg : weights.at(-1)?.weight_kg ?? kg };
  await busy($(".primary", f), async () => {
    await store.saveProfile({
      sex: v.sex, birth_date: v.birth_date, height_cm: height, activity: Number(v.activity),
      goal: v.goal, ...plan, avoid, needs_professional: f.needs_professional.checked,
    });
    if ("kg" in v) await store.saveWeight({ measured_on: dayKey(), weight_kg: kg });
    await loadPerson(me);
    await draw();
    scrollTo(0, 0);
    toast("Perfil salvo.");
  });
}

/* ---------- eventos ---------- */
function ask(title, text, action) {
  const d = $("#confirm");
  d.innerHTML = `<form method="dialog"><h2>${title}</h2><p>${text}</p><div class="two">
    <button class="secondary" value="no">Cancelar</button><button class="primary" value="yes">${action}</button></div></form>`;
  d.returnValue = "no";
  d.showModal();
  return new Promise((r) => d.addEventListener("close", () => r(d.returnValue === "yes"), { once: true }));
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  try {
    if (b.dataset.tab) { tab = b.dataset.tab; who = me; if (tab === "hoje") day = new Date(); await draw(); scrollTo(0, 0); }
    else if (b.dataset.who) { who = b.dataset.who; await draw(); }
    else if (b.id === "ask") openAsk();
    else if (b.dataset.example) { const t = $("#ask-form").question; t.value = b.dataset.example; t.focus(); }
    else if (b.id === "rec-start") await startRecorder();
    else if (b.id === "rec-pause") pauseRecorder();
    else if (b.id === "rec-stop") await finishRecorder();
    else if (b.id === "rec-cancel") { endRecorder(); drawRecorder(); }
    else if (b.id === "pantry") openPantry();
    else if (b.id === "suggest") await openSuggest(false);
    else if (b.dataset.skip) { setSkipped([...skipped(), b.dataset.skip]); await draw(); }
    else if (b.id === "unskip") { setSkipped([]); await draw(); }
    else if (b.id === "suggest-day") await openSuggest(true);
    else if (b.dataset.option) useOption(b.dataset.option);
    else if (b.dataset.newFood) openFood({ name: b.dataset.newFood, pantryName: b.dataset.newFood });
    else if (b.dataset.pantryDel) { await store.deletePantry(b.dataset.pantryDel); pantry = await store.pantry(); openPantry(); await draw(); }
    else if (b.id === "insight") await readWeek(b);
    else if (b.dataset.food !== undefined) openFood(foods.find((f) => f.id === b.dataset.food));
    else if (b.id === "del-food") {
      if (await ask("Apagar alimento?", "Ele sai da lista dos dois. As refeições já salvas não mudam.", "Apagar")) {
        await store.deleteFood(editing.id); [foods, pantry] = await Promise.all([store.foods(), store.pantry()]); sheet.close(); await draw();
      }
    }
    else if (b.id === "new") openStart();
    else if (b.dataset.log) openStart(b.dataset.log);
    else if (b.dataset.day) { day = atMidnight(day, Number(b.dataset.day)); await draw(); }
    else if (b.dataset.auth) { authMode = b.dataset.auth; drawAuth(); }
    else if (b.hasAttribute("data-close")) goBack();
    else if (b.id === "manual") openReview("manual", [blank()]);
    else if (b.dataset.meal) openMeal(b.dataset.meal);
    else if (b.dataset.keep) await keepOption(b);
    else if (b.dataset.dish) { leave(); useDish(b.dataset.dish); sheet.scrollTop = 0; }
    else if (b.dataset.dishEdit) { leave(); openDish(dishes.find((d) => d.id === b.dataset.dishEdit)); sheet.scrollTop = 0; }
    else if (b.dataset.portion) setPortion(Number(b.dataset.portion));
    else if (b.id === "all-dishes") { leave(); find = { q: "" }; openDishes(); }
    else if (b.dataset.dishTab) { find = { q: "", kind: b.dataset.dishTab }; $("#dish-q").value = ""; drawDishes(); }
    else if (b.id === "write") {
      const box = $("#tell") ?? $("#create");
      box.hidden = !box.hidden;
      b.setAttribute("aria-expanded", String(!box.hidden));
      if (!box.hidden) $("#tell")?.elements.text.focus();
    }
    else if (b.id === "new-dish") { leave(); openDish(); sheet.scrollTop = 0; }
    else if (b.id === "to-dish") { keepMeta(); openDish({ kind: draft.kind }, draft.items); }
    else if (b.id === "del-dish") {
      if (await ask("Apagar prato?", "Ele sai da lista dos dois. As refeições já registradas não mudam.", "Apagar")) {
        await store.deleteDish(draft.dish.id); dishes = await store.dishes(); openDishes();
      }
    }
    else if (b.id === "add") { keepMeta(); draft.items.push({ ...blank(), extra: true }); drawReview(); sheet.querySelector("li:last-child input").focus(); }
    else if (b.dataset.remove) { keepMeta(); draft.items.splice(b.dataset.remove, 1); drawReview(); }
    else if (b.dataset.del) {
      if (await ask("Apagar refeição?", "Ela sai do total do dia e não dá para recuperar.", "Apagar")) { await store.deleteMeal(b.dataset.del); await draw(); }
    } else if (b.id === "wipe") {
      if (await ask("Apagar seus dados?", "Perfil, pesagens e refeições serão apagados de vez. Seu login continua existindo.", "Apagar tudo")) {
        await store.deleteAll(); insight = null; await load(); toast("Dados apagados.");
      }
    } else if (b.id === "out") await store.signOut();
  } catch (err) { toast(err.message); }
});
document.addEventListener("submit", (e) => {
  const run = { auth: submitAuth, review: saveReview, weight: saveWeight, profile: saveProfile, food: saveFood, "suggest-form": suggest, tell: tellMeal, "ask-form": askAI, "tell-dishes": tellDishes, "dishes-review": saveDishes, "pantry-add": addPantry, "pantry-review": savePantryReview }[e.target.id];
  if (!run) return;
  e.preventDefault();
  run(e.target);
});
document.addEventListener("input", (e) => {
  if (e.target.dataset.f) editItem(e.target);
  if (e.target.form?.id === "profile") previewPlan();
  if (e.target.id === "dish-q") { find.q = e.target.value; drawDishes(); }
  if (e.target.id === "swap-grams") { swap.grams = e.target.value; $("#swap-list").innerHTML = swapList(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "photo" && t.files[0]) analyze(t.files[0]);
  if (t.id === "pantry-photo" && t.files[0]) readPantry(t);
  if (t.id === "pantry-file" && t.files[0]) readPantryFile(t);
  if (t.id === "label-photo" && t.files[0]) readLabel(t);
  if (t.id === "swap-food") { swap = { id: t.value, grams: foods.find((f) => f.id === t.value).unit_grams ?? 100 }; draw(); }
  if (t.dataset.f === "grams" || t.dataset.f === "name") autoCalc(t);
  if (t.dataset.use) useSwap(t);
  if (t.dataset.addDish !== undefined && t.value) addDish(t.value);
  if (t.name === "kind" && t.form?.id === "review" && !draft.dish) {
    // Mudou a refeição: o horário acompanha.
    t.form.when.value = localInput(mealTime(t.value, new Date(t.form.when.value || Date.now())));
    keepMeta();
  }
  if (t.name === "when" && t.form?.id === "review") { keepMeta(); loadEaten(); }
  if (t.id === "goal") $("#goal-plan").hidden = t.value !== "perder";
});

/* ---------- início ---------- */
$("#demo").hidden = !isDemo;
try {
  store = await createStore();
  store.onAuth(async (event, u) => {
    if (event === "PASSWORD_RECOVERY") { me = u.id; authMode = "nova"; return drawAuth(); }
    if (authMode === "nova" && u) return;
    if (!u) {
      me = who = insight = null; chat = []; members = []; foods = []; pantry = []; dishes = []; people = {}; tab = "hoje"; authMode = "entrar";
      if (sheet.open) sheet.close();
      return drawAuth();
    }
    if (me === u.id) return; // renovação de token: nada a redesenhar
    me = u.id;
    try { await load(); } catch (e) { me = null; main.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  });
} catch (e) {
  console.error(e);
  main.innerHTML = `<p class="empty">Não foi possível conectar. Verifique a internet e recarregue.</p>`;
}
if (!isDemo && "serviceWorker" in navigator) {
  // Versão nova instalada: recarrega, a não ser que haja um registro em andamento.
  const hadVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadVersion && !sheet.open) location.reload(); });
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
}
