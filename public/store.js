import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

export const isDemo = !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY;

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const AUTH_ERRORS = {
  invalid_credentials: "E-mail ou senha incorretos.",
  email_not_confirmed: "Confirme seu e-mail pelo link que enviamos antes de entrar.",
  user_already_exists: "Esse e-mail já tem conta. Tente entrar.",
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
    signUp: async (email, password) =>
      ok(await db.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } })),
    signOut: async () => ok(await db.auth.signOut({ scope: "local" })),
    resetPassword: async (email) => ok(await db.auth.resetPasswordForEmail(email, { redirectTo })),
    setPassword: async (password) => ok(await db.auth.updateUser({ password })),
    profile: async () => ok(await db.from("profiles").select("*").maybeSingle()),
    saveProfile: async (p) => ok(await db.from("profiles").upsert({ ...p, updated_at: new Date().toISOString() })),
    weights: async () =>
      ok(await db.from("weights").select("measured_on,weight_kg").order("measured_on", { ascending: false }).limit(90))
        .reverse(),
    saveWeight: async (w) => ok(await db.from("weights").upsert(w, { onConflict: "user_id,measured_on" })),
    meals: async (from, to) =>
      ok(await db.from("meals").select("id,kind,source,eaten_at,meal_items(name,grams,kcal,protein_g,carbs_g,fat_g)")
        .gte("eaten_at", from.toISOString()).lt("eaten_at", to.toISOString()).order("eaten_at")),
    saveMeal: async (m) =>
      ok(await db.rpc("save_meal", { p_kind: m.kind, p_source: m.source, p_eaten_at: m.eaten_at, p_items: m.items })),
    deleteMeal: async (id) => ok(await db.from("meals").delete().eq("id", id)),
    analyze: async (image) => {
      const { data, error } = await db.functions.invoke("analyze-meal", { body: { image } });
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
  const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return dayKey(d); };
  const item = (name, grams, kcal, protein_g, carbs_g, fat_g) => ({ name, grams, kcal, protein_g, carbs_g, fat_g });
  let n = 0;
  let profile = {
    sex: "F", birth_date: "1992-05-14", height_cm: 165, activity: 1.375, goal: "leve", needs_professional: false,
  };
  let weights = [[35, 74.6], [28, 74.1], [21, 74.3], [14, 73.5], [7, 73.2], [1, 72.9]]
    .map(([d, weight_kg]) => ({ measured_on: ago(d), weight_kg }));
  let meals = [
    { id: "d1", kind: "cafe", source: "manual", eaten_at: at(7, 30), meal_items: [
      item("Cuscuz de milho", 150, 168, 3.3, 38, 1.1), item("Ovo mexido", 100, 155, 12, 1.5, 11),
      item("Café com leite", 200, 76, 3.8, 6, 4)] },
  ];
  return {
    onAuth: (cb) => setTimeout(() => cb("INITIAL_SESSION", { email: "demo" })),
    signOut: async () => {},
    profile: async () => profile,
    saveProfile: async (p) => { profile = p; },
    weights: async () => weights,
    saveWeight: async (w) => {
      weights = [...weights.filter((x) => x.measured_on !== w.measured_on), w]
        .sort((a, b) => a.measured_on.localeCompare(b.measured_on));
    },
    meals: async (from, to) =>
      meals.filter((m) => new Date(m.eaten_at) >= from && new Date(m.eaten_at) < to)
        .sort((a, b) => a.eaten_at.localeCompare(b.eaten_at)),
    saveMeal: async ({ items, ...m }) => { meals.push({ ...m, id: "n" + ++n, meal_items: items }); },
    deleteMeal: async (id) => { meals = meals.filter((m) => m.id !== id); },
    analyze: async () => {
      await new Promise((r) => setTimeout(r, 900));
      return {
        notes: "Resultado de exemplo: na demonstração, a sua foto não é enviada nem analisada.",
        items: [
          { ...item("Arroz branco cozido", 120, 154, 3, 33.7, 0.2), portion: "4 colheres de sopa", confidence: "alta" },
          { ...item("Feijão carioca", 100, 76, 4.8, 13.6, 0.5), portion: "1 concha", confidence: "alta" },
          { ...item("Frango grelhado", 110, 175, 35.2, 0, 2.8), portion: "1 filé médio", confidence: "media" },
          { ...item("Salada com azeite", 80, 62, 0.8, 3.2, 5.2), portion: "1 pires", confidence: "baixa" },
        ],
      };
    },
    deleteAll: async () => { profile = null; weights = []; meals = []; },
  };
}

export const createStore = async () => (isDemo ? demoStore() : supabaseStore());
