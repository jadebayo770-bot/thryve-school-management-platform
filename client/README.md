# THRYVE School Management Platform - React Frontend

This is the complete React frontend for the THRYVE School Management Platform.
It is a standalone project. It talks to the THRYVE backend through the REST API under `/api`.
The backend source code is not part of this project.

## Tech stack

| Area | Package | Version |
| --- | --- | --- |
| UI library | react, react-dom | ^19.2.0 |
| Router | react-router-dom | ^7.9.4 |
| Charts | recharts | ^3.2.1 |
| Icons | lucide-react | ^0.548.0 |
| Font | @fontsource-variable/manrope | ^5.2.8 |
| Build tool | vite | ^7.1.9 |
| React plugin | @vitejs/plugin-react | ^5.0.4 |
| Language | typescript | ^5.9.3 |

All styles are in `src/styles.css`. The Manrope font is bundled from the npm package, so the app does not load external fonts or scripts at run time.

## Requirements

- Node.js 20 or newer (Node.js 22 is recommended)
- npm 10 or newer
- A running THRYVE backend API (for real data and sign-in)

## Project structure

```
client/
  public/
    favicon.svg
  src/
    api.ts                   API client, session and CSRF handling, formatters
    auth.tsx                 Auth context: login, logout, session refresh
    main.tsx                 App entry: router, toast provider, auth provider
    App.tsx                  All routes and role guards
    styles.css               Full design system and page styles
    vite-env.d.ts            Vite type reference
    components/
      Layout.tsx             App shell: sidebar, topbar, support-session banner
      ui.tsx                 Shared UI: cards, buttons, modal, table, toasts, etc.
    pages/
      AuthPages.tsx          Sign in, forgot password, reset password
      AccountPages.tsx       Account profile and notifications
      PlatformPages.tsx      Platform overview, schools, support, audit, settings
      AdminDashboard.tsx     School admin dashboard
      StudentsPage.tsx       Students list, CSV import, student profile
      PeoplePages.tsx        Teachers and parents management
      AcademicsPages.tsx     Classes, subjects, sessions, terms, attendance, timetable
      ResultsPage.tsx        Results entry, approval, publishing, report cards
      FinancePage.tsx        Fees, payments, receipts, CSV import
      EngagementPages.tsx    Announcements, documents, school settings
      PortalPages.tsx        Teacher overview, parent portal, student portal
  .env.example               Environment variables template
  .gitignore
  index.html
  package.json
  tsconfig.json
  vite.config.ts
  README.md
```

## Install dependencies

```bash
cd client
npm install
```

## Environment variables

Copy the template and edit it:

```bash
cp .env.example .env
```

| Variable | Used by | Purpose | Default |
| --- | --- | --- | --- |
| `VITE_API_URL` | Browser build | Base URL of the backend API. Leave empty to use `/api` on the same origin. If the value does not end with `/api`, the suffix is added. | empty (uses `/api`) |
| `VITE_DEV_PROXY_TARGET` | Dev and preview server only | Backend target for the `/api` proxy. Not included in the production build. | `http://127.0.0.1:4000` |

Examples for `VITE_API_URL`:

```dotenv
# Backend serves this frontend on the same origin (default, recommended)
VITE_API_URL=

# Separate backend on the same site (subdomain)
VITE_API_URL=https://api.school.example.com

# Full API base URL
VITE_API_URL=https://api.school.example.com/api
```

Vite reads `.env` at build time. Restart `npm run dev` or run `npm run build` again after you change it.

## Run locally

Start the backend first. Then run:

```bash
npm run dev
```

Open `http://127.0.0.1:5173`.

With `VITE_API_URL` empty, the Vite dev server sends `/api` requests to `VITE_DEV_PROXY_TARGET` (default `http://127.0.0.1:4000`). This keeps the session cookie on the same origin, so sign-in works without extra backend setup.

## Production build

```bash
npm run build
```

This runs `tsc --noEmit` and then `vite build`. The static files are written to `dist/`.

