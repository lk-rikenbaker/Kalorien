// Offline-Schätzung: zerlegt einen deutschen Satz in Lebensmittel mit Mengen
// und rechnet sie über die eingebaute Datenbank in Kalorien um.
import { FOODS, GENERIC_UNITS } from "./foods.js";

const NUMBER_WORDS = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1,
  zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  elf: 11, zwölf: 12, halb: 0.5, halbe: 0.5, halben: 0.5, halbes: 0.5,
  anderthalb: 1.5, eineinhalb: 1.5, zweieinhalb: 2.5, paar: 2, einige: 3, viertel: 0.25,
};

// Einheit -> [Schlüssel, Faktor in g/ml oder null für lebensmittelabhängig]
const UNIT_ALIASES = [
  [/^(kilogramm|kilo|kg)$/, "gramm", 1000],
  [/^(gramm|gr|g)$/, "gramm", 1],
  [/^(liter|l)$/, "gramm", 1000, true],
  [/^(milliliter|ml)$/, "gramm", 1, true],
  [/^(zentiliter|cl)$/, "gramm", 10, true],
  [/^(scheiben?|scheibchen)$/, "scheibe"],
  [/^(stücke?|stück|stk|stückchen)$/, "stück"],
  [/^(tassen?|pott|kaffeebecher)$/, "tasse"],
  [/^(gläser|glas)$/, "glas"],
  [/^(becher)$/, "becher"],
  [/^(teller)$/, "teller"],
  [/^(schüsseln?|schälchen|schalen?)$/, "schüssel"],
  [/^(dosen?)$/, "dose"],
  [/^(flaschen?)$/, "flasche"],
  [/^(esslöffel|el)$/, "esslöffel"],
  [/^(teelöffel|tl)$/, "teelöffel"],
  [/^(handvoll)$/, "handvoll"],
  [/^(portion|portionen)$/, "portion"],
  [/^(kugeln?)$/, "kugel"],
  [/^(riegel)$/, "riegel"],
  [/^(tafeln?)$/, "tafel"],
  [/^(tüten?)$/, "tüte"],
  [/^(würfel)$/, "würfel"],
  [/^(maß)$/, "maß"],
];

const SIZE_WORDS = { klein: 0.7, kleine: 0.7, kleinen: 0.7, kleiner: 0.7, kleines: 0.7,
  groß: 1.4, große: 1.4, großen: 1.4, großer: 1.4, großes: 1.4,
  doppelt: 2, doppelte: 2, doppelten: 2 };

const FILLER = /\b(ich|habe|hab|hatte|gegessen|getrunken|gefrühstückt|zum|zu|frühstück|mittag|mittagessen|abendessen|abend|snack|heute|gerade|noch|dann|außerdem|etwas|bisschen|ca|circa|ungefähr|etwa|so|von|vom|der|die|das|den|dem|des|mein|meine|meinen)\b/g;

// Alle Aliase, längste zuerst, damit "griechischer joghurt" vor "joghurt" greift.
const ALIASES = FOODS.flatMap((food) => food.n.map((alias) => ({ alias, food })))
  .sort((a, b) => b.alias.length - a.alias.length);

function normalize(text) {
  return text.toLowerCase()
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/[„“"!?;:()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSegments(text) {
  const segments = [];
  for (const part of text.split(/,|\.(?!\d)|\+|\bund\b|\bsowie\b|\bdazu\b|\n/)) {
    const pieces = part.split(/\bmit\b/);
    pieces.forEach((piece, i) => {
      if (piece.trim()) segments.push({ text: piece.trim(), isSide: i > 0 });
    });
  }
  return segments;
}

function findFood(text) {
  for (const { alias, food } of ALIASES) {
    const re = new RegExp(`(^|[^a-zäöüß])${alias.replace(/[-]/g, "\\-")}(n|en|s|e)?($|[^a-zäöüß])`);
    if (re.test(text)) return { food, alias };
  }
  // Teilwort-Treffer (z. B. "käsebrot" enthält "brot")
  for (const { alias, food } of ALIASES) {
    if (alias.length >= 4 && text.includes(alias)) return { food, alias };
  }
  return null;
}

function parseQuantity(tokens) {
  let qty = null;
  let unit = null;
  let factor = 1;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\d+(\.\d+)?$/.test(t) && qty === null) {
      qty = parseFloat(t);
      continue;
    }
    const m = t.match(/^(\d+(?:\.\d+)?)([a-zäöüß]+)$/);
    if (m && qty === null) {
      qty = parseFloat(m[1]);
      const u = matchUnit(m[2]);
      if (u) unit = u;
      continue;
    }
    if (t in NUMBER_WORDS && qty === null) {
      qty = NUMBER_WORDS[t];
      continue;
    }
    if (t in SIZE_WORDS) { factor *= SIZE_WORDS[t]; continue; }
    if (!unit) {
      const u = matchUnit(t);
      if (u) unit = u;
    }
  }
  return { qty, unit, factor };
}

function matchUnit(token) {
  for (const [re, key, grams, liquid] of UNIT_ALIASES) {
    if (re.test(token)) return { key, grams: grams ?? null, liquid: !!liquid };
  }
  return null;
}

function unitGrams(food, unit) {
  if (unit.grams) return unit.grams;
  if (unit.key === "portion") return food.portion;
  return food.units?.[unit.key] ?? GENERIC_UNITS[unit.key] ?? food.portion;
}

