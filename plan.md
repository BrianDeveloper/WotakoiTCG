# Plan de migración a Supabase Edge Functions + GitHub Pages

## Objetivo
Migrar el backend Express de `server/` a **Supabase Edge Functions con Deno 2**, mantener el frontend React/Vite sin romper sus rutas `/api/*`, y publicar `client/` en **GitHub Pages** (`https://briandeveloper.github.io/WotakoiTCG/`).

## Estado actual
- Backend actual: Express en `server/src/routes/*` con 9 routers: `home`, `collection`, `market`, `profile`, `social`, `adventCalendar`, `admin`, `catalogSearch`, `minigames`.
- Frontend actual: `client/src/lib/api.ts` llama a `${VITE_API_URL}${path}` con paths `/api/…` y `Authorization: Bearer <supabase-jwt>`.
- Auth actual: `server/src/middleware/requireUser.ts` valida `supabaseAdmin.auth.getUser(token)`; `server/src/middleware/requireAdmin.ts` verifica `public.is_admin()`.
- `minigames` usa `sharp` nativo; no es compatible con Edge Functions sin sustituirlo.
- Build/typecheck del server ya pasan; el frontend compila.
- No se ha modificado ningún archivo en este modo.

## Decisión de arquitectura
Crear **una sola Edge Function `api`** con **Hono**, no 56 funciones separadas.

Razones:
- menos cold starts y menos configuración;
- un solo punto de CORS/auth;
- conserva los paths `/api/*` y los componentes React sin reescribirlos;
- mantiene lógica de negocio, Zod y RPCs casi idéntica al Express actual.

Ruta sugerida:
```txt
supabase/functions/api/deno.json
supabase/functions/api/index.ts
supabase/functions/api/routes/*.ts
supabase/functions/api/middleware/*.ts
supabase/functions/api/lib/*.ts
```

## Punto importante de routing Supabase
Hay que verificar el prefijo real en `supabase functions serve` antes de fijar variables.

Supabase llama funciones así:
```txt
https://<project-ref>.supabase.co/functions/v1/<function-name>[/extra-path]
```

Como el frontend llama `${VITE_API_URL}/api/…`, hay dos formas seguras. Elegir una y probarla; no mezclar.

### Opción recomendada
Función llamada `api`; frontend:
```txt
VITE_API_URL=https://<project-ref>.supabase.co/functions/v1/api
```
y dentro de Hono montar rutas con `/api`. La URL final queda `/functions/v1/api/api/…`, pero el frontend no cambia y las rutas internas siguen `/api/*`.

### Alternativa
Si se prefiere exactamente `VITE_API_URL=https://<project-ref>.supabase.co/functions/v1`, montar rutas en Hono sin `/api`, o quitar el prefijo `/api` dentro de la función. No usar ambas cosas a la vez.

## Plan por fases

### Fase 0 — Inventario y compatibilidad Deno 2
1. Confirmar versión Deno disponible (`supabase functions serve` / `deno check`).
2. Buscar imports no soportados en `server/src`: `node:`, `sharp`, `fs`, `path`, `process`, `Buffer`, `crypto`, `http`, `https`, `os`, `stream`, `child_process`, `net`, `tls`.
3. Confirmar que `zod`, `@supabase/supabase-js`, `hono` y utilidades pueden cargarse con `npm:` / `jsr:` en Supabase Edge Functions.
4. Mantener `server/` intacto para desarrollo local y rollback; no borrar el backend Express todavía.

### Fase 1 — Esqueleto Edge Function + CORS + Auth
1. Crear `supabase/functions/api/deno.json` e `index.ts`.
2. Crear `supabaseAdmin` con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
3. `[functions.api] verify_jwt = false` en `supabase/config.toml`.
   - Reason: permitir `OPTIONS` CORS y manejar auth manualmente.
   - La auth real sigue siendo `supabaseAdmin.auth.getUser(token)`.
