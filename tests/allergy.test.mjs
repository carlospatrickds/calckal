import test from "node:test";
import assert from "node:assert/strict";
import { allergyIn, parseAvoid } from "../public/allergy.js";

test("frutos do mar: um item bloqueia o grupo, com ou sem acento e com erro de digitação", () => {
  for (const a of ["camarão", "frutos do mar", "carangueijo", "Caranguejo"])
    for (const food of ["Camarão ao alho", "CAMAROES", "Casquinha de siri", "Sururu de capote", "Arroz de polvo", "Vatapá", "Caranguejo", "Lagosta", "Bobó de camarão"])
      assert.equal(allergyIn(food, [a]), a, `${a} / ${food}`);
});
test("chocolate inclui cacau, achocolatado e doces", () => {
  for (const food of ["Bolo de chocolate", "Achocolatado em pó", "Brigadeiro", "Cacau 70%", "Leite com Nescau"])
    assert.equal(allergyIn(food, ["chocolate"]), "chocolate", food);
});
test("não bloqueia o que é parecido só no nome", () => {
  const seafood = ["camarão", "frutos do mar"];
  for (const food of ["Arroz branco cozido", "Patinho grelhado", "Ovo de galinha cozido", "Macaxeira cozida", "Cuscuz", "Queijo coalho", "Mamão", "Café com leite", "Feijão-fradinho", "Biscoito"])
    assert.equal(allergyIn(food, [...seafood, "chocolate"]), null, food);
  assert.equal(allergyIn("Camarão", []), null);
});
test("leite inclui derivados, mas não a palavra natural", () => {
  for (const food of ["Queijos", "Requeijão cremoso", "Iogurte natural", "Café com leite"]) assert.equal(allergyIn(food, ["leite"]), "leite", food);
  assert.equal(allergyIn("Suco natural", ["leite"]), null);
});
test("leitura do campo", () => {
  assert.deepEqual(parseAvoid("camarão, caranguejo e frutos do mar"), ["camarão", "caranguejo", "frutos do mar"]);
  assert.deepEqual(parseAvoid("nenhuma"), []);
});
