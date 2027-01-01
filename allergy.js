// Filtro de alergias. Roda no app, por palavras, e não depende da IA acertar.
const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Uma palavra do grupo bloqueia o grupo todo: reação cruzada é comum e errar para mais é mais seguro.
// Inclui pratos que costumam levar o ingrediente (vatapá e caruru com camarão seco, por exemplo).
const GROUPS = [
  {
    when: /camar|carang|frutos? do mar|marisc|siri|lagost|crustac|molusc|ostra|sururu|lula|polvo|mexilh/,
    words: "camarao camaroes caranguej carangueij carangueja siri siris lagost lagostim marisc crustace molusc ostra sururu massunim " +
      "mexilh lula lulas polvo vieira aratu guaiamum goiamum pitu lambreta berbigao unha-de-velho ermitao kani surimi paella " +
      "frutos-do-mar vatapa caruru acaraje abara bobo moqueca casquinha",
  },
  {
    when: /chocolat|cacau/,
    words: "chocolat achocolatad cacau brigadeir bombom bombons trufa nutella nescau toddy toddynho ovomaltine brownie ganache mocha mocaccino " +
      "negresco oreo bis kitkat sonho-de-valsa nega-maluca",
  },
  { when: /leite|lactose|laticin/, words: "leite queijo requeij iogurt manteig mozarel mussarel muçarela ricota nata coalhada creme-de-leite" },
  { when: /gluten|trigo/, words: "trigo pao paes macarr massa bolo biscoit bolach torrad pizza aveia cevada cervej" },
  { when: /amendoim/, words: "amendoim pacoca pe-de-moleque" },
  { when: /\bovos?\b/, words: "ovo ovos omelet gemada maionese" },
];

export const parseAvoid = (text) =>
  [...new Set(String(text).split(/[,;\n]| e /).map((t) => t.trim()).filter((t) => t && !/^(nenhum|nenhuma|nao|não|nada)$/i.test(t)))];

/** Devolve a restrição que o texto atinge, ou null. */
export function allergyIn(text, avoid = []) {
  const t = plain(text).replace(/[-\s]+/g, " ");
// Palavra curta precisa bater inteira ("bis" não é "biscoito"); a longa vale como começo de palavra.
  const has = (w) => {
    const word = plain(w).replace(/-/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${word}${word.length <= 5 ? "s?(?![a-z])" : ""}`).test(t);
  };
  return avoid.find((a) => {
    const words = GROUPS.filter((g) => g.when.test(plain(a))).flatMap((g) => g.words.split(" "));
    return [a, ...words].some(has);
  }) ?? null;
}