4. Implementar `requireUser` equivalente: exigir `Authorization: Bearer …`, `apikey` opcional, `supabaseAdmin.auth.getUser`, responder `401`.
5. Implementar `requireAdmin` equivalente: reutilizar `public.is_admin()` con `supabaseAdmin.rpc('is_admin')`.
6. CORS multi-origen vía `ALLOWED_ORIGINS`: `https://briandeveloper.github.io`, `http://localhost:5173`, `capacitor://localhost`, `http://localhost`.
7. `OPTIONS` devolver `204`, permitir `Authorization`, `apikey`, `Content-Type`, `x-client-info`, `x-supabase-client-platform`, etc.

### Fase 2 — Portar routers Express → Hono
Preservar paths y respuestas. Mantener Zod schemas y llamadas RPC. Sustituir `req/res` por Hono `c`, `await c.req.json()`, `c.json(...)`, `c.text(...)`, `c.redirect(...)`.

Orden sugerido:
1. `home.ts`
   - `GET /api/home`
   - `GET /api/banners/:slug/pool`
   - `POST /api/banners/:slug/pull`
   - `POST /api/tickets/drop/claim`
   - `POST /api/tickets/daily/claim`
   - `POST /api/quests/:id/claim`
   - `GET /api/banners/permanent`
   - `PUT /api/banners/permanent`
   - `GET /api/banners/permanent/rates`
   - `PUT /api/banners/permanent/rates`
2. `collection.ts`
   - `GET /api/collection`
   - `PATCH /api/collection/:userCardId/favorite`
   - `GET/POST/PUT/DELETE /api/collection/albums*`
3. `market.ts`
   - `GET/POST /api/market/auctions*`
   - `GET/POST /api/market/auctions/:id/*`
4. `profile.ts`
   - `GET/PUT /api/profile/me*`
   - `POST /api/profile/avatar*`
5. `social.ts`
   - `/api/users/*`, `/api/social`, `/api/friendships*`, `/api/trades*`, `/api/gifts*`
6. `adventCalendar.ts`
   - `GET /api/advent-calendar`
   - `POST /api/advent-calendar/:day/claim`
   - `GET/PUT /api/admin/advent-calendar*`
7. `admin.ts`
   - `GET /api/admin/me`
   - `/api/admin/quests*`
   - `/api/admin/cards*`
   - `/api/admin/banners*`
   - `PUT /api/admin/users/:userId/*`
8. `catalogSearch.ts`
   - `GET /api/catalog/search`
   - `GET /api/catalog/cast`
   - Verificar `fetch` a AniList, MAL/Jikan, TVMaze, Fandom sin API keys de servidor.
9. `minigames.ts`
   - Portar rutas existentes, pero reemplazar procesamiento de imagen.

### Fase 3 — Reemplazar `sharp` por librería Deno/WASM
`sharp` usa binarios nativos `libvips`; no sirve en Edge Functions.

Usar una librería WASM compatible con Deno/Supabase, p. ej. `@silvia-odwyer/photon`, o generar las imágenes en otro servicio y cachear resultados. Requisitos a conservar:
- `guess_character`: recortes progresivos por intento.
- `silhouette_express`: aplanado + negativo.
- `series_trivia`: normalización/proxy.
- Caché en memoria solo por isolate caliente; no asumir persistencia entre invocaciones.
- Procesar al vuelo si no hay caché.

### Fase 4 — Preparar `client/` para GitHub Pages
1. `vite.config.ts`: `base: process.env.VITE_BASE_PATH ?? '/'` .
   - GitHub Pages: `VITE_BASE_PATH=/WotakoiTCG/`.
   - Android/Capacitor/local dev siguen con `/`.
2. `App.tsx`: `<BrowserRouter basename={import.meta.env.BASE_URL}>`.
3. `client/public/404.html` + fallback SPA mínimo en `index.html`.
   - Soportar recarga de `/WotakoiTCG/collection`, `/WotakoiTCG/admin`, etc.
   - No perder `?code=…` de Discord OAuth.
4. `AuthProvider.tsx`: `redirectTo = new URL(import.meta.env.BASE_URL, window.location.origin).toString()`.
5. `api.ts`: incluir `apikey: import.meta.env.VITE_SUPABASE_ANON_KEY`.
6. Variables públicas `VITE_*`, nunca `SUPABASE_SERVICE_ROLE_KEY`.
7. Code‑splitting opcional con `React.lazy` para `AdminPage`, `MinigamesPage`, `CollectionPage`, `MarketPage`.

