// Nährwerte online aus Open Food Facts (https://world.openfoodfacts.org, Daten unter ODbL).
// Für jede erkannte Position wird die Datenbank durchsucht. Die eingebaute Liste springt ein,
// wenn nichts Passendes gefunden wird, der Treffer unplausibel ist oder der Dienst nicht antwortet.
import { parseMeal, nutritionFor, OFFLINE_SOURCE } from "./parser.js";

export const ONLINE_SOURCE = "Open Food Facts";

const SEARCH_URL = "https://world.openfoodfacts.org/cgi/search.pl";
const CACHE_KEY = "kalorien.offcache.v1";
const CACHE_DAYS = 30;
const TIMEOUT_MS = 10000;
// Weicht der Online-Wert bei allgemeinen Lebensmitteln stärker ab, ist der Treffer vermutlich
// ein verarbeitetes Produkt (z. B. Apfelchips statt Apfel) – dann gilt die eingebaute Liste.
const MAX_DEVIATION = 0.4;

// ---------- Cache (spart Anfragen; Open Food Facts erlaubt nur ca. 10 Suchen pro Minute) ----------
function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
  } catch {
    return {};
  }
}
function saveCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch { /* Speicher voll oder gesperrt – dann eben ohne Cache */ }
}

class ServiceUnavailable extends Error {}

const normalizeName = (s) => (s || "").toLowerCase()
  .replace(/ß/g, "ss").replace(/[^a-zäöü0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Sucht ein Lebensmittel und liefert Werte pro 100 g (Median der passenden Treffer) oder null. */
export async function lookupFood(query, fetchImpl = fetch) {
  const key = normalizeName(query);
  const cache = loadCache();
  const hit = cache[key];
  if (hit && Date.now() - hit.t < CACHE_DAYS * 864e5) return hit.v;

  const params = new URLSearchParams({
    search_terms: query,
    search_simple: "1",
    action: "process",
    json: "1",
    page_size: "24",
    sort_by: "unique_scans_n",
    tagtype_0: "countries",
    tag_contains_0: "contains",
    tag_0: "germany",
    fields: "product_name,product_name_de,brands,nutriments,serving_quantity,quantity",
    app_name: "Kalorienzaehler",
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let data;
  try {
    const res = await fetchImpl(`${SEARCH_URL}?${params}`, { signal: ctrl.signal });
    if (res.status === 429 || res.status >= 500) throw new ServiceUnavailable(`HTTP ${res.status}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    throw err instanceof ServiceUnavailable ? err : new ServiceUnavailable(err.message);
  } finally {
    clearTimeout(timer);
  }

  // Nur Produkte mit Kalorienangabe, deren Name zu allen Suchwörtern passt
  const words = key.split(" ").filter((w) => w.length > 1);
  const matches = (data.products || []).filter((p) => {
    const n = p.nutriments || {};
    const kcal = n["energy-kcal_100g"];
    if (typeof kcal !== "number" || kcal < 0 || kcal > 900) return false;
    // Jedes Suchwort muss ein Wort im Namen beginnen oder beenden
    // (deutsche Zusammensetzungen: "Markenbutter" ist Butter, "Roggenvollkornbrot" ist Vollkornbrot)
    const nameWords = normalizeName(`${p.product_name_de || p.product_name || ""} ${p.brands || ""}`).split(" ");
    return words.every((w) => nameWords.some((nw) => nw.startsWith(w) || nw.endsWith(w)));
  });

  let value = null;
  if (matches.length) {
    const num = (p, k) => (typeof p.nutriments[k] === "number" ? p.nutriments[k] : 0);
    const servings = matches.map((p) => Number(p.serving_quantity)).filter((x) => x > 0 && x < 2000);
    value = {
      k: median(matches.map((p) => num(p, "energy-kcal_100g"))),
      p: median(matches.map((p) => num(p, "proteins_100g"))),
      c: median(matches.map((p) => num(p, "carbohydrates_100g"))),
      f: median(matches.map((p) => num(p, "fat_100g"))),
      serving: servings.length ? median(servings) : null,
      // Packungsangabe wie "400 ml" oder "100 g" -> Getränk?
      liquid: (() => {
        const units = matches.map((p) => /\d\s*(ml|cl|l)\b/i.test(p.quantity || "") ? 1
          : /\d\s*(g|kg)\b/i.test(p.quantity || "") ? 0 : null).filter((x) => x !== null);
        return units.length ? median(units) >= 0.5 : null;
      })(),
      n: matches.length,
      example: matches[0].product_name_de || matches[0].product_name,
    };
  }
  cache[key] = { t: Date.now(), v: value };
  saveCache(cache);
  return value;
}

/**
 * Berechnet eine Mahlzeit mit Open Food Facts; die eingebaute Liste dient als Absicherung.
 * Ergebnis: { items, unknown, note, online } – jede Position trägt ihre Quelle in `source`.
 */
export async function estimateOnline(input, fetchImpl = fetch) {
  const { entries, unknown } = parseMeal(input);
  const items = [];
  let serviceDown = false;
  let onlineCount = 0;

  for (const e of entries) {
    let online = null;
    if (!serviceDown) {
      try {
        online = await lookupFood(e.query, fetchImpl);
      } catch (err) {
        if (err instanceof ServiceUnavailable) serviceDown = true; // weitere Anfragen sparen
      }
    }

    // Allgemeines Lebensmittel und Online-Wert weicht stark ab -> unpassender Treffer
    if (online && e.local && e.localExact) {
      const dev = Math.abs(online.k - e.local.k) / Math.max(e.local.k, 1);
      if (e.local.k > 5 && dev > MAX_DEVIATION) online = null;
    }

    if (online) {
      // Ohne Mengenangabe bei Markenprodukten die Packungs-/Portionsgröße aus der Datenbank nehmen
      const useServing = !e.explicitAmount && !e.localExact && online.serving;
      const grams = (!useServing && e.grams) || (e.count ?? 1) * (online.serving ?? 100) * e.factor;
      const drink = e.unitKnown || online.liquid === null ? e.drink : online.liquid;
      items.push(nutritionFor(online, grams, e.label, drink, ONLINE_SOURCE));
      onlineCount++;
    } else if (e.local) {
      items.push(nutritionFor(e.local, e.grams, e.label, e.drink, OFFLINE_SOURCE));
    } else {
      unknown.push(e.query);
    }
  }

  let note = "";
  if (serviceDown) note = "Open Food Facts ist gerade nicht erreichbar – Werte aus der eingebauten Liste.";
  return { items, unknown, note, online: onlineCount };
}
