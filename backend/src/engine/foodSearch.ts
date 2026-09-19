// Australian-first synonyms and everyday shorthand. Expansion is kept
// intentionally small and explicit: broad semantic expansion makes search
// feel unpredictable, while these pairs describe the same ingredient.
const ALIAS_GROUPS = [
  ["capsicum", "bell pepper"],
  ["mince", "ground meat", "ground beef"],
  ["beef mince", "ground beef"],
  ["coriander", "cilantro"],
  ["zucchini", "courgette"],
  ["eggplant", "aubergine"],
  ["spring onion", "green onion", "scallion"],
  ["rocket", "arugula"],
  ["prawn", "shrimp"],
  ["chickpea", "garbanzo"],
  ["beetroot", "beet"],
  ["icing sugar", "powdered sugar", "confectioners sugar"],
  ["caster sugar", "superfine sugar"],
  ["bicarb soda", "baking soda", "sodium bicarbonate"],
  ["cornflour", "cornstarch"],
  ["full cream milk", "whole milk"],
  ["skim milk", "skimmed milk", "nonfat milk"],
  ["plain flour", "all purpose flour"],
  ["cooked rice", "boiled rice"],
] as const;

// Explicit inflections keep everyday plurals searchable without a stemmer
// turning unrelated names (e.g. couscous, molasses) into different words.
const WORD_FORMS: Record<string, string> = {
  eggs: "egg", whites: "white", yolks: "yolk", minced: "mince",
  apples: "apple", bananas: "banana", oranges: "orange", pears: "pear",
  peaches: "peach", berries: "berry", strawberries: "strawberry",
  blueberries: "blueberry", raspberries: "raspberry", grapes: "grape",
  tomatoes: "tomato", potatoes: "potato", onions: "onion", carrots: "carrot",
  mushrooms: "mushroom", capsicums: "capsicum", peppers: "pepper",
  zucchinis: "zucchini", courgettes: "courgette", aubergines: "aubergine",
  avocados: "avocado", beans: "bean", peas: "pea", lentils: "lentil",
  chickpeas: "chickpea", prawns: "prawn", shrimps: "shrimp",
  almonds: "almond", walnuts: "walnut", peanuts: "peanut", cashews: "cashew",
  hazelnuts: "hazelnut", filberts: "hazelnut", filbert: "hazelnut",
  pecans: "pecan", pistachios: "pistachio", macadamias: "macadamia",
  chestnuts: "chestnut", nuts: "nut", seeds: "seed",
  apricots: "apricot", plums: "plum", nectarines: "nectarine",
  cherries: "cherry", lemons: "lemon", limes: "lime", mangoes: "mango",
  cucumbers: "cucumber", pumpkins: "pumpkin", eggplants: "eggplant",
  radishes: "radish", turnips: "turnip", beetroots: "beetroot",
  breasts: "breast", thighs: "thigh", wings: "wing", sausages: "sausage",
};

export function normalizeFoodQuery(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function expandFoodQuery(value: string): string[] {
  const normalized = normalizeFoodQuery(value);
  const expanded = new Set([normalized]);
  expanded.add(normalized.split(" ").map((word) => WORD_FORMS[word] ?? word).join(" "));
  // Expand aliases on both forms, so "bell peppers" also finds capsicum.
  for (const variant of [...expanded]) {
    for (const group of ALIAS_GROUPS) {
      for (const alias of group) {
        if (` ${variant} `.includes(` ${alias} `)) {
          for (const replacement of group) expanded.add(` ${variant} `.replace(` ${alias} `, ` ${replacement} `).trim());
        }
      }
    }
  }
  // Composition databases describe an ordinary low-and-slow smoked meat as
  // roasted/cooked and never include the appliance or a requested quantity in
  // the food name. Add a deliberately narrower ingredient-first variant so
  // "100 grams pellet smoked lamb shoulder" can find AFCD's "Lamb, roasting
  // piece, shoulder ... roasted" without treating all cooking methods as
  // interchangeable in the displayed result itself.
  const words = normalized.split(" ");
  const hadCookedMeatPreparation = words.some((word) => ["smoked", "smoking", "cooked"].includes(word));
  const stripped = words.filter((word) =>
    !["pellet", "pellets", "smoker", "smoked", "smoking", "cooked", "cook", "gram", "grams", "g", "per"].includes(word)
    && !/^\d+(?:\.\d+)?$/.test(word)
  );
  if (stripped.length > 0 && stripped.length < words.length) {
    expanded.add(stripped.join(" "));
    if (hadCookedMeatPreparation) expanded.add(`${stripped.join(" ")} roasted`);
  }
  return [...expanded].filter(Boolean);
}

function textTier(text: string, query: string): number {
  if (text === query) return 4;
  if (text.startsWith(query)) return 3;
  if (new RegExp(`\\b${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) return 2;
  if (text.includes(query)) return 1;
  return 0;
}

function unorderedTokenScore(text: string, identity: string, query: string): number {
  const tokens = query.split(" ").filter(Boolean);
  const nameTokens = new Set(text.split(" "));
  // An ingredient on its own should beat a product named after it: almond
  // before almond beverage, peanut before peanut butter. Prefer the raw form
  // when no preparation was requested; explicit qualifiers still match below.
  if (query === identity) return nameTokens.has("raw") ? 34 : 33;
  if (tokens.length < 2 || !tokens.every((token) => nameTokens.has(token))) return 0;
  // AFCD puts the food's identity before the first comma, then qualifiers:
  // "Flour, wheat, white, plain" is a stronger "white flour" match than
  // "Bagel, from white flour". Treat all-word matches covering that identity
  // like a name prefix, regardless of query order. Require whole tokens and
  // the entire identity so "rice" in "licorice" or "rice pudding" cannot
  // acquire the same ingredient boost.
  if (identity.split(" ").every((token) => tokens.includes(token))) return 30;
  // All words elsewhere in the description still match, below a contiguous
  // phrase (20) and above a plain substring (10).
  return 15;
}

export function foodTextRelevance(name: string, brand: string | null, query: string): number {
  const direct = normalizeFoodQuery(query);
  if (!direct) return 0;
  const nameText = normalizeFoodQuery(name);
  const parts = name.split(",").map(normalizeFoodQuery);
  // AFCD nests nuts and seeds under a category: "Nut, hazelnut, raw".
  // The variety is the ingredient identity, not the generic word "Nut".
  const identity = ["nut", "seed"].includes(parts[0]) && parts[1] ? parts[1] : parts[0];
  const brandText = normalizeFoodQuery(brand ?? "");
  let best = Math.max(textTier(nameText, direct) * 10, unorderedTokenScore(nameText, identity, direct)) + (brandText.includes(direct) ? 1 : 0);
  for (const alias of expandFoodQuery(direct).slice(1)) {
    // Alias matches sit just below an equally-shaped literal match.
    best = Math.max(best, Math.max(textTier(nameText, alias) * 10, unorderedTokenScore(nameText, identity, alias)) - 1);
  }
  return best;
}
