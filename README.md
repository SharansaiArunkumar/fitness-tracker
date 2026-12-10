# FitTrack

A mobile-friendly meal and workout diary on GitHub Pages with food lookup through the existing `fittrack-api` Cloudflare Worker.

Meals, workouts, and favorites stay in the current browser. FitTrack retains the original `meals` and `workouts` storage keys. Keep the Pages origin and browser profile you already use to retain access to your saved entries. Food searches and barcodes go to the Worker. Packaged-food queries are forwarded to Open Food Facts.

## Deploy on Cloudflare Workers Free

1. From the repository root, sign in with `npx wrangler login` using the Cloudflare account that owns `fittrack-api`. In the dashboard, confirm that account is on **Workers Free** and that `fittrack-api` is the intended Worker.
2. Keep `name = "fittrack-api"` in `wrangler.toml`. Update `ALLOWED_ORIGIN` only if you use a custom Pages domain. Use the full origin, such as `https://fit.example.org`, without a repository path or trailing slash.
3. Run `npx wrangler deploy`. The configuration deploys `worker.js` to the existing Worker with lookup rate limiting and AI disabled. Copy the HTTPS endpoint that Wrangler prints.
4. Open `fittrack-config.js` and set `window.FITTRACK_WORKER_URL` to that endpoint. Commit that change and publish the frontend through your existing GitHub Pages configuration. The Worker URL is public and the default setup requires no API keys.
5. Open `/health` on the Worker and confirm it returns `"lookup": true`. From the published Pages site, search for `I had a medium Baja Blast from Taco Bell`. Open the food result and check the serving size and Taco Bell source. Try a package barcode and grant camera access when prompted. Manual barcode entry is available on devices without camera access.

The Worker allows requests from the configured browser origin and rate-limits lookups per IP at each Cloudflare location. CORS controls browser access. The API serves public food information and has no access to the browser's diary.

## Optional AI on Workers Free

Cloudflare lists Gemma 4 26B A4B IT for Workers AI and excludes it from the models requiring paid billing as of December 10, 2026. Workers Free includes 10,000 Neurons daily. When the allowance runs out on the Free plan, the API returns an error and FitTrack falls back to its built-in query parser. Account-specific eligibility and live inference can be checked by the account owner. Keep AI disabled if the dashboard requests a payment method or plan upgrade. [Cloudflare pricing and model eligibility](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Gemma model documentation](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)

When eligible, decide whether to send search phrases to Workers AI. To enable it on Workers Free, set `ENABLE_AI = "true"` under `[vars]`, append the following to `wrangler.toml`, and run `npx wrangler deploy` again. [Workers AI binding documentation](https://developers.cloudflare.com/workers-ai/configuration/bindings/)

```toml
[ai]
binding = "AI"
```

AI helps rewrite packaged-food searches. Ingredient and nutrition values come from linked product sources. With AI disabled, common diary phrasing, known spellings, and curated menu matches still work.

## Food coverage

- The initial restaurant catalog covers a small selection of Taco Bell U.S. items. The regular, Zero Sugar, and Freeze Baja Blast drinks have separate matches. The regular medium fountain drink is listed at 280 calories. Menu data can differ by location, so check the linked restaurant information for the exact order. [Taco Bell medium drinks menu](https://www.tacobell.com/food/drinks?store=040532) · [Taco Bell ingredients and allergens](https://www.tacobell.com/nutrition/allergen-info)
- Open Food Facts provides packaged-food search, barcode records, and uploaded labels when available. The community-contributed records can be incomplete. Each result links to its record so you can compare it against the package. [Open Food Facts API and reuse terms](https://openfoodfacts.github.io/openfoodfacts-server/api/)