### Fase 5 — Supabase Auth/Discord + secretos
1. Secretos Edge Function:
   - `ALLOWED_ORIGINS`
   - opcional `CATALOG_*` si algún proveedor externo lo necesita.
   - `SUPABASE_SERVICE_ROLE_KEY` normalmente inyectada; no versionarla.
2. Supabase Dashboard → Authentication → URL Configuration:
   - Site URL: `https://briandeveloper.github.io/WotakoiTCG/`
   - Redirect URLs: `https://briandeveloper.github.io/WotakoiTCG/**`
   - Local: `http://localhost:5173/**`, `capacitor://localhost/**`.
3. Discord Developer Portal: registrar callback de Supabase Auth y la redirect URL pública de GitHub Pages.

### Fase 6 — Deploy Supabase Edge Function + GitHub Pages
1. Local:
```bash
supabase functions serve api --env-file supabase/.env.local
```
2. Secretos remotos:
```bash
supabase secrets set ALLOWED_ORIGINS="https://briandeveloper.github.io,http://localhost:5173,capacitor://localhost,http://localhost"
```
3. Deploy:
```bash
supabase functions deploy api
```
4. `.github/workflows/deploy-pages.yml`:
   - `npm ci`
   - `npm run build` en `client/`
   - env públicas: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`, `VITE_BASE_PATH=/WotakoiTCG/`
   - publicar `client/dist`.
   - GitHub repo → Settings → Pages → GitHub Actions.

## Verificación propuesta (ejecutar después, no ejecutado ahora)
```bash
# Server local aún debe pasar
cd server && npm run typecheck
cd server && npm run build

# Client debe pasar
cd client && npm run build

# Edge Functions
supabase functions serve api --env-file supabase/.env.local
supabase functions deploy api
```

Smoke tests manuales mínimos:
- `GET /functions/v1/api/health`
- `GET /api/home`
- `GET /api/collection`
- `POST /api/banners/permanente/pull`
- `GET /api/admin/me`
- `GET /api/catalog/search?query=...`
- minijuegos con imágenes procesadas
- Discord OAuth en GitHub Pages
- recarga SPA en rutas profundas
- Android Capacitor si aplica

## Riesgos / puntos a cerrar antes de implementar
1. **Routing Supabase vs frontend**: decidir `VITE_API_URL` final y montar Hono exactamente igual. Probar con `supabase functions serve`.
2. **`sharp` no es compatible con Deno**: sustituir por WASM o pipeline externo. Es el mayor bloqueante técnico.
3. **Deno/Edge imports**: evitar APIs Node nativas; usar shims solo si Supabase lo soporta.
4. **CORS/OAuth**: `verify_jwt=false` + auth manual + redirects GitHub Pages/Discord correctos.
5. **Service role**: nunca exponer `SUPABASE_SERVICE_ROLE_KEY` al frontend ni a GitHub Pages.
6. **Cold starts**: una función `api` reduce fragmentación, pero imports pesados (`sharp`, Supabase, Zod) pueden afectar latencia inicial.
7. **Caché de minijuegos**: no persistente entre isolates; usar procesamiento al vuelo + caché opcional.

## Definición de hecho
- [ ] Edge Function `api` desplegada en Supabase.
- [ ] Todos los paths `/api/*` actuales responden igual que Express.
- [ ] CORS funciona desde GitHub Pages, localhost y Capacitor.
- [ ] Discord login regresa correctamente a `/WotakoiTCG/`.
- [ ] `sharp` eliminado/replaceado; minijuegos funcionan.
- [ ] Frontend publicado en GitHub Pages con `basename`.
- [ ] `npm run build`, `npm run typecheck`, `supabase functions deploy api` pasan.
- [ ] Express original se conserva hasta validar rollback.
- [ ] Rollback posible volviendo `VITE_API_URL` al server Express y redesplegando Pages.

## Pregunta mínima antes de ejecutar
¿Confirmas **Opción recomendada** (`VITE_API_URL=https://<project-ref>.supabase.co/functions/v1/api` + Hono con `/api`) o prefieres usar exactamente `VITE_API_URL=https://<project-ref>.supabase.co/functions/v1`? Con esa decisión el plan queda listo para implementar.

No se han realizado cambios en el sistema.