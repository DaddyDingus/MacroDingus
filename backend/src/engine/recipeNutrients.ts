import type { foods } from "../db/schema.js";

type Food = typeof foods.$inferSelect;
export const RECIPE_FAT_DETAILS = [
  "monounsaturatedFatPer100g", "polyunsaturatedFatPer100g",
  "omega3Per100g", "omega6Per100g", "transFatPer100g",
] as const;
export const RECIPE_NUTRIENT_PANELS = ["microsJson", "aminoAcidsJson", "carbDetailJson"] as const;

export function nutrientPanel(value: string | null): Record<string, number> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0));
  } catch {
    return {};
  }
}

// Sum the available ingredient data, then divide by the finished yield.
// JSON panels retain their stored grams-per-100g units and full precision:
// macro-style rounding would erase small vitamin/mineral quantities.
// Absent data stays null/absent; a measured zero remains a real zero.
export function recipeNutrientDetails(
  ingredients: { food: Food; quantityGrams: number }[],
  totalWeightGrams: number,
) {
  const details = {} as Pick<Food, typeof RECIPE_FAT_DETAILS[number] | typeof RECIPE_NUTRIENT_PANELS[number]>;
  for (const key of RECIPE_FAT_DETAILS) {
    let total: number | null = null;
    for (const { food, quantityGrams } of ingredients) {
      const value = food[key];
      if (value !== null && Number.isFinite(value) && value >= 0) {
        total = (total ?? 0) + value * quantityGrams / totalWeightGrams;
      }
    }
    details[key] = total;
  }
  for (const key of RECIPE_NUTRIENT_PANELS) {
    const totals = new Map<string, number>();
    for (const { food, quantityGrams } of ingredients) {
      for (const [nutrient, value] of Object.entries(nutrientPanel(food[key]))) {
        totals.set(nutrient, (totals.get(nutrient) ?? 0) + value * quantityGrams / totalWeightGrams);
      }
    }
    details[key] = totals.size ? JSON.stringify(Object.fromEntries(totals)) : null;
  }
  return details;
}
