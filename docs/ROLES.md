# Roles y rutas (FieldBase)

## Roles de aplicación

| Rol | Quién es | Landing |
|-----|----------|---------|
| `super_admin` | Operador de plataforma | `/owner/overview` (tarjetas: `/owner/payment-cards`) |
| `owner` | Dueño del negocio (tenant) | `/dashboard` |
| `admin` | Admin del tenant | `/dashboard` |
| `contractor` | Contratista (nav reducido) | `/dashboard` |
| `worker` | Personal de campo: solo ficha entrada y salida y ve sus propias horas | `/portal/payroll` |
| `viewer` | Solo lectura | `/dashboard` |

## No confundir

- **URL `/owner/*`** = consola de **plataforma** (`super_admin`)
- **Rol `owner`** = dueño de **empresa/tenant**

## Operador de plataforma (emails)

Configura en `.env.local` / Vercel:

- `SUPER_ADMIN_EMAIL` — email principal (ej. `admin@fieldbase.local`)
- `SUPER_ADMIN_EMAILS` — lista separada por comas para alias adicionales

En cada login, `reconcileUserRoleOnLogin` alinea `app_metadata.role` con esa lista. Script manual: `node scripts/set-user-role.mjs <email> super_admin`.

## Persistencia

- `super_admin` vive en `app_metadata.role` (no en constraint de `profiles.role`)
- `profiles.role` en DB: `owner` | `admin` | `worker` | `viewer` (mapeo en `profiles.js`)
- Un dueño guardado antes como `worker` se trata como `owner` si `app_metadata.role` es `owner` o `admin` y su `tenant_id` es su propio id (`isOwnerStoredAsWorker`)
- `tenant_db_id` en `app_metadata` + sesión `tenantDbId`

## Acceso de `worker`

- La API está cerrada para `worker` salvo la lista `WORKER_API_ALLOWLIST` en `src/lib/worker-api-access.js`. Una ruta nueva queda cerrada si usa `getAuthenticatedTenantContext`.
- Las respuestas del reloj solo llevan horas, nunca tarifas ni importes.
- El dueño o un admin crea el acceso o una contraseña nueva en `/payroll/employees`. Una contraseña nueva o marcar al empleado inactivo cierra sus sesiones.

## Rutas protegidas (middleware)

Sin `super_admin`:

- `/owner/*` → redirect `/dashboard`
- `/api/admin/*`, `/api/platform/*` → 403
