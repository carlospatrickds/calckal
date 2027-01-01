import { portion } from "./calc.js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

export const isDemo = !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY;

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const AUTH_ERRORS = {
  invalid_credentials: "E-mail ou senha incorretos.",
  email_not_confirmed: "Confirme seu e-mail pelo link que enviamos antes de entrar.",
  weak_password: "Senha fraca. Use pelo menos 8 caracteres.",
  over_email_send_rate_limit: "Muitos e-mails enviados. Espere um pouco e tente de novo.",
};

async function supabaseStore() {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  const ok = ({ data, error }) => {
    if (error) {
      console.error(error);
      throw new Error(AUTH_ERRORS[error.code] ?? "Não foi possível concluir. Verifique a conexão e tente de novo.");
    }
    return data;
  };
  const redirectTo = location.origin + location.pathname;
  return {
    onAuth: (cb) => db.auth.onAuthStateChange((event, session) => setTimeout(() => cb(event, session?.user ?? null))),
    signIn: async (email, password) => ok(await db.auth.signInWithPassword({ email, password })),
    signOut: async () => ok(await db.auth.signOut({ scope: "local" })),
    resetPassword: async (email) => ok(await db.auth.resetPasswordForEmail(email, { redirectTo })),
    setPassword: async (password) => ok(await db.auth.updateUser({ password })),
    members: async () => ok(await db.from("household_members").select("user_id,name").order("name")),
    foods: async () => ok(await db.from("foods").select("*").order("name")),
    saveFood: async (f) => {
      const r = await db.from("foods").upsert(f);
      if (r.error?.code === "23505") throw new Error("Já existe um alimento com esse nome.");
      return ok(r);
    },
    deleteFood: async (id) => ok(await db.from("foods").delete().eq("id", id)),
    dishes: async () => ok(await db.from("dishes").select("id,name,kind,prep,items").order("name"))
      // Ordem numérica: "Opção 2" vem antes de "Opção 10".
      .sort((a, b) => /^opção \d/i.test(b.name) - /^opção \d/i.test(a.name) || a.name.localeCompare(b.name, "pt-BR", { numeric: true })),
    saveDish: async (d) => {
      const r = await db.from("dishes").upsert({ ...d, updated_at: new Date().toISOString() });
      if (r.error?.code === "23505") throw new Error("Já existe um prato com esse nome.");
      return ok(r);
    },
    deleteDish: async (id) => ok(await db.from("dishes").delete().eq("id", id)),
    pantry: async () => ok(await db.from("pantry_items").select("id,name,quantity,food_id").order("name")),
    savePantry: async (items, replace) => ok(await db.rpc("save_pantry", { p_items: items, p_replace: replace })),
    deletePantry: async (id) => ok(await db.from("pantry_items").delete().eq("id", id)),
    profile: async (uid) => ok(await db.from("profiles").select("*").eq("user_id", uid).maybeSingle()),
    saveProfile: async (p) => ok(await db.from("profiles").upsert({ ...p, updated_at: new Date().toISOString() })),
    weights: async (uid) =>
      ok(await db.from("weights").select("measured_on,weight_kg").eq("user_id", uid).order("measured_on", { ascending: false }).limit(90))
        .reverse(),
    saveWeight: async (w) => ok(await db.from("weights").upsert(w, { onConflict: "user_id,measured_on" })),
    meals: async (uid, from, to) =>
      ok(await db.from("meals").select("id,kind,source,eaten_at,meal_items(name,grams,kcal,protein_g,carbs_g,fat_g)").eq("user_id", uid)
        .gte("eaten_at", from.toISOString()).lt("eaten_at", to.toISOString()).order("eaten_at")),
    saveMeal: async (m) =>
      ok(await db.rpc("save_meal", { p_kind: m.kind, p_source: m.source, p_eaten_at: m.eaten_at, p_items: m.items })),
    updateMeal: async (m) =>
      ok(await db.rpc("update_meal", { p_id: m.id, p_kind: m.kind, p_eaten_at: m.eaten_at, p_items: m.items })),
    deleteMeal: async (id) => ok(await db.from("meals").delete().eq("id", id)),
    ai: async (request) => {
      const { data, error } = await db.functions.invoke("analyze-meal", { body: request });
      if (error) {
        const body = await error.context?.json?.().catch(() => null);
        throw new Error(body?.error ?? "A análise falhou agora. Tente de novo ou registre manualmente.");
      }
      return data;
    },
    deleteAll: async () => {
      const { user } = ok(await db.auth.getUser());
      for (const t of ["meals", "weights", "profiles"]) ok(await db.from(t).delete().eq("user_id", user.id));
    },
  };
}

