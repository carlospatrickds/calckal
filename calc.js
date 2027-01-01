// Cálculo energético. Estimativa populacional, não prescrição.

export const ACTIVITY = [
  [1.2, "Sedentário: quase sem exercício"],
  [1.375, "Leve: exercício 1 a 3 dias por semana"],
  [1.55, "Moderado: exercício 3 a 5 dias por semana"],
  [1.725, "Intenso: exercício 6 a 7 dias por semana"],
];

const KCAL_PER_KG = 7700; // aproximação usual para 1 kg de peso corporal
const MAX_SHARE = 0.2, MAX_DEFICIT = 500;
const FLOOR = { F: 1200, M: 1500 };
const r10 = (n) => Math.round(n / 10) * 10;

export function ageOn(birth, today = new Date()) {
  const [y, m, d] = birth.split("-").map(Number);
  const before = today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d);
  return today.getFullYear() - y - (before ? 1 : 0);
}

const DAY_MS = 86_400_000;
const utcDay = (key) => Date.parse(key + "T00:00:00Z");

/** Situação do plano "perder X kg em Y dias"; null quando o objetivo é manter. */
export function planStatus(p, weightKg, today = new Date()) {
  if (p.goal !== "perder") return null;
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const day = Math.round((now - utcDay(p.goal_start)) / DAY_MS) + 1, days = Number(p.goal_days);
  return {
    day, days, active: day <= days, kg: Number(p.goal_kg), startKg: Number(p.goal_start_kg),
    lost: Math.round((Number(p.goal_start_kg) - weightKg) * 10) / 10,
  };
}

/** target é null quando o app não deve sugerir meta. */
export function calculate(profile, weightKg, today = new Date()) {
  const age = ageOn(profile.birth_date, today);
  const alerts = [];
  if (age < 18) {
    return {
      age, target: null,
      alerts: ["Este cálculo vale só para adultos. Antes dos 18 anos, a meta precisa vir de pediatra ou nutricionista."],
    };
  }
  const h = Number(profile.height_cm);
  const w = Number(weightKg);
  const bmi = w / (h / 100) ** 2;
  // Mifflin-St Jeor
  const bmr = 10 * w + 6.25 * h - 5 * age + (profile.sex === "M" ? 5 : -161);
  const tdee = bmr * Number(profile.activity);
  const base = { age, bmi, bmr: r10(bmr), tdee: r10(tdee) };

  if (profile.needs_professional) {
    return {
      ...base, target: null,
      alerts: ["Pelo que você marcou no perfil, o app não sugere meta. Ela deve ser definida com médico ou nutricionista."],
    };
  }

  const plan = planStatus(profile, w, today);
  const wanted = plan?.active ? (plan.kg * KCAL_PER_KG) / plan.days : 0;
  let deficit = Math.min(wanted, tdee * MAX_SHARE, MAX_DEFICIT);
  let limited = deficit < wanted;
  if (bmi < 18.5) {
    alerts.push("Seu IMC está abaixo de 18,5. O app não sugere déficit; vale conversar com um profissional de saúde.");
    deficit = 0;
  } else if (deficit && Math.min(bmi, (plan.startKg - plan.kg) / (h / 100) ** 2) < 20) {
    alerts.push("Esse objetivo levaria seu IMC para perto do limite inferior da faixa de referência. Usamos manutenção em vez de déficit.");
    deficit = 0;
  }
  let target = r10(tdee - deficit);
  const floor = Math.ceil(Math.max(bmr, FLOOR[profile.sex]) / 10) * 10;
  if (deficit && target < floor) {
    target = Math.min(floor, r10(tdee));
    limited = true;
  }
  if (deficit && limited) {
    const kg = ((r10(tdee) - target) * plan.days) / KCAL_PER_KG;
    if (Math.round(kg * 10) < Math.round(plan.kg * 10)) alerts.push(`Para não baixar demais a alimentação, a meta ficou no limite do app. Nesse ritmo, a estimativa é de ${kg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg em ${plan.days} dias.`);
  }
  if (plan && !plan.active) alerts.push("Seu plano terminou. Por enquanto a meta é manter o peso; no Perfil você pode começar outro.");
  if (age >= 65 && target < r10(tdee)) {
    alerts.push("A partir dos 65 anos, perder peso pode levar músculo junto. Faça isso com acompanhamento.");
  }
  return { ...base, target, deficit: r10(tdee) - target, plan, alerts };
}

export const GROUPS = {
  carbo: "Arroz, raízes, cuscuz e pães", proteina: "Carnes e ovos", recheio: "Queijos, ovos e requeijão",
  feijao: "Feijões", fruta: "Frutas", verdura: "Verduras e legumes", outro: "Outros",
};
const r1 = (n) => Math.round(n * 10) / 10;
export const MACROS = ["kcal", "protein_g", "carbs_g", "fat_g"];
export const portion = (food, grams) =>
  Object.fromEntries(MACROS.map((k) => [k, r1((Number(food[k]) * grams) / 100)]));

