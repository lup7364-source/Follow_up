# Daily Follow Up

## 1. Supabase (base de datos)
1. En https://supabase.com crea una cuenta y un proyecto nuevo.
2. **SQL Editor** → pega el contenido de `supabase.sql` → **Run**.
3. **Authentication → Users → Add user → Create new user**: tu correo y una contraseña larga, con "Auto Confirm User" activado.
4. En la configuración de Authentication, **desactiva "Allow new users to sign up"** (así nadie más se puede registrar).
5. En **Project Settings → API** (o "API Keys") copia la *Project URL* y la clave *anon / publishable*.
   Nunca uses la clave `service_role` / `secret`.

## 2. GitHub Pages (la página)
1. En GitHub crea un repositorio nuevo, por ejemplo `daily-follow-up` (público si tu plan es gratis).
2. **Add file → Upload files**: sube todos los archivos de esta carpeta. **No subas tu Excel.**
3. Abre `config.js` en GitHub, pulsa el lápiz, pega la URL y la clave entre las comillas y guarda (Commit).
4. **Settings → Pages → Source: Deploy from a branch → Branch: main / (root) → Save.**
5. En un par de minutos tendrás tu dirección: `https://TU-USUARIO.github.io/daily-follow-up/`

## 3. Primer uso
1. Abre la dirección y entra con tu correo y contraseña.
2. Pestaña **Datos** → año 2026 → elige tu Excel original. Se importa una sola vez.
3. En el móvil: menú del navegador → **Añadir a pantalla de inicio**.

## Volver a Google Sheets
Pestaña **Datos** → elige el año → **Descargar .xlsx** → súbelo a Google Drive y ábrelo con Hojas de cálculo.
El archivo está pensado para Google Sheets: en Excel, las horas despierto no se calculan bien.

## Buenas prácticas
- Descarga una copia cada mes como respaldo.
- En el plan gratis, Supabase pausa proyectos con poca actividad durante 7 días; se reactivan desde su panel.