function demoStore() {
  const ago = (n, h = 12, m = 0) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, m, 0, 0); return d; };
  const food = (name, group, kcal, protein_g, carbs_g, fat_g, unit_label = null, unit_grams = null) =>
    ({ id: name, name, groups: group.split(" "), kcal, protein_g, carbs_g, fat_g, unit_label, unit_grams, source: "TACO" });
  let foods = [
    food("Arroz branco cozido", "carbo", 128.3, 2.5, 28.1, 0.2), food("Macaxeira cozida", "carbo", 125.4, 0.6, 30.1, 0.3),
    food("Cuscuz de milho cozido", "carbo", 113.5, 2.2, 25.3, 0.7), food("Batata-doce cozida", "carbo", 76.8, 0.6, 18.4, 0.1),
    food("Cará cozido", "carbo", 77.6, 1.5, 18.9, 0.1), food("Pão francês", "carbo", 299.8, 8, 58.6, 3.1, "unidade", 50),
    food("Ovo de galinha cozido", "proteina recheio", 145.7, 13.3, 0.6, 9.5, "unidade", 50),
    food("Peito de frango grelhado sem pele", "proteina", 159.2, 32, 0, 2.5), food("Coxa de frango cozida sem pele", "proteina", 167.4, 26.9, 0, 5.9),
    food("Fígado bovino grelhado", "proteina", 225, 29.9, 4.2, 9), food("Queijo coalho", "recheio", 373, 24.5, 0.7, 30.3),
    food("Requeijão cremoso", "recheio", 257, 9.6, 2.4, 23.4, "colher de sopa", 30),
    food("Feijão carioca cozido", "feijao", 76.4, 4.8, 13.6, 0.5), food("Feijão-fradinho cozido", "feijao", 78, 5.1, 13.5, 0.6),
    food("Banana-prata", "fruta", 98.2, 1.3, 26, 0.1, "unidade", 70), food("Mamão formosa", "fruta", 45.3, 0.8, 11.6, 0.1),
    food("Cenoura cozida", "verdura", 29.9, 0.9, 6.7, 0.2), food("Leite integral", "outro", 60, 3.2, 4.5, 3.3),
  ];
  const item = (name, grams) => ({ name, grams, ...portion(foods.find((f) => f.name.startsWith(name)), grams) });
  const people = { a: { k: 1, kg: 74.6 }, b: { k: 1.4, kg: 92.3 } };
  let n = 0;
  const profiles = {
    a: { sex: "F", birth_date: "1992-05-14", height_cm: 165, activity: 1.375, needs_professional: false, avoid: ["amendoim"],
      goal: "perder", goal_kg: 1.5, goal_days: 40, goal_start: dayKey(ago(9)), goal_start_kg: 73.3 },
    b: { sex: "M", birth_date: "1990-02-03", height_cm: 178, activity: 1.2, needs_professional: false, avoid: ["fígado"],
      goal: "perder", goal_kg: 1.5, goal_days: 40, goal_start: dayKey(ago(9)), goal_start_kg: 91 },
  };
  const weights = {}, meals = {};
  for (const [id, { k, kg }] of Object.entries(people)) {
    weights[id] = [[35, 0], [28, 0.5], [21, 0.3], [14, 1.1], [7, 1.4], [1, 1.7]]
      .map(([d, less]) => ({ measured_on: dayKey(ago(d)), weight_kg: Math.round((kg - less) * 10) / 10 }));
    meals[id] = [];
    const add = (d, kind, h, ...items) => meals[id].push({
      id: "d" + ++n, kind, source: "manual", eaten_at: ago(d, h, 30).toISOString(),
      meal_items: items.map(([name, g]) => item(name, Math.round((g * k) / 5) * 5)),
    });
    for (let d = 6; d >= 0; d--) {
      if (d === 4) continue;
      add(d, "cafe", 7, ["Leite", 200], ["Pão", 50], [d % 2 ? "Queijo" : "Ovo", d % 2 ? 30 : 100]);
      if (!d) break;
      add(d, "almoco", 12, [d % 2 ? "Arroz" : "Macaxeira", 130], ["Feijão car", 120], ["Peito", 120], ["Cenoura", 80]);
      add(d, "lanche", 16, ["Banana", 140], ["Mamão", 150 + d * 20]);
      add(d, "jantar", 19, [d % 3 ? "Cuscuz" : "Batata", 180], [d % 2 ? "Coxa" : "Ovo", 110]);
    }
  }
  let pantry = [["Arroz", "2 kg", "Arroz branco cozido"], ["Ovos", "12", "Ovo de galinha cozido"], ["Cuscuz", "1 pacote", "Cuscuz de milho cozido"]]
    .map(([name, quantity, food_id]) => ({ id: name, name, quantity, food_id }));
  let dishes = [{ id: "p1", name: "Pão com ovo", kind: "cafe", prep: "Mexa o ovo na frigideira e sirva no pão aquecido.", items: [item("Pão", 50), item("Ovo", 50)] },
    { id: "p2", name: "Cuscuz com queijo", kind: "jantar", prep: "", items: [item("Cuscuz", 150), item("Queijo", 30)] }]
    .map((d) => ({ ...d, items: d.items.map((i) => ({ ...i, name: foods.find((f) => f.name.startsWith(i.name)).name })) }));
  const sleep = () => new Promise((r) => setTimeout(r, 700));
  return {
    onAuth: (cb) => setTimeout(() => cb("INITIAL_SESSION", { id: "a" })),
    members: async () => [{ user_id: "a", name: "Pessoa A" }, { user_id: "b", name: "Pessoa B" }],
    foods: async () => foods,
    saveFood: async (f) => { foods = [...foods.filter((x) => x.id !== f.id), { ...f, id: f.id ?? "f" + ++n }]; },
    deleteFood: async (id) => { foods = foods.filter((f) => f.id !== id); },
    dishes: async () => dishes,
    saveDish: async (d) => { dishes = [...dishes.filter((x) => x.id !== d.id), { ...d, id: d.id ?? "p" + ++n }]; },
    deleteDish: async (id) => { dishes = dishes.filter((d) => d.id !== id); },
    pantry: async () => pantry,
    savePantry: async (items, replace) => {
      const names = new Set(items.map((i) => i.name.toLowerCase()));
      pantry = [...(replace ? [] : pantry.filter((p) => !names.has(p.name.toLowerCase()))), ...items.map((i) => ({ ...i, id: i.name }))];
    },
    deletePantry: async (id) => { pantry = pantry.filter((p) => p.id !== id); },
    profile: async (uid) => profiles[uid],
    saveProfile: async (p) => { profiles.a = p; },
    weights: async (uid) => weights[uid],
    saveWeight: async (w) => {
      weights.a = [...weights.a.filter((x) => x.measured_on !== w.measured_on), w]
        .sort((a, b) => a.measured_on.localeCompare(b.measured_on));
    },
    meals: async (uid, from, to) =>
      meals[uid].filter((m) => new Date(m.eaten_at) >= from && new Date(m.eaten_at) < to)
        .sort((a, b) => a.eaten_at.localeCompare(b.eaten_at)),
    saveMeal: async ({ items, ...m }) => { meals.a.push({ ...m, id: "n" + ++n, meal_items: items }); },
    updateMeal: async ({ id, items, ...m }) => { Object.assign(meals.a.find((x) => x.id === id), m, { meal_items: items }); },
    deleteMeal: async (id) => { meals.a = meals.a.filter((m) => m.id !== id); },
    ai: async ({ mode, suggest, purpose }) => {
      await sleep();
      if (mode === "week") return {
        summary: "Texto de exemplo: na demonstração, a IA não é consultada.",
        points: ["Aqui aparecem a constância dos registros e a proteína da semana.", "E trocas possíveis com os alimentos da lista da casa."],
      };
      if (mode === "dishes" || purpose === "dishes") return { transcript: "exemplo", notes: "", dishes: ["Peito", "Coxa"].map((c, n) => ({
        meal: "almoco", number: n ? 0 : 1, title: `arroz com ${c.toLowerCase()} (exemplo)`, prep: "Na demonstração, a IA não é consultada.",
        items: ["Arroz", c].map((name) => { const f = foods.find((x) => x.name.startsWith(name)); return { ...item(name, 100), name: f.name, food: f.name, portion: "", confidence: "alta" }; }) })) };
      if (mode === "ask") return { answer: "Resposta de exemplo: na demonstração, a IA não é consultada. No app, ela monta a refeição com a sua meta, o que você comeu hoje e a despensa.",
        options: [{ meal: "jantar", title: "Cuscuz com ovo (exemplo)", tip: "Cozinhe o ovo enquanto o cuscuz fica no vapor.",
          items: [{ food: "Cuscuz de milho cozido", grams: 150 }, { food: "Ovo de galinha cozido", grams: 100 }, { food: "Cenoura cozida", grams: 80 }] }] };
      if (mode === "suggest") return { options: suggest.meals.map(({ meal }) => ({
        meal, title: "Cuscuz com ovo (exemplo)", tip: "Na demonstração, a IA não é consultada e o prato é sempre este.",
        items: [{ food: "Cuscuz de milho cozido", grams: 150 }, { food: "Ovo de galinha cozido", grams: 100 }] })) };
      if (mode === "pantry") return { items: [
        { name: "Macaxeira (exemplo)", quantity: "1 kg", food: "Macaxeira cozida" }, { name: "Goiabada (exemplo)", quantity: "1", food: "" }] };
      if (mode === "label") return { name: "Produto de exemplo", group: "outro", kcal: 250, protein_g: 5, carbs_g: 40, fat_g: 8 };
      const of = (name, g, portionText, confidence, full = foods.find((f) => f.name.startsWith(name))?.name) => ({ ...item(name, g), name: full, food: full, portion: portionText, confidence });
      return {
        transcript: "arroz, feijão, frango e cenoura (exemplo)",
        notes: "Resultado de exemplo: na demonstração, nada do que você envia é analisado.",
        items: [of("Arroz", 120, "4 colheres de sopa", "alta"), of("Feijão car", 100, "1 concha", "alta"),
          of("Peito", 110, "1 filé médio", "media"), of("Cenoura", 60, "2 colheres de sopa", "baixa")],
      };
    },
    deleteAll: async () => { profiles.a = null; weights.a = []; meals.a = []; },
  };
}

export const createStore = async () => (isDemo ? demoStore() : supabaseStore());