To test the build locally:

```bash
npm run preview
```

Open `http://127.0.0.1:4173`. With `VITE_API_URL` empty, the preview server proxies `/api` to `VITE_DEV_PROXY_TARGET`.

Other scripts:

- `npm run typecheck` - type check only.

## Connect to the backend

### Option A: Same origin (recommended)

Serve `dist/` from the same origin as the backend API. The existing backend does this: it serves the built frontend from `client/dist` and answers the API under `/api`. Leave `VITE_API_URL` empty. Cookies are first-party and sign-in works with no CORS setup.

For a separate web server (Nginx, IIS, a static host), add a rewrite so every route returns `index.html`. The app uses client-side routing.

Nginx example:

```nginx
server {
  listen 443 ssl;
  server_name school.example.com;
  root /var/www/thryve/dist;

  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  location / {
    try_files $uri /index.html;
  }
}
```

### Option B: Separate backend origin

1. Build the frontend with `VITE_API_URL` set to the backend URL.
2. On the backend, set `APP_ORIGIN` to the exact frontend origin, for example `https://school.example.com`. The backend allows only origins in this list.
3. Use HTTPS on both sides. In production the backend sets `Secure` cookies.
4. Put the frontend and the API on the same site, for example `school.example.com` and `api.school.example.com`. The backend session cookie uses `SameSite=Lax`. Browsers send it on same-site requests only.

## Authentication and API behaviour

- All requests call the API under the configured base URL with `credentials: 'include'`.
- The backend sets an httpOnly session cookie (`thryve_session`) and a readable CSRF cookie (`thryve_csrf`).
- The API client reads `thryve_csrf` and sends it as the `X-CSRF-Token` header on requests.
- Platform admins on a support session send `X-Support-Access-Id` from `sessionStorage`.
- The school is always resolved by the backend from the session. The frontend never sends a school ID to select a tenant.
- Errors are shown as toast messages with the backend message.

## Routes

| Path | Access | Screens |
| --- | --- | --- |
| `/login`, `/forgot-password`, `/reset-password` | Public | Sign in, password reset |
| `/platform`, `/platform/schools`, `/platform/support`, `/platform/audit`, `/platform/settings` | Platform admin | Platform super admin |
| `/admin`, `/admin/students`, `/admin/teachers`, `/admin/parents`, `/admin/classes`, `/admin/attendance`, `/admin/results`, `/admin/timetable`, `/admin/finance`, `/admin/announcements`, `/admin/documents`, `/admin/settings` | School admin | School administration |
| `/teacher`, `/teacher/students`, `/teacher/attendance`, `/teacher/results`, `/teacher/timetable`, `/teacher/announcements` | Teacher | Teacher workspace |
| `/parent`, `/parent/results`, `/parent/attendance`, `/parent/fees`, `/parent/announcements` | Parent | Parent portal |
| `/student`, `/student/results`, `/student/timetable`, `/student/attendance`, `/student/announcements` | Student | Student portal |
| `/account`, `/notifications` | Signed-in school users | Account and notifications |

Unknown paths and the root path redirect to the home page of the signed-in role, or to `/login`.

## Deploy checklist

1. Set `VITE_API_URL` if the backend is on another origin, or leave it empty for same origin.
2. Run `npm run build`.
3. Upload the contents of `dist/` (not the folder itself) to your web server or static host.
4. Add the single-page-app rewrite: unknown paths return `index.html`.
5. Set `APP_ORIGIN` on the backend when the frontend origin differs from the backend origin.
6. Use HTTPS. Do not serve the app and API over plain HTTP in production.

## Notes

- Online card payment is not part of the frontend. The backend reports that no gateway is configured. Payments are recorded by school staff.
- Uploaded files, PDF report cards, and receipts are downloaded from the API with the session cookie. No file URLs are public.
- The frontend has no hardcoded server address. The dev proxy target is a local development default and is not part of the production bundle.
