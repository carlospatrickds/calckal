import test from "node:test";
import assert from "node:assert/strict";
import { ageOn, calculate, equivalents, summarize } from "../public/calc.js";

const today = new Date(2027, 0, 1);
const p = { sex: "F", birth_date: "1992-05-14", height_cm: 165, activity: 1.375, goal: "leve", needs_professional: false };

test("Mifflin-St Jeor", () => {
  // 10*72,9 + 6,25*165 - 5*34 - 161 = 1429,25; x1,375 = 1965,2; -10% = 1768,7
  const r = calculate(p, 72.9, today);
  assert.deepEqual([r.age, r.bmr, r.tdee, r.target], [34, 1430, 1970, 1770]);
});
test("idade vira no aniversário", () => {
  assert.equal(ageOn("2009-01-02", today), 17);
  assert.equal(ageOn("2009-01-01", today), 18);
});
test("menor de idade e quem precisa de acompanhamento ficam sem meta", () => {
  assert.equal(calculate({ ...p, birth_date: "2010-01-01" }, 60, today).target, null);
  assert.equal(calculate({ ...p, needs_professional: true }, 72.9, today).target, null);
});
test("IMC baixo nunca gera déficit", () => {
  for (const kg of [45, 53]) {
    const r = calculate({ ...p, goal: "moderado" }, kg, today);
    assert.equal(r.target, r.tdee);
    assert.equal(r.alerts.length, 1);
  }
});
test("em toda a faixa, a meta respeita os limites", () => {
  for (const sex of ["F", "M"]) for (const goal of ["leve", "moderado"]) for (const activity of [1.2, 1.55, 1.725])
    for (let h = 120; h <= 230; h += 10) for (let kg = 30; kg <= 350; kg += 10) for (const y of [1930, 1960, 2000]) {
      const r = calculate({ ...p, sex, goal, activity, height_cm: h, birth_date: `${y}-01-01` }, kg, today);
      assert.ok(r.target <= r.tdee && r.deficit <= 510, JSON.stringify(r));
      assert.ok(r.target >= Math.min(r.tdee, Math.max(r.bmr, sex === "F" ? 1200 : 1500)), JSON.stringify(r));
    }
});

const food = (name, groups, kcal, protein_g) => ({ name, groups, kcal, protein_g, carbs_g: 0, fat_g: 0 });
test("substituição iguala calorias só dentro do grupo", () => {
  const rice = food("Arroz", ["carbo"], 128.3, 2.5), egg = food("Ovo", ["proteina", "recheio"], 145.7, 13.3);
  const chicken = food("Frango", ["proteina"], 159.2, 32), cheese = food("Coalho", ["recheio"], 373, 24.5);
  const all = [rice, egg, chicken, cheese, food("Macaxeira", ["carbo"], 125.4, 0.6), food("Café", ["outro"], 9, 0)];
  assert.deepEqual(equivalents(rice, 100, all).map((e) => [e.food.name, e.grams]), [["Macaxeira", 100]]);
  const [swap] = equivalents(chicken, 100, all);
  assert.deepEqual([swap.food.name, swap.grams], ["Ovo", 110]);
  assert.ok(swap.lessProtein > 15);
  assert.deepEqual(equivalents(egg, 100, all).map((e) => e.food.name), ["Coalho", "Frango"]);
  assert.deepEqual(equivalents(all[5], 100, all), []);
});
test("resumo ignora dias sem registro", () => {
  const day = (key, ...k) => ({ key, meals: k.map((kcal) => ({ meal_items: [{ name: "x", kcal, protein_g: 10 }] })) });
  const s = summarize([day("a", 1000, 900), day("b"), day("c", 3000)], 2000);
  assert.deepEqual([s.logged, s.kcal, s.near, s.top[0].times], [2, 2450, 1, 3]);
  assert.equal(summarize([day("a")], null).near, null);
});
