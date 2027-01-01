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
