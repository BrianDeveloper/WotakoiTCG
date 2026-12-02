# Wotakoi TCG

Base de la aplicación de cartas para Web y Android.

## Estructura

- `client/`: React, TypeScript, Vite, Tailwind CSS, Supabase Auth y Capacitor.
- `server/`: API Express con cliente Supabase de uso exclusivo del servidor.
- `supabase/schema.sql`: esquema base limpio, sin sobres ni Roleplay.

## Funcionalidad implementada

Incluye Inicio con banners, tasas y misiones diarias; herramientas de catálogo y
configuración de banners para administradores; colección con favoritos; mercado
con ventas directas y subastas; perfil editable y una vista independiente de
Preferencias para personalizar el acento y el patrón general de la interfaz; y un
panel social con amistades, intercambios y regalos de cartas. Las operaciones
económicas y sociales dependen de funciones transaccionales de PostgreSQL.

El lobby y las partidas jugables de Adivina el Personaje, Silueta Express,
Memorama y Trivia están conectados a la API y al esquema local. Las suites
pgTAP de comercio (17 casos) y minijuegos (34 casos) pasan, al igual que el
lint del esquema y los builds de cliente y servidor. Aún falta validar los
flujos completos desde la interfaz con una sesión autenticada antes de
desplegar. El calendario de adviento anual ofrece 31 recompensas compartidas,
con casillas recuperables durante diciembre y reclamos validados
transaccionalmente por usuario. El panel de Admin permite ajustar los premios
de cada día y sus fondos por URL o mediante imágenes subidas a Storage.

El `.env` existente en la raíz se conserva y no se versiona. `SUPABASE_SERVICE_ROLE_KEY`
y `DATABASE_URL` son exclusivamente del servidor; solo las variables `VITE_*` se
exponen al cliente.

## Desarrollo local

Instala dependencias dentro de cada paquete:

```powershell
Push-Location client; npm install; Pop-Location
Push-Location server; npm install; Pop-Location
```

Inicia cada proceso en su propia ventana de PowerShell:

```powershell
Push-Location client; npm run dev
```

```powershell
Push-Location server; npm run dev
```

El cliente usa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`. La API usa
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PORT` y `CLIENT_ORIGIN`.

## OAuth con Discord

Para el proyecto remoto, configura Discord como proveedor en **Supabase Dashboard
→ Authentication → Providers → Discord**, registra la URL de callback que
muestra Supabase en Discord Developer Portal y permite la URL web de producción
y `com.wotakoitcg.app://auth/callback`.

Para Supabase local, `supabase/config.toml` habilita Discord y lee sus
credenciales del entorno. En la misma ventana de PowerShell donde iniciarás
Supabase, configura los valores del Discord Application antes de `supabase start`:

```powershell
$env:SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID = 'TU_CLIENT_ID'
$env:SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET = 'TU_CLIENT_SECRET'
```

En Discord Developer Portal, registra el callback local
`http://127.0.0.1:54321/auth/v1/callback`. Las URLs `localhost` y `127.0.0.1`
de Vite en los puertos 5173 y 5174 están permitidas; la URL local de respaldo
es `http://127.0.0.1:5174`. No guardes el secreto en el cliente ni lo agregues
al repositorio.

El primer inicio de sesión crea automáticamente el perfil y la billetera mediante
el trigger definido en el esquema.

En el perfil, el botón de lápiz permite cambiar el avatar y el banner mediante
una URL HTTPS o subiendo una imagen PNG, JPG, WEBP o GIF de hasta 5 MB. Para
habilitar las subidas, aplica la migración
`supabase/migrations/20261202100000_profile_media_storage.sql`; el bucket es
público para mostrar las imágenes y las políticas limitan la carga y eliminación
de archivos al directorio del usuario autenticado.

## Primer administrador

Después de iniciar sesión una vez, usa el ID de tu usuario de `auth.users` para
asignar el rol en el SQL Editor de Supabase:

```sql
insert into public.user_roles (user_id, role)
values ('UUID_DEL_USUARIO', 'admin')
on conflict do nothing;
```

La API verifica el token y ese rol antes de permitir búsquedas o cambios en el
catálogo y en los banners. El panel permite configurar nombre, descripción,
fondo por URL o subida, costo y tasas de rareza del banner permanente; para los
limitados, además, vigencia, cartas destacadas y pool de tiradas. Los tiros
están disponibles en `x1` y `x10` y no tienen límite diario.

## Android

```powershell
Push-Location client; npm run cap:sync; npm run cap:open:android
```

La sincronización actualiza los recursos web y los plugins nativos. Para compilar
el APK/AAB hace falta Android Studio con Android SDK instalado.

## Base de datos

`supabase/schema.sql` es un baseline para un proyecto Supabase nuevo y vacío.
El baseline se aplicó a una instancia local desechable y `supabase db lint --local`
terminó sin errores. La validación encontró y corrigió una referencia
ambigua en `create_trade_offer`; el lint posterior quedó limpio. Las tablas
públicas tienen RLS habilitado y no hay tablas de sobres ni Roleplay.

`supabase/migrations/20261202005356_initial_schema.sql` recrea la base inicial.
Para bases ya creadas, aplica las migraciones incrementales en orden
cronológico. Entre ellas,
`supabase/migrations/20261202110000_advent_calendar.sql` para instalar las
recompensas, el historial y la operación atómica de reclamo del calendario,
`supabase/migrations/20261202120000_advent_calendar_media.sql` para habilitar
los fondos subidos, limitados a administradores, y
`supabase/migrations/20261202130000_banner_media_and_batch_pulls.sql` para los
fondos de banners y las tiradas `x1`/`x10` atómicas, y
`supabase/migrations/20261202140000_remove_banner_daily_limits.sql` para quitar
el límite diario de tiradas. Estas dos últimas migraciones aún no se validaron
contra una instancia PostgreSQL local.
**Nada se ha aplicado a la base remota.** Antes de desplegar, valida los
flujos completos de interfaz/API con una sesión autenticada y revisa el plan
de migración para cualquier base que no esté vacía.

Para validar localmente, inicia Docker Desktop y usa `supabase start`,
`supabase db reset --local --no-seed` y `supabase db lint --local`. El reinicio
local descarta los datos de desarrollo y vuelve a aplicar las migraciones.

La búsqueda oficial de MyAnimeList requiere `MAL_CLIENT_ID` en el `.env` de la
raíz del proyecto. Los metadatos de AniList y MyAnimeList no garantizan español
latino: revisa y corrige el nombre y la descripción antes de guardar. Fandom
busca wikis españolas candidatas por subdominio; al elegir una, importa los
personajes desde sus categorías disponibles. La importación de elenco permite
limitar la cantidad de personajes nuevos y omite los que ya existen en el
catálogo o están en la cola. Para resultados de MyAnimeList, el elenco se busca
primero en AniList por `idMal` y usa Jikan únicamente como fallback.
