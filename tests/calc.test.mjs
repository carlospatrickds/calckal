import test from "node:test";
import assert from "node:assert/strict";
import { ageOn, calculate, fitMeal, habits, mealsLeft, planStatus, equivalents, splitRest, suitable, summarize } from "../calc.js";

const today = new Date(2027, 0, 1);
const p = { sex: "F", birth_date: "1992-05-14", height_cm: 165, activity: 1.375, needs_professional: false,
  goal: "perder", goal_kg: 1, goal_days: 40, goal_start: "2027-01-01", goal_start_kg: 72.9 };

test("Mifflin-St Jeor", () => {
  // 10*72,9 + 6,25*165 - 5*34 - 161 = 1429,25; x1,375 = 1965,2; 1 kg em 40 dias = -192,5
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
    const r = calculate({ ...p, goal_start_kg: kg }, kg, today);
    assert.equal(r.target, r.tdee);
    assert.equal(r.alerts.length, 1);
  }
});
test("em toda a faixa, a meta respeita os limites", () => {
  for (const sex of ["F", "M"]) for (const goal_kg of [1.5, 10]) for (const activity of [1.2, 1.55, 1.725])
    for (let h = 120; h <= 230; h += 10) for (let kg = 30; kg <= 350; kg += 10) for (const y of [1930, 1960, 2000]) {
      const r = calculate({ ...p, sex, goal_kg, goal_start_kg: kg, activity, height_cm: h, birth_date: `${y}-01-01` }, kg, today);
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
test("plano: conta os dias, termina e volta à manutenção", () => {
  assert.deepEqual([planStatus(p, 72.4, today).day, planStatus(p, 72.4, today).lost], [1, 0.5]);
  assert.equal(calculate(p, 72, new Date(2027, 1, 9)).plan.day, 40);
  const over = calculate(p, 72, new Date(2027, 1, 10));
  assert.equal(over.target, over.tdee);
  assert.match(over.alerts[0], /terminou/);
  assert.equal(planStatus({ ...p, goal: "manter" }, 72, today), null);
});
test("plano acima do limite avisa a estimativa realista", () => {
  const r = calculate({ ...p, height_cm: 162, activity: 1.2, goal_kg: 2, goal_start_kg: 62 }, 62, today);
  assert.equal(r.target, Math.max(r.target, r.bmr));
  assert.match(r.alerts[0], /limite do app.*kg em 40 dias/);
});
test("sugestão cabe nas calorias sem encolher demais", () => {
  const egg = { ...food("Ovo", ["proteina"], 145.7, 13.3), unit_grams: 50 };
  const meal = [{ food: food("Cuscuz", ["carbo"], 113.5, 2.2), grams: 100 }, { food: egg, grams: 100 }, { food: food("Cenoura", ["verdura"], 30, 1), grams: 80 }];
  const out = fitMeal(meal, 400), total = out.reduce((t, i) => t + i.kcal, 0);
  assert.ok(Math.abs(total - 400) < 45, total);
  assert.equal(out[1].grams % 25, 0);
  assert.equal(out[2].grams, 80);
});
test("frango no café só para quem já come frango no café", () => {
  const chicken = food("Peito de frango", ["proteina"], 159, 32), egg = food("Ovo", ["proteina", "recheio"], 146, 13);
  const all = [chicken, egg, food("Cuscuz", ["carbo"], 113, 2), food("Feijão", ["feijao"], 76, 5)];
  const meal = (kind, eaten_at, ...names) => ({ kind, eaten_at, meal_items: names.map((name) => ({ name })) });
  const log = [meal("cafe", "2026-12-20T10:00:00Z", "Ovo", "Cuscuz"), meal("cafe", "2026-12-31T20:00:00Z", "Ovo"), meal("almoco", "2026-12-31T15:00:00Z", "Peito de frango")];
  const h = habits(log, "cafe", today);
  assert.deepEqual(h.usual, [{ food: "Ovo", times: 2 }, { food: "Cuscuz", times: 1 }]);
  assert.deepEqual(h.recent, ["Ovo", "Peito de frango"]);
  const names = (usual, kind = "cafe") => suitable(all, kind, usual).map((f) => f.name);
  assert.deepEqual(names(h.usual), ["Ovo", "Cuscuz"]);
  assert.deepEqual(names([{ food: "Peito de frango", times: 1 }]), ["Peito de frango", "Ovo", "Cuscuz"]);
  assert.equal(names(h.usual, "almoco").length, 4);
});
test("resto do dia: divide o que sobrou, com limites", () => {
  assert.deepEqual(mealsLeft(["cafe", "almoco"], "almoco"), ["lanche", "jantar"]);
  assert.deepEqual(mealsLeft([], "lanche"), ["lanche", "jantar"]);
  assert.deepEqual(mealsLeft(["jantar"], "jantar"), []);
  const day = splitRest(["lanche", "jantar"], 2000, 1200);
  assert.deepEqual(day, { lanche: 240, jantar: 560 });
  assert.deepEqual(splitRest(["lanche", "jantar"], 2000, 1400), { lanche: 180, jantar: 420 });
  assert.deepEqual(splitRest(["jantar"], 2000, 2500), { jantar: 340 });
  assert.deepEqual(splitRest(["jantar"], 2000, 0), { jantar: 2000 });
  const all = splitRest(["almoco", "lanche", "jantar"], 1890, 0);
  assert.ok(Math.abs(all.almoco + all.lanche + all.jantar - 1890) <= 10, JSON.stringify(all));
});
test("não avisa limite quando a estimativa arredondada já é o objetivo", () => {
  const r = calculate({ sex: "M", birth_date: "1986-06-01", height_cm: 180, activity: 1.2, needs_professional: false,
    goal: "perder", goal_kg: 2, goal_days: 40, goal_start: "2027-01-01", goal_start_kg: 96 }, 96, today);
  const kg = Math.round((r.deficit * 40) / 770) / 10;
  assert.equal(r.alerts.some((a) => a.includes("limite do app")), kg < 2);
});
