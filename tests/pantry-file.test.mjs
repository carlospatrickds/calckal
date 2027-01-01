import test from "node:test";
import assert from "node:assert/strict";
import { matchFood, parsePantryFile } from "../pantry-file.js";

const file = (items, extra = {}) => JSON.stringify({ app: "despensa-ai", type: "pantry", version: 1, items, ...extra });

test("liga produtos de nota fiscal aos alimentos da casa", () => {
  const cases = {
    "PAO FRANCES kg": "Pão francês", "Cuscuz 500G": "Cuscuz de milho cozido", "COXA DE FRANGO CONG.ZIP 1kg SADIA": "Coxa de frango cozida sem pele",
    "FILE DE PEITO CONG.JAGUA BDJ.1kg": "Peito de frango assado sem pele", "Macarrão de Sêmola Penne Vitarella Speciale 400 g": "Macarrão cozido",
    "BANANA PRATA/PACOVAN kg PRATA": "Banana-prata", "CEBOLA BRANCA kg": "Cebola crua", "Farinha de mandioca": "Farinha de mandioca torrada",
    "REFRIG.COCA-COLA PET 600ML ZERO": "Refrigerante zero", "Açúcar demerara": "Açúcar", "Café solúvel": "Café sem açúcar", "Feijão": "Feijão carioca cozido",
    "Leite condensado": "Leite condensado", "Nescau": "Achocolatado em pó", "Biscoito maizena tradicional": "Biscoito maisena", "Ovos 30un": "Ovo frito ou mexido (pouca margarina)",
    "Farinha Trigo Farina": "", "Bolacha de leite em pó": "", "Mistura para bolo": "", "Sal": "", "Farinha de milho": "", "LIMAO TAITI kg": "", "Leite em pó": "", "Molho de tomate": "",
  };
  for (const [name, food] of Object.entries(cases)) assert.equal(matchFood(name), food, name);
});
test("lê o arquivo, descarta limpeza e marca o que é incerto", () => {
  const items = parsePantryFile(file([{ name: "Arroz", quantity: 1, unit: "kg", classified: true }, { name: "Cebola", quantity: 0.605, unit: "kg" },
    { name: "Coisa", quantity: 2, unit: "un", classified: false }, { name: "sabão em pó", quantity: 500, unit: "g" }, { name: " " }]));
  assert.deepEqual(items.map((i) => [i.name, i.quantity, i.sure]), [["Arroz", "1 kg", true], ["Cebola", "0,605 kg", true], ["Coisa", "2 un", false]]);
});
test("recusa arquivo errado com mensagem clara", () => {
  assert.throws(() => parsePantryFile("oi"), /JSON válido/);
  assert.throws(() => parsePantryFile("{}"), /não veio do Despensa-ai/);
  assert.throws(() => parsePantryFile(file([], { version: 2 })), /versão/);
  assert.throws(() => parsePantryFile(file([])), /nenhum alimento/);
});
