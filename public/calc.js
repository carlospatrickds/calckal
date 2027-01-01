// Cálculo energético. Estimativa populacional, não prescrição.

export const ACTIVITY = [
  [1.2, "Sedentário: quase sem exercício"],
  [1.375, "Leve: exercício 1 a 3 dias por semana"],
  [1.55, "Moderado: exercício 3 a 5 dias por semana"],
  [1.725, "Intenso: exercício 6 a 7 dias por semana"],
];

const DEFICIT = { manter: 0, leve: 0.1, moderado: 0.2 };
const MAX_DEFICIT = 500;
const FLOOR = { F: 1200, M: 1500 };
const r10 = (n) => Math.round(n / 10) * 10;

export function ageOn(birth, today = new Date()) {
  const [y, m, d] = birth.split("-").map(Number);
  const before = today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d);
  return today.getFullYear() - y - (before ? 1 : 0);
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

  let deficit = Math.min(tdee * DEFICIT[profile.goal], MAX_DEFICIT);
  if (bmi < 18.5) {
    alerts.push("Seu IMC está abaixo de 18,5. O app não sugere déficit; vale conversar com um profissional de saúde.");
    deficit = 0;
  } else if (bmi < 20 && deficit) {
    alerts.push("Seu IMC já está perto do limite inferior da faixa de referência. Usamos manutenção em vez de déficit.");
    deficit = 0;
  }
  let target = r10(tdee - deficit);
  const floor = Math.ceil(Math.max(bmr, FLOOR[profile.sex]) / 10) * 10;
  if (deficit && target < floor) {
    target = Math.min(floor, r10(tdee));
    alerts.push("O déficit escolhido ficaria baixo demais. Subimos a meta para o mínimo que o app aceita.");
  }
  if (age >= 65 && target < r10(tdee)) {
    alerts.push("A partir dos 65 anos, perder peso pode levar músculo junto. Faça isso com acompanhamento.");
  }
  return { ...base, target, deficit: r10(tdee) - target, alerts };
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
