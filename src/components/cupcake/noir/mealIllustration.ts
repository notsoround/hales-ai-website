// Build-time artwork. Meal descriptions stay on this device when choosing a scene.
import nutButter from './scenes/meal-art/nut-butter.webp';
import oats from './scenes/meal-art/oats.webp';
import sandwich from './scenes/meal-art/sandwich.webp';
import salad from './scenes/meal-art/salad.webp';
import pasta from './scenes/meal-art/pasta.webp';
import fruit from './scenes/meal-art/fruit.webp';
import grill from './scenes/meal-art/grill.webp';
import eggs from './scenes/meal-art/eggs.webp';
import placeSetting from './scenes/meal-art/place-setting.webp';

const categories: [RegExp, string][] = [
  [/\b(sandwich(es)?|panini|grilled cheese|blt)\b/i, sandwich],
  [/\b(salad|coleslaw)\b/i, salad],
  [/\b(pasta|spaghetti|linguine|fettuccine|penne|ravioli|lasagna)\b/i, pasta],
  [/\b(oats|oatmeal|porridge|muesli|granola)\b/i, oats],
  [/\b((almond|peanut|cashew|nut)[ -]butter)\b/i, nutButter],
  [/\b(omelet(te)?s?|scrambled eggs?|fried eggs?|poached eggs?|frittata)\b/i, eggs],
  [/\b(grilled chicken|grilled salmon|grilled steak|steak)\b/i, grill],
  [/\b(fruit|banana|apple|orange|berries|strawberr(y|ies)|blueberr(y|ies))\b/i, fruit],
];

export function mealIllustration(description: string): string {
  return categories.find(([pattern]) => pattern.test(description))?.[1] ?? placeSetting;
}
