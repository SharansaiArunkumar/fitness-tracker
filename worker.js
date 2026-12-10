const SITE = "https://sharansaiarunkumar.github.io";
const OFF = "https://world.openfoodfacts.org";
const TACO = "https://www.tacobell.com";
const FIELDS = "code,product_name,brands,ingredients_text,allergens,serving_size,nutrition_data_per,image_front_small_url,image_nutrition_url,nutriments";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const restaurants = ["taco bell", "mcdonalds", "starbucks", "chipotle", "wendys", "chick fil a", "burger king", "subway", "dominos", "kfc", "panera", "dunkin"];
const vocabulary = new Set(("medium small large baja blast freeze zero sugar dirty mountain dew greek yogurt chicken crunchy taco supreme soft bean burrito " + restaurants.join(" ")).split(" "));

function clean(value) {
  return value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function oneEdit(a, b) {
  if (a.length > b.length) return oneEdit(b, a);
  if (b.length - a.length > 1) return false;
  let index = 0;
  while (index < a.length && a[index] === b[index]) index++;
  if (a.length !== b.length) return a.slice(index) === b.slice(index + 1);
  return a.slice(index + 1) === b.slice(index + 1) ||
    (a[index] === b[index + 1] && a[index + 1] === b[index] && a.slice(index + 2) === b.slice(index + 2));
}

function parseQuery(raw) {
  const cleaned = clean(raw);
  const words = cleaned.split(" ").map(word => {
    if (word.length < 3 || vocabulary.has(word)) return word;
    const matches = [...vocabulary].filter(candidate => oneEdit(word, candidate));
    return matches.length === 1 ? matches[0] : word;
  });
  const corrected = words.join(" ");
  const query = corrected
    .replace(/^(?:(?:i|we) (?:just )?(?:had|ate|drank|ordered|got|tried) |(?:find|search for|look up) )/, "")
    .replace(/^(?:a |an |some |one |two |\d+ )/, "")
    .replace(/ (?:for (?:breakfast|lunch|dinner|a snack)|today|yesterday)$/, "")
    .replace(/\bfrom\b/g, "").replace(/ +/g, " ").trim();
  return { query, corrected: cleaned !== corrected, restaurant: restaurants.find(name => (" " + query + " ").includes(" " + name + " ")) };
}

const menu = [
  ["baja blast", "MTN DEW® Baja Blast® Fountain Drink", "food/drinks/mtn-dew-baja-blast", { medium: 280, large: 410 }],
  ["baja blast zero", "MTN DEW® Baja Blast® Zero Sugar Fountain Drink", "food/drinks/mtn-dew-baja-blast-zero-sugar", { medium: 10, large: 15 }],
  ["baja blast freeze", "MTN DEW® Baja Blast® Freeze", "food/drinks/mtn-dew-baja-blast-freeze", {}],
  ["crunchy taco", "Crunchy Taco", "food/tacos/crunchy-taco", {}],
  ["bean burrito", "Bean Burrito", "food/burritos/bean-burrito", {}]
];

function menuItem({ query, restaurant }) {
  if (restaurant !== "taco bell") return null;
  const words = new Set(query.split(" "));
  const size = ["small", "medium", "large"].find(value => words.has(value));
  const name = query.replace(/\b(?:taco bell|mtn dew|mountain dew|fountain drink|small|medium|large|regular|sugar)\b/g, "")
    .replace(/ +/g, " ").trim();
  const match = menu.find(([key]) => key === name);
  if (!match) return null;
  const [key, title, path, energy] = match;
  const portion = size && size[0].toUpperCase() + size.slice(1);
  return {
    code: "taco-bell-" + key.replaceAll(" ", "-") + (size ? "-" + size : ""),
    product_name: [portion, title].filter(Boolean).join(" "),
    brands: "Taco Bell",
    source: "Taco Bell U.S. menu",
    source_url: TACO + "/" + path,
    ingredients_url: TACO + "/nutrition/allergen-info",
    nutrition_url: TACO + "/nutrition/info",
    nutrition_basis: energy[size] === undefined ? "" : "Per " + size + " item, as listed on the U.S. menu",
    nutriments: energy[size] === undefined ? {} : { "energy-kcal_serving": energy[size] }
  };
}

function packagedProduct(product) {
  return {
    ...product,
    source: "Open Food Facts · community-contributed label data",
    source_url: OFF + "/product/" + encodeURIComponent(product.code ?? "")
  };
}

async function offFetch(path, ctx, missingOK = false) {
  const url = OFF + path;
  const cache = globalThis.caches?.default;
  const key = new Request(url);
  const saved = await cache?.match(key);
  if (saved) return saved.json();
  const response = await fetch(url, {
    headers: { "User-Agent": "FitTrack/1.0 (https://github.com/SharansaiArunkumar/fitness-tracker)" },
    signal: AbortSignal.timeout(7000)
  });
  if (missingOK && response.status === 404) return null;
  if (!response.ok) throw new Error("Open Food Facts unavailable");
  const data = await response.json();
  if (cache && ctx) {
    ctx.waitUntil(cache.put(key, Response.json(data, {
      headers: { "Cache-Control": "public, max-age=3600" }
    })).catch(() => {}));
  }
  return data;
}

async function aiQuery(query, env) {
  if (env.ENABLE_AI !== "true" || !env.AI || !env.LOOKUP_LIMITER) return null;
  try {
    const result = await env.AI.run(MODEL, {
      messages: [
        { role: "system", content: "Extract one English food search phrase from the user text. Correct spelling and preserve any explicit restaurant, brand, size and variant. Never add facts, nutrition, ingredients, or words absent from the intended food description. Reply with only the phrase." },
        { role: "user", content: query }
      ],
      max_completion_tokens: 48,
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0
    });
    const output = (result.choices?.[0]?.message?.content ?? result.response)?.trim();
    if (output && /^[\p{L}\p{N}][\p{L}\p{N} .,'’&-]{1,99}$/u.test(output)) return output;
  } catch {
    // Lookups remain usable if inference is unavailable or the Free quota is exhausted.
  }
  return null;
}

async function identify(raw, env, ctx) {
  const parsed = parseQuery(raw);
  const official = menuItem(parsed);
  if (official) return { products: [official], query: parsed.query, corrected: parsed.corrected };
  if (parsed.restaurant) return { products: [], query: parsed.query, restaurant: parsed.restaurant };
  const ai = await aiQuery(parsed.query, env);
  // A model suggestion can refine a packaged-food query, but cannot select an official menu record.
  const rewritten = ai ? parseQuery(ai) : null;
  const query = rewritten?.query && !rewritten.restaurant ? rewritten.query : parsed.query;
  if (query.length < 2) return { products: [], query };
  const params = new URLSearchParams({
    search_terms: query, search_simple: "1", action: "process",
    json: "1", page_size: "8", fields: FIELDS
  });
  const data = await offFetch("/cgi/search.pl?" + params, ctx);
  return {
    query,
    corrected: parsed.corrected || query !== parsed.query,
    products: (data.products ?? []).filter(product => product.product_name).map(packagedProduct)
  };
}

export default {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowed = env.ALLOWED_ORIGIN || SITE;
    const headers = { "Vary": "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (origin === allowed) headers["Access-Control-Allow-Origin"] = allowed;
    const json = (body, status = 200) => Response.json(body, { status, headers });

    if (origin && origin !== allowed) return json({ error: "Origin is not allowed." }, 403);
    if (request.method === "GET" && ["/", "/health"].includes(url.pathname)) {
      return json({ ok: true, service: "fittrack-api", lookup: true });
    }
    const barcode = url.pathname.match(/^\/barcode\/(\d{8}|\d{12,14})$/)?.[1];
    if (url.pathname !== "/identify" && !barcode) return json({ error: "Route not found." }, 404);
    if (request.method === "OPTIONS" && origin === allowed) {
      return new Response(null, { status: 204, headers: { ...headers,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }});
    }
    if (request.method !== (barcode ? "GET" : "POST")) return json({ error: "Method not allowed." }, 405);
    if (!origin) return json({ error: "Open FitTrack to search the food database." }, 403);
    try {
      if (env.LOOKUP_LIMITER) {
        const key = request.headers.get("CF-Connecting-IP") || "unknown";
        if (!(await env.LOOKUP_LIMITER.limit({ key })).success) {
          return json({ error: "Too many lookups. Try again in a minute." }, 429);
        }
      }
      if (barcode) {
        const data = await offFetch("/api/v2/product/" + barcode + ".json?fields=" + encodeURIComponent(FIELDS), ctx, true);
        return data?.status === 1 && data.product?.product_name
          ? json({ product: packagedProduct(data.product) })
          : json({ error: "Product not found. You can enter it manually." }, 404);
      }

      if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
        return json({ error: "Send a JSON food description." }, 415);
      }
      let bytes = 0;
      const decoder = new TextDecoder();
      let body = "";
      for await (const chunk of request.body ?? []) {
        bytes += chunk.byteLength;
        if (bytes > 2048) return json({ error: "Food description is too long." }, 413);
        body += decoder.decode(chunk, { stream: true });
      }
      let query;
      try { query = JSON.parse(body + decoder.decode())?.query; } catch {}
      if (typeof query !== "string" || query.trim().length < 2 || query.length > 240) {
        return json({ error: "Enter a food description between 2 and 240 characters." }, 400);
      }
      return json(await identify(query.trim(), env, ctx));
    } catch {
      return json({ error: "Food lookup is temporarily unavailable. Try again or enter the food manually." }, 502);
    }
  }
};
