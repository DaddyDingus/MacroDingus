// Fill only missing detail nutrients on existing recipe foods. Run without
// --apply to preview; take a verified database backup before applying.
import { eq } from "drizzle-orm";
import { db, sqlite } from "../db/index.js";
import { foods, recipes, recipeIngredients } from "../db/schema.js";
import { nutrientPanel, recipeNutrientDetails, RECIPE_FAT_DETAILS, RECIPE_NUTRIENT_PANELS } from "../engine/recipeNutrients.js";

const apply = process.argv.includes("--apply");
try {
  const changed = db.transaction((tx) => {
    const byFood = new Map(tx.select().from(foods).all().map((food) => [food.id, food]));
    const byRecipeFood = new Map(tx.select().from(recipes).all().map((recipe) => [recipe.foodId, recipe]));
    const byRecipe = new Map<string, (typeof recipeIngredients.$inferSelect)[]>();
    for (const row of tx.select().from(recipeIngredients).all()) {
      const list = byRecipe.get(row.recipeId) ?? [];
      list.push(row);
      byRecipe.set(row.recipeId, list);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    let updated = 0;
    function fill(foodId: string) {
      if (visited.has(foodId)) return;
      const recipe = byRecipeFood.get(foodId);
      if (!recipe) return;
      if (visiting.has(foodId)) throw new Error("Recipe ingredient cycle; backfill rolled back");
      visiting.add(foodId);
      const rows = byRecipe.get(recipe.id) ?? [];
      for (const row of rows) fill(row.foodId);
      const food = byFood.get(foodId);
      if (!food || !rows.length || recipe.totalWeightGrams <= 0) throw new Error("Invalid recipe; backfill rolled back");
      const details = recipeNutrientDetails(rows.map((row) => {
        const ingredient = byFood.get(row.foodId);
        if (!ingredient) throw new Error("Missing recipe ingredient; backfill rolled back");
        return { food: ingredient, quantityGrams: row.quantityGrams };
      }), recipe.totalWeightGrams);
      const patch: Partial<typeof details> = {};
      for (const key of RECIPE_FAT_DETAILS) {
        if (food[key] === null && details[key] !== null) patch[key] = details[key];
      }
      for (const key of RECIPE_NUTRIENT_PANELS) {
        const existing = nutrientPanel(food[key]);
        const missing = Object.entries(nutrientPanel(details[key])).filter(([nutrient]) => !(nutrient in existing));
        if (missing.length) patch[key] = JSON.stringify({ ...Object.fromEntries(missing), ...existing });
      }
      if (Object.keys(patch).length) {
        if (apply) tx.update(foods).set(patch).where(eq(foods.id, foodId)).run();
        Object.assign(food, patch);
        updated++;
      }
      visiting.delete(foodId);
      visited.add(foodId);
    }
    for (const foodId of byRecipeFood.keys()) fill(foodId);
    return updated;
  });
  console.log(JSON.stringify({ apply, recipesWithMissingNutrients: changed }));
} finally {
  sqlite.close();
}