/** Quantidades com as mesmas calorias, dentro dos grupos do alimento. */
export function equivalents(food, grams, foods) {
  const base = portion(food, grams);
  return foods
    .filter((f) => f.name !== food.name && Number(f.kcal) > 0 && f.groups.some((g) => g !== "outro" && food.groups.includes(g)))
    .map((f) => {
      const g = Math.max(5, Math.round((base.kcal / Number(f.kcal)) * 20) * 5);
      const p = portion(f, g);
      const lost = base.protein_g - p.protein_g;
      return { food: f, grams: g, ...p, lessProtein: lost >= 5 && lost > base.protein_g * 0.25 ? r1(lost) : 0 };
    })
    .sort((a, b) => a.food.name.localeCompare(b.food.name, "pt-BR"));
}

/** Resumo de dias consecutivos. days: [{ key, meals }]. Dia sem registro não entra na média. */
export function summarize(days, target) {
  const rows = days.map(({ key, meals }) => {
    const items = meals.flatMap((m) => m.meal_items);
    const total = (k) => items.reduce((t, i) => t + Number(i[k]), 0);
    return { key, logged: items.length > 0, kcal: Math.round(total("kcal")), protein_g: Math.round(total("protein_g")) };
  });
  const logged = rows.filter((r) => r.logged);
  const avg = (k) => (logged.length ? Math.round(logged.reduce((t, r) => t + r[k], 0) / logged.length) : 0);
  const count = {};
  for (const d of days) for (const m of d.meals) for (const i of m.meal_items) count[i.name] = (count[i.name] ?? 0) + 1;
  return {
    rows, logged: logged.length, kcal: avg("kcal"), protein_g: avg("protein_g"),
    near: target ? logged.filter((r) => Math.abs(r.kcal - target) <= target * 0.1).length : null,
    top: Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, times]) => ({ name, times })),
  };
}

const MEAL_SHARE = { cafe: 0.25, almoco: 0.35, lanche: 0.12, jantar: 0.28 };
const ORDER = Object.keys(MEAL_SHARE);

/** Refeições que ainda faltam hoje: sem registro e do horário atual em diante. */
export const mealsLeft = (logged, currentKind) =>
  ORDER.slice(ORDER.indexOf(currentKind)).filter((k) => !logged.includes(k));

/**
 * Divide o que sobrou da meta entre as refeições que faltam.
 * Cada uma fica entre 60% e 150% do tamanho normal: um excesso não vira jejum,
 * e uma refeição pulada (ou não registrada) não vira um jantar enorme.
 */
export function splitRest(kinds, target, eaten) {
  const shares = kinds.reduce((t, k) => t + MEAL_SHARE[k], 0);
  return Object.fromEntries(kinds.map((k) => {
    const normal = target * MEAL_SHARE[k];
    const part = ((target - eaten) * MEAL_SHARE[k]) / shares;
    return [k, r10(Math.min(Math.max(part, normal * 0.6), normal * 1.5))];
  }));
}

/** A IA escolhe os alimentos; aqui as porções são ajustadas para caber nas calorias. */
export function fitMeal(items, budget) {
  const kcal = (list) => list.reduce((t, i) => t + portion(i.food, i.grams).kcal, 0);
  const fixed = items.filter((i) => i.food.groups[0] === "verdura" || i.food.groups[0] === "outro");
  const rest = items.filter((i) => !fixed.includes(i));
  const k = Math.min(1.6, Math.max(0.5, (budget - kcal(fixed)) / (kcal(rest) || 1)));
  return items.map((i) => {
    // Ovo e pão saem em meias unidades; o resto, de 5 em 5 g.
    const step = i.food.unit_grams ? Number(i.food.unit_grams) / 2 : 5;
    const grams = fixed.includes(i) ? i.grams : Math.max(step, Math.round((i.grams * k) / step) * step);
    return { food: i.food, grams, ...portion(i.food, grams) };
  });
}

/** Hábitos de uma refeição: o que mais aparece nela e o que foi comido nos últimos dois dias. */
export function habits(meals, kind, today = new Date()) {
  const count = {};
  const since = today.getTime() - 2 * DAY_MS;
  const recent = new Set();
  for (const m of meals) {
    for (const i of m.meal_items) {
      if (m.kind === kind) count[i.name] = (count[i.name] ?? 0) + 1;
      if (Date.parse(m.eaten_at) >= since) recent.add(i.name);
    }
  }
  const usual = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([food, times]) => ({ food, times }));
  return { usual, recent: [...recent].slice(0, 30) };
}

/** No café e no lanche, carne, feijão e verdura só entram se a pessoa já costuma comer isso ali. */
export function suitable(foods, kind, usual) {
  if (kind !== "cafe" && kind !== "lanche") return foods;
  const known = new Set(usual.map((u) => u.food.toLowerCase()));
  return foods.filter((f) => known.has(f.name.toLowerCase()) || f.groups.includes("recheio")
    || !f.groups.some((g) => ["proteina", "feijao", "verdura"].includes(g)));
}
