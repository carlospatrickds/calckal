// Lê o arquivo gerado pelo Despensa-ai ("Gerar JSON de alimentos"). Não usa IA.
const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const NOT_FOOD = /\b(sabao|sabonete|detergente|desinfetante|amaciante|agua sanitaria|multiuso|limpador|alvejante|creme dental|escova de dente|fio dental|shampoo|condicionador|desodorante|papel higienico|papel toalha|cotonete|absorvente|esponja|palha de aco|saco de lixo|vela|pilha|racao)/;

// Da regra mais específica para a mais geral. null: é ingrediente ou preparo sem valor pronto na lista.
const RULES = [
  [/farinha de mandioca|farinha (branca|amarela|quebradinha)/, "Farinha de mandioca torrada"],
  [/farinha|fermento|mistura|\bsal\b|tempero|vinagre|amido|maizena 1|fuba/, null],
  [/bolacha|biscoito.*recheado|wafer/, null],
  [/biscoito.*mai[sz]ena/, "Biscoito maisena"],
  [/pao de (alho|queijo|mel)|torrada/, null],
  [/pao frances|pao carioquinha/, "Pão francês"], [/pao de forma/, "Pão de forma integral"],
  [/cuscuz|flocao|flocos de milho/, "Cuscuz de milho cozido"],
  [/macarrao instantaneo|miojo|nissin/, null],
  [/macarrao|espaguete|penne|parafuso|talharim/, "Macarrão cozido"],
  [/arroz doce|arroz integral/, null], [/\barroz\b/, "Arroz branco cozido"],
  [/feijao.*(fradinho|macassa|verde|corda)/, "Feijão-fradinho cozido"], [/feijao preto/, "Feijão preto cozido"],
  [/\bfeijao\b/, "Feijão carioca cozido"], [/lentilha/, "Lentilha cozida"],
  [/tapioca|goma/, "Goma de tapioca hidratada"], [/macaxeira|mandioca|aipim/, "Macaxeira cozida"], [/\bcara\b/, "Cará cozido"],
  [/batata palha|batata frita|batata pre/, null], [/batata.?doce/, "Batata-doce cozida"], [/batata/, "Batata inglesa cozida"],
  [/sobrecoxa/, "Sobrecoxa de frango assada sem pele"], [/\bcoxa\b/, "Coxa de frango cozida sem pele"],
  [/peito de peru|empanad|nugget|hamburguer/, null], [/(file|peito).*(frango|peito)|file de peito/, "Peito de frango assado sem pele"],
  [/figado/, "Fígado bovino grelhado"], [/patinho/, "Patinho grelhado"],
  [/ovo de (pascoa|codorna)/, null], [/\bovos?\b/, "Ovo frito ou mexido (pouca margarina)"],
  [/coalho/, "Queijo coalho"], [/queijo.*minas|minas frescal/, "Queijo minas frescal"], [/mu[cs]s?arela|mozarela/, "Queijo mussarela"], [/requeijao/, "Requeijão cremoso"],
  [/leite condensado/, "Leite condensado"], [/leite.*(po|coco|desnatado)|creme de leite|doce de leite/, null], [/\bleite\b/, "Leite integral"],
  [/iogurte.*natural/, "Iogurte natural"],
  [/banana.*(terra|comprida)/, "Banana-da-terra"], [/banana/, "Banana-prata"], [/mamao.*papa/, "Mamão papaia"], [/mamao/, "Mamão formosa"],
  [/^manga\b/, "Manga Tommy"], [/melancia/, "Melancia"], [/\bmelao\b/, "Melão"], [/abacaxi/, "Abacaxi"], [/goiabada|suco|nectar|polpa/, null],
  [/goiaba/, "Goiaba vermelha"], [/laranja/, "Laranja-pera"], [/\bcaju\b/, "Caju"],
  [/cenoura/, "Cenoura cozida"], [/jerimum|abobora/, "Jerimum (abóbora cabotiá) cozido"], [/chuchu/, "Chuchu cozido"],
  [/(molho|extrato|polpa).*tomate/, null], [/tomate/, "Tomate"], [/cebola/, "Cebola crua"],
  [/nescau|toddy|achocolatado/, "Achocolatado em pó"], [/\bcafe\b/, "Café sem açúcar"], [/acucar/, "Açúcar"],
  [/(coca|refri|guarana|pepsi).*(zero|diet)/, "Refrigerante zero"], [/oleo|azeite/, "Óleo ou azeite"],
];
/** Nome do alimento da casa que corresponde ao produto, ou "" se não houver certeza. */
export function matchFood(name) {
  const t = plain(name);
  return RULES.find(([re]) => re.test(t))?.[1] ?? "";
}

export function parsePantryFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("Esse arquivo não é um JSON válido."); }
  if (data?.app !== "despensa-ai" || data.type !== "pantry" || !Array.isArray(data.items)) {
    throw new Error("Esse arquivo não veio do Despensa-ai. Gere de novo em Despensa > Gerar JSON de alimentos.");
  }
  if (data.version !== 1) throw new Error("Esse arquivo é de uma versão que o app ainda não conhece.");
  const items = data.items.slice(0, 200).map((i) => {
    const name = String(i?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120), q = Number(i?.quantity);
    return {
      name, food: matchFood(name), sure: i?.classified !== false,
      quantity: q > 0 ? `${q.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${String(i.unit ?? "").slice(0, 10)}`.trim() : "",
    };
  }).filter((i) => i.name && !NOT_FOOD.test(plain(i.name)));
  if (!items.length) throw new Error("O arquivo não tem nenhum alimento.");
  return items;
}