/**
 * Zerlegt die Eingabe in Positionen mit Menge. Nährwerte werden hier noch nicht berechnet.
 * Jede Position: { label, query, grams, drink, local, localExact }
 *  - query: Suchbegriff für die Online-Datenbank (Mengenwörter entfernt)
 *  - grams: Menge in g/ml, oder null wenn unbekannt (dann entscheidet die Datenquelle)
 *  - local: Treffer in der eingebauten Liste (oder null)
 *  - localExact: true, wenn der Suchbegriff genau ein allgemeines Lebensmittel der Liste ist
 */
export function parseMeal(input) {
  const text = normalize(input);
  const entries = [];
  const unknown = [];
  let lastMain = null; // zuletzt erkanntes Hauptlebensmittel (für "mit …")

  for (const seg of splitSegments(text)) {
    const cleaned = seg.text.replace(FILLER, " ").replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const tokens = cleaned.split(" ");
    const { qty, unit, factor } = parseQuantity(tokens);
    // Mengen-, Einheiten- und Größenwörter entfernen, damit z. B. "ein" nicht als "Ei" erkannt wird
    const foodText = tokens.filter((t) => !(t in NUMBER_WORDS) && !(t in SIZE_WORDS) && !matchUnit(t)
      && !/^\d/.test(t)).join(" ");

    if (!foodText) {
      // "Eis mit zwei Kugeln": nur Mengenangabe -> auf vorherige Position anwenden
      const prev = entries[entries.length - 1];
      if (prev && unit && seg.isSide) {
        prev.grams = (qty ?? 1) * (prev.local ? unitGrams(prev.local, unit) : unit.grams ?? GENERIC_UNITS[unit.key] ?? 100) * factor;
      } else {
        unknown.push(seg.text);
      }
      continue;
    }

    const match = findFood(foodText);
    const food = match?.food ?? null;
    // Genau ein allgemeines Lebensmittel der Liste ("Apfel") – nicht nur Teil eines Namens ("Müllermilch")
    const exact = !!match && new RegExp(`^${escapeRe(match.alias)}(n|en|s|e)?$`).test(foodText);
    let grams = null;
    if (food) {
      if (unit) grams = (qty ?? 1) * unitGrams(food, unit);
      else if (qty !== null) grams = qty * (food.units?.stück ?? food.units?.scheibe ?? food.portion);
      else if (seg.isSide) grams = lastMain?.pairs?.[food.n[0]] ?? food.side ?? food.portion;
      else grams = food.portion;
    } else if (unit) {
      grams = (qty ?? 1) * (unit.grams ?? GENERIC_UNITS[unit.key] ?? 100);
    }
    if (grams !== null) grams *= factor;

    entries.push({
      label: capitalize(foodText),
      query: foodText,
      grams,
      count: unit ? null : qty, // "2 Müsliriegel" ohne Einheit -> Anzahl Portionen
      factor,
      drink: isDrinkEntry(food, foodText, unit, exact),
      local: food,
      localExact: exact,
      explicitAmount: !!unit, // "200 g", "2 Scheiben" – "eine"/"zwei" allein zählt als Anzahl
      unitKnown: !!unit,
    });
    if (!seg.isSide && food) lastMain = food;
  }
  return { entries, unknown };
}

/** Nährwerte für eine Menge aus Werten pro 100 g berechnen. */
export function nutritionFor(per100, grams, name, drink, source) {
  grams = Math.round(grams);
  const ratio = grams / 100;
  return {
    name,
    amount: `${grams} ${drink ? "ml" : "g"}`,
    kcal: Math.round(per100.k * ratio),
    protein: round1(per100.p * ratio),
    carbs: round1(per100.c * ratio),
    fat: round1(per100.f * ratio),
    source,
  };
}

export const OFFLINE_SOURCE = "Offline-Liste";

/** Nur mit der eingebauten Liste rechnen (Fallback ohne Internet). */
export function estimateOffline(input) {
  const { entries, unknown } = parseMeal(input);
  const items = [];
  for (const e of entries) {
    if (!e.local) {
      unknown.push(e.query);
      continue;
    }
    items.push(nutritionFor(e.local, e.grams, capitalize(e.query), e.drink, OFFLINE_SOURCE));
  }
  return { items, unknown };
}

const SOLID_UNITS = new Set(["scheibe", "stück", "riegel", "tafel", "kugel", "teller", "handvoll", "würfel", "tüte"]);
const LIQUID_UNITS = new Set(["tasse", "glas", "flasche", "dose", "maß"]);
const DRINK_WORDS = /(saft|drink|getränk|limo|limonade|tee|kaffee|milch|bier|wein|wasser|cola|shake|smoothie|schorle)$/;

function isDrinkEntry(food, foodText, unit, exact) {
  if (unit?.liquid || LIQUID_UNITS.has(unit?.key)) return true;
  if (SOLID_UNITS.has(unit?.key)) return false;
  if (food && exact) return isDrink(food);
  return DRINK_WORDS.test(foodText);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

export function isDrink(food) {
  return ["kaffee", "tee", "wasser", "cola", "apfelsaft", "bier", "wein", "sekt", "milch",
    "hafermilch", "apfelschorle", "smoothie", "cappuccino", "latte macchiato", "cola zero",
    "alkoholfreies bier", "fettarme milch"].includes(food.n[0]);
}

const round1 = (x) => Math.round(x * 10) / 10;
export const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
