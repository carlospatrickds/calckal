import { ACTIVITY, calculate } from "./calc.js";
import { createStore, dayKey, isDemo } from "./store.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (n, d = 0) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: d });
const num = (v) => Number(String(v).trim().replace(",", "."));
const KINDS = { cafe: "Café da manhã", almoco: "Almoço", lanche: "Lanche", jantar: "Jantar" };
const sum = (items, k) => items.reduce((t, i) => t + Number(i[k] || 0), 0);

const main = $("main");
let store, user = null, tab = "hoje", day = new Date(), profile = null, weights = [], draft = null, drawId = 0;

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
    entrar: ["Entrar", "Entrar"], criar: ["Criar conta", "Criar conta"],
    recuperar: ["Recuperar senha", "Enviar link"], nova: ["Nova senha", "Salvar senha"],
  }[authMode];
  document.body.classList.add("out");
  main.innerHTML = `<form class="auth" id="auth">
    <h1>${text[0]}</h1>
    ${authMode !== "nova" ? `<label>E-mail<input name="email" type="email" autocomplete="email" required></label>` : ""}
    ${authMode !== "recuperar" ? `<label>Senha<input name="password" type="password" minlength="8" required
      autocomplete="${authMode === "entrar" ? "current-password" : "new-password"}"></label>` : ""}
    ${authMode === "criar" ? `<p class="hint">Este app é para maiores de 18 anos.</p>` : ""}
    <button class="primary" data-busy="Aguarde…">${text[1]}</button>
    ${authMode === "entrar"
      ? `<button type="button" class="link" data-auth="criar">Criar conta</button>
         <button type="button" class="link" data-auth="recuperar">Esqueci a senha</button>`
      : authMode !== "nova" ? `<button type="button" class="link" data-auth="entrar">Já tenho conta</button>` : ""}
  </form>`;
}
async function submitAuth(f) {
  const { email, password } = Object.fromEntries(new FormData(f));
  await busy($(".primary", f), async () => {
    if (authMode === "entrar") await store.signIn(email, password);
    if (authMode === "criar") {
      const { session } = await store.signUp(email, password);
      if (!session) { authMode = "entrar"; drawAuth(); toast("Enviamos um link para confirmar seu e-mail."); }
    }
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
async function load() {
  document.body.classList.remove("out");
  [profile, weights] = await Promise.all([store.profile(), store.weights()]);
  if (!profile || !weights.length) tab = "perfil";
  await draw();
}
async function draw() {
  const id = ++drawId;
  document.querySelectorAll("nav [data-tab]").forEach((b) =>
    b.toggleAttribute("aria-current", b.dataset.tab === tab));
  const html = await { hoje: viewDay, peso: viewWeight, perfil: viewProfile }[tab]();
  if (id === drawId) main.innerHTML = html;
}
const result = () => (profile && weights.length ? calculate(profile, weights.at(-1).weight_kg) : null);
const alertsHtml = (r) => (r?.alerts ?? []).map((a) => `<p class="alert">${esc(a)}</p>`).join("");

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
async function viewDay() {
  const meals = await store.meals(atMidnight(day), atMidnight(day, 1));
  const r = result();
  const items = meals.flatMap((m) => m.meal_items);
  const isToday = dayKey(day) === dayKey();
  const label = isToday ? "Hoje" : day.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" });
  return `<header class="day">
      <button class="icon" data-day="-1" aria-label="Dia anterior">‹</button><h1>${label}</h1>
      <button class="icon" data-day="1" aria-label="Próximo dia" ${isToday ? "disabled" : ""}>›</button>
    </header>
    ${plate(meals, r?.target)}
    <dl class="macros">${[["protein_g", "Proteína"], ["carbs_g", "Carboidrato"], ["fat_g", "Gordura"]]
      .map(([k, l]) => `<div><dt>${l}</dt><dd>${nf(sum(items, k))} g</dd></div>`).join("")}</dl>
    ${alertsHtml(r)}
    ${meals.length ? `<ul class="meals">${meals.map((m) => `<li>
        <i class="dot ${m.kind}"></i>
        <div><h2>${KINDS[m.kind]} <time>${new Date(m.eaten_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></h2>
        <p>${m.meal_items.map((i) => esc(i.name)).join(", ")}</p></div>
        <b>${nf(sum(m.meal_items, "kcal"))}</b>
        <button class="icon" data-del="${esc(m.id)}" aria-label="Apagar ${KINDS[m.kind]}">×</button></li>`).join("")}</ul>`
      : `<p class="empty">Nenhuma refeição neste dia. Toque em Registrar para começar.</p>`}`;
}

/* ---------- registrar ---------- */
const sheet = $("#sheet");
function openStart() {
  draft = null;
  sheet.innerHTML = `<div class="sheet-head"><h1>Registrar refeição</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
    <label class="photo"><input type="file" id="photo" accept="image/*"><strong>Usar uma foto</strong>
      <span>A IA sugere os alimentos e você confere</span></label>
    <button class="secondary" id="manual">Digitar os alimentos</button>
    <p class="hint">A foto é reduzida no aparelho e enviada à OpenAI só para a análise. Ela não é guardada neste app.
      Evite fotos com rostos ou documentos.</p>`;
  if (!sheet.open) sheet.showModal();
}
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch {
    throw new Error("Não consegui abrir essa imagem. Tente uma foto em JPEG ou PNG.");
  }
  const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}
let analysis = 0;
async function analyze(file) {
  const id = ++analysis;
  const current = () => id === analysis && sheet.open;
  try {
    const image = await shrink(file);
    if (!current()) return;
    sheet.innerHTML = `<div class="sheet-head"><h1>Analisando a foto…</h1><button class="icon" data-close aria-label="Fechar">×</button></div>
      <img class="shot" alt="Foto enviada" src="${image}"><p class="hint" role="status">Costuma levar alguns segundos.</p>`;
    const r = await store.analyze(image);
    if (!current()) return;
    if (!r.items.length) { toast("Não encontrei comida nessa foto. Você pode digitar os alimentos."); return openReview("manual", [blank()]); }
    openReview("foto", r.items, r.notes);
  } catch (e) {
    if (!current()) return;
    toast(e.message);
    openStart();
  }
}
const blank = () => ({ name: "", grams: "", kcal: "", protein_g: 0, carbs_g: 0, fat_g: 0 });
const MACROS = ["kcal", "protein_g", "carbs_g", "fat_g"];
/** Guarda os valores por grama, para recalcular quando a porção muda. */
function setRate(i) {
  const g = num(i.grams);
  i.rate = g > 0 && i.kcal !== "" ? Object.fromEntries(MACROS.map((k) => [k, num(i[k]) / g])) : null;
}
function openReview(source, items, notes = "") {
  items.forEach(setRate);
  const d = dayKey(day) === dayKey() ? new Date() : new Date(atMidnight(day).setHours(12));
  draft = { source, items, notes, kind: guessKind(d.getHours()), when: localInput(d) };
  drawReview();
}
function drawReview() {
  const d = draft;
  sheet.innerHTML = `<form id="review" novalidate>
    <div class="sheet-head"><h1>${d.source === "foto" ? "Confira antes de salvar" : "Alimentos"}</h1>
      <button type="button" class="icon" data-close aria-label="Fechar">×</button></div>
    ${d.source === "foto" ? `<p class="alert">Peso e calorias são estimados pela imagem e podem errar bastante. Corrija o que souber.${d.notes ? " " + esc(d.notes) : ""}</p>` : ""}
    <div class="two meta"><label>Refeição<select name="kind">${Object.entries(KINDS).map(([k, l]) =>
      `<option value="${k}" ${k === d.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Quando<input type="datetime-local" name="when" value="${d.when}" max="${localInput(new Date(Date.now() + 6e4))}"></label></div>
    <ol class="items">${d.items.map((i, n) => `<li data-n="${n}">
      <label class="wide">Alimento<input data-f="name" maxlength="120" value="${esc(i.name)}"></label>
      <label>Gramas<input data-f="grams" inputmode="decimal" value="${esc(i.grams)}"></label>
      <label>kcal<input data-f="kcal" inputmode="decimal" value="${esc(i.kcal)}"></label>
      <button type="button" class="icon" data-remove="${n}" aria-label="Remover item ${n + 1}">×</button>
      ${i.confidence ? `<small class="wide ${i.confidence === "baixa" ? "low" : ""}">${esc(i.portion)} · confiança ${{ baixa: "baixa, confira", media: "média", alta: "alta" }[i.confidence]}</small>` : ""}
    </li>`).join("")}</ol>
    <button type="button" class="link" id="add">+ Adicionar alimento</button>
    <div class="save"><p>Total <b id="total"></b></p><button class="primary">Salvar refeição</button></div></form>`;
  drawTotal();
}
const drawTotal = () => { $("#total").textContent = `${nf(draft.items.reduce((t, i) => t + (num(i.kcal) || 0), 0))} kcal`; };
function editItem(input) {
  const li = input.closest("li");
  const i = draft.items[li.dataset.n];
  const f = input.dataset.f;
  i[f] = input.value;
  if (f === "grams" && i.rate && num(i.grams) > 0) {
    MACROS.forEach((k) => { i[k] = Math.round(i.rate[k] * num(i.grams) * 10) / 10; });
    $("[data-f=kcal]", li).value = i.kcal;
  }
  if (f === "kcal") setRate(i);
  drawTotal();
}
async function saveReview(form) {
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
  const when = new Date(form.when.value);
  if (isNaN(when)) return toast("Informe a data e a hora.");
  await busy($(".primary", form), async () => {
    await store.saveMeal({
      kind: form.kind.value, source: draft.source, eaten_at: when.toISOString(),
      items: items.map(({ raw, ...i }) => i),
    });
    sheet.close();
    day = when; tab = "hoje";
    await draw();
    toast("Refeição salva.");
  });
}

/* ---------- peso ---------- */
function chart() {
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
async function viewWeight() {
  return `<header><h1>Peso</h1></header>${chart()}
    <form id="weight" class="card"><div class="two">
      <label>Peso (kg)<input name="kg" inputmode="decimal" required placeholder="72,5"></label>
      <label>Data<input name="on" type="date" value="${dayKey()}" max="${dayKey()}" required></label></div>
      <button class="primary">Salvar pesagem</button></form>
    <p class="hint">O peso oscila de um dia para o outro por água, sal e intestino. Olhe a linha ao longo das semanas.</p>
    <ul class="list">${weights.slice(-10).reverse().map((w) => `<li><span>${new Date(w.measured_on + "T12:00").toLocaleDateString("pt-BR")}</span><b>${nf(w.weight_kg, 1)} kg</b></li>`).join("")}</ul>`;
}
async function saveWeight(f) {
  const kg = num(f.kg.value);
  if (!(kg >= 30 && kg <= 350)) return toast("Informe um peso entre 30 e 350 kg.");
  await busy($(".primary", f), async () => {
    await store.saveWeight({ measured_on: f.on.value, weight_kg: kg });
    weights = await store.weights();
    await draw();
    toast("Pesagem salva.");
  });
}

/* ---------- perfil ---------- */
async function viewProfile() {
  const p = profile ?? { goal: "manter", activity: 1.2 };
  const r = result();
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? "selected" : ""}>${l}</option>`).join("");
  return `<header><h1>${profile ? "Perfil e meta" : "Vamos começar"}</h1></header>
    ${r ? `${r.tdee ? `<dl class="figures">
      <div><dt>Metabolismo basal</dt><dd>${nf(r.bmr)}</dd></div><div><dt>Gasto estimado</dt><dd>${nf(r.tdee)}</dd></div>
      <div class="goal"><dt>Meta diária</dt><dd>${r.target ? nf(r.target) : "—"}</dd></div></dl>
      <p class="hint">Em kcal por dia, com o peso mais recente. IMC ${nf(r.bmi, 1)}. O gasto real costuma variar centenas de kcal em torno da fórmula.</p>` : ""}
      ${alertsHtml(r)}` : ""}
    <form id="profile" class="card">
      <div class="two"><label>Sexo biológico<select name="sex" required><option value="">Escolha</option>${opt([["F", "Feminino"], ["M", "Masculino"]], p.sex)}</select></label>
      <label>Nascimento<input type="date" name="birth_date" value="${esc(p.birth_date ?? "")}" min="1905-01-01" max="${dayKey()}" required></label></div>
      <div class="two"><label>Altura (cm)<input name="height_cm" inputmode="decimal" value="${p.height_cm ? esc(Number(p.height_cm)) : ""}" required></label>
      ${weights.length ? "" : `<label>Peso hoje (kg)<input name="kg" inputmode="decimal" required></label>`}</div>
      <label>Atividade física<select name="activity">${opt(ACTIVITY, Number(p.activity))}</select></label>
      <label>Objetivo<select name="goal">${opt([["manter", "Manter o peso"], ["leve", "Déficit leve (10%)"], ["moderado", "Déficit moderado (20%, até 500 kcal)"]], p.goal)}</select></label>
      <label class="check"><input type="checkbox" name="needs_professional" ${p.needs_professional ? "checked" : ""}>
        <span>Estou grávida ou amamentando, tenho ou tive transtorno alimentar, ou tenho uma doença ou uso um remédio que afeta peso ou alimentação.
        <small>Guardamos só esta marca, sem perguntar qual. Com ela, o app não sugere meta.</small></span></label>
      <button class="primary">Salvar perfil</button></form>
    <p class="hint">Estimativas para adultos. Não substituem avaliação de médico ou nutricionista.</p>
    ${isDemo ? "" : `<button class="secondary" id="out">Sair</button>`}
    ${profile ? `<button class="link danger" id="wipe">Apagar meus dados</button>` : ""}`;
}
async function saveProfile(f) {
  const v = Object.fromEntries(new FormData(f));
  const height = num(v.height_cm), kg = num(v.kg);
  if (!(height >= 120 && height <= 230)) return toast("Informe a altura em centímetros, entre 120 e 230.");
  if ("kg" in v && !(kg >= 30 && kg <= 350)) return toast("Informe um peso entre 30 e 350 kg.");
  await busy($(".primary", f), async () => {
    await store.saveProfile({
      sex: v.sex, birth_date: v.birth_date, height_cm: height, activity: Number(v.activity),
      goal: v.goal, needs_professional: f.needs_professional.checked,
    });
    if ("kg" in v) await store.saveWeight({ measured_on: dayKey(), weight_kg: kg });
    [profile, weights] = await Promise.all([store.profile(), store.weights()]);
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
    if (b.dataset.tab) { tab = b.dataset.tab; if (tab === "hoje") day = new Date(); await draw(); scrollTo(0, 0); }
    else if (b.id === "new") openStart();
    else if (b.dataset.day) { day = atMidnight(day, Number(b.dataset.day)); await draw(); }
    else if (b.dataset.auth) { authMode = b.dataset.auth; drawAuth(); }
    else if (b.hasAttribute("data-close")) sheet.close();
    else if (b.id === "manual") openReview("manual", [blank()]);
    else if (b.id === "add") { draft.kind = $("#review").kind.value; draft.when = $("#review").when.value; draft.items.push(blank()); drawReview(); sheet.querySelector("li:last-child input").focus(); }
    else if (b.dataset.remove) { draft.kind = $("#review").kind.value; draft.when = $("#review").when.value; draft.items.splice(b.dataset.remove, 1); drawReview(); }
    else if (b.dataset.del) {
      if (await ask("Apagar refeição?", "Ela sai do total do dia e não dá para recuperar.", "Apagar")) { await store.deleteMeal(b.dataset.del); await draw(); }
    } else if (b.id === "wipe") {
      if (await ask("Apagar seus dados?", "Perfil, pesagens e refeições serão apagados de vez. Seu login continua existindo.", "Apagar tudo")) {
        await store.deleteAll(); await load(); toast("Dados apagados.");
      }
    } else if (b.id === "out") await store.signOut();
  } catch (err) { toast(err.message); }
});
document.addEventListener("submit", (e) => {
  const run = { auth: submitAuth, review: saveReview, weight: saveWeight, profile: saveProfile }[e.target.id];
  if (!run) return;
  e.preventDefault();
  run(e.target);
});
document.addEventListener("input", (e) => { if (e.target.dataset.f) editItem(e.target); });
document.addEventListener("change", (e) => { if (e.target.id === "photo" && e.target.files[0]) analyze(e.target.files[0]); });

/* ---------- início ---------- */
$("#demo").hidden = !isDemo;
try {
  store = await createStore();
  store.onAuth(async (event, u) => {
    if (event === "PASSWORD_RECOVERY") { user = u; authMode = "nova"; return drawAuth(); }
    if (authMode === "nova" && u) return;
    if (!u) { user = null; profile = null; weights = []; tab = "hoje"; authMode = "entrar"; if (sheet.open) sheet.close(); return drawAuth(); }
    if (user) return; // renovação de token: nada a redesenhar
    user = u;
    try { await load(); } catch (e) { user = null; main.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  });
} catch (e) {
  console.error(e);
  main.innerHTML = `<p class="empty">Não foi possível conectar. Verifique a internet e recarregue.</p>`;
}
if (!isDemo && "serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js");
