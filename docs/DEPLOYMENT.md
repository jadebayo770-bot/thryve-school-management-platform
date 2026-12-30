# THRYVE Production Deployment Guide

This guide describes a single-region production deployment on a Linux server or VM. Use one Node.js API process behind a TLS reverse proxy, a managed PostgreSQL database, private document storage and scheduled backups.

## 1. Prerequisites

- Ubuntu 24.04 LTS or similar server.
- Node.js 22.12 or newer and npm.
- PostgreSQL 15 or newer (managed service recommended). Require TLS in the connection string.
- Nginx or another HTTPS reverse proxy.
- A DNS name such as `schools.thryve.example` that points to the server.
- A process manager such as systemd. Containers work in the same way.

## 2. Build

```bash
git clone <your-repository> /opt/thryve
cd /opt/thryve
npm ci
npm run build
```

`npm run build` compiles the server and builds the client into `client/dist`. The API serves the built SPA on the same origin.

## 3. Database

Create a dedicated database and user. Example with managed PostgreSQL:

1. Create database `thryve` with TLS required.
2. Create an application user that owns the schema, or run migrations as an owner and connect the API as a restricted runtime user.
3. Copy `server/.env.example` to `server/.env` and set values. Production minimum:

```
NODE_ENV=production
PORT=4000
APP_ORIGIN=https://schools.thryve.example
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/thryve?sslmode=require
COOKIE_SECURE=true
SESSION_TTL_HOURS=8
BCRYPT_ROUNDS=12
UPLOAD_DIR=/var/lib/thryve/uploads
EXPOSE_DEV_RESET_TOKEN=false
ALLOW_PRODUCTION_SEED=no
```

4. Apply migrations:

```bash
cd /opt/thryve/server
npx prisma migrate deploy
```

5. Do **not** run the demo seed in production. Create the first platform admin with a one-off controlled script or an internal admin command, then change the password immediately.

6. Keep `EXPOSE_DEV_RESET_TOKEN=false`. The current build does not send email. Connect an email provider before you rely on self-service password reset in production.

## 4. Process management (systemd)

`/etc/systemd/system/thryve.service`:

```ini
[Unit]
Description=THRYVE School Management Platform API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=thryve
Group=thryve
WorkingDirectory=/opt/thryve/server
ExecStart=/usr/bin/node dist/server.js
Restart=always
RestartSec=5
EnvironmentFile=/opt/thryve/server/.env
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/thryve

[Install]
WantedBy=multi-user.target
```

Create the user and upload directory, then enable the service:

```bash
sudo useradd --system --home /opt/thryve --shell /usr/sbin/nologin thryve
sudo mkdir -p /var/lib/thryve/uploads
sudo chown -R thryve:thryve /opt/thryve /var/lib/thryve
sudo systemctl daemon-reload
sudo systemctl enable --now thryve
sudo systemctl status thryve
```

If the API must listen on a different interface, set `HOST=127.0.0.1` (default) and proxy to it from Nginx on the same host. Do not expose port 4000 directly to the internet.

## 5. HTTPS reverse proxy (Nginx)

```nginx
server {
    listen 80;
    server_name schools.thryve.example;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name schools.thryve.example;

    ssl_certificate     /etc/letsencrypt/live/schools.thryve.example/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/schools.thryve.example/privkey.pem;

    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

Set `APP_ORIGIN=https://schools.thryve.example`, `COOKIE_SECURE=true` and `NODE_ENV=production`. The API sets `trust proxy` in production so secure cookies and client addresses work behind the proxy. Use a real certificate (for example Let's Encrypt). Never serve school data over plain HTTP.

Health check endpoint for the load balancer: `GET /api/health` (returns 200 when the database is reachable, 503 when degraded).

## 6. Row-Level Security (optional defence in depth)

Migration `20261228133000_row_level_security` creates a non-login role `thryve_app` with RLS policies on tenant tables. By default the API connects as the schema owner (`postgres`), which bypasses RLS. Application queries still filter every tenant by `schoolId`.

To activate RLS:

1. Create a login role for the API, for example `thryve_runtime`, with a strong password, and grant it `thryve_app`.
2. Before each tenant operation, the connection must run `SET LOCAL app.current_school_id = '<schoolId>'`. Platform operations need `SET LOCAL app.rls_bypass = 'on'`.
3. Add this session setup to the database adapter in `server/src/db.ts`.
4. Run the API as the restricted role.

This step is not enabled in the current code. Test it in staging first because background processes and platform admin queries need the bypass flag. Backups, migrations and maintenance should use the owner role, not the runtime role.

## 7. Backups

Back up two things: PostgreSQL and uploaded documents.

### Database

Use the managed provider's automated daily backups and point-in-time recovery if available. In addition, take an encrypted logical backup daily:

```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p /var/backups/thryve
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file="/var/backups/thryve/db-$STAMP.dump"
gpg --batch --yes --encrypt --recipient ops@thryve.example "/var/backups/thryve/db-$STAMP.dump"
rm "/var/backups/thryve/db-$STAMP.dump"
find /var/backups/thryve -name 'db-*.dump.gpg' -mtime +30 -delete
```

Store copies off the server. Keep at least 30 daily backups and 12 monthly backups. Test a restore every month.

### Documents

Snapshot or replicate `/var/lib/thryve/uploads` daily to encrypted object storage with versioning. Keep access private. Files are grouped by school ID.

### Restore test

```bash
createdb thryve_restore
pg_restore --no-owner --no-acl --dbname=thryve_restore db-YYYYMMDDTHHMMSSZ.dump
# validate counts with the app team, then point a staging API at thryve_restore
```

Restore uploads to a staging directory and check that a parent, a teacher and an admin can read a sample document and a report card. Record the restore time and the person who checked it.

### What is not in a database backup

- Uploaded files in `UPLOAD_DIR`.
- `.env` and secrets. Store these in a secret manager, not in the database backup.

## 8. Upgrades

```bash
cd /opt/thryve
sudo -u thryve git pull --ff-only
sudo -u thryve npm ci
sudo -u thryve npm run build
sudo -u thryve bash -c 'cd server && npx prisma migrate deploy'
sudo systemctl restart thryve
curl -fsS https://schools.thryve.example/api/health
```

Run migrations after a backup, not before. Review migration SQL for locking operations on large tables. Keep the previous release available for rollback; roll back code only if the schema remains compatible.

## 9. Monitoring and operations

- Monitor `GET /api/health` from outside the host.
- Alert on 5xx responses, database connection errors, disk usage on `UPLOAD_DIR` and backup failures.
- Ship application logs to a central log store. Logs are JSON lines and do not contain passwords or session tokens.
- Review platform audit logs for support access use. Support grants are time-limited and can be revoked by school admins.
- Rotate the database password and any email or payment provider keys on a schedule.

## 10. Go-live checklist

- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true`, `EXPOSE_DEV_RESET_TOKEN=false`.
- [ ] Strong `DATABASE_URL` with TLS; database not publicly reachable except from the API.
- [ ] Demo seed not run; demo accounts absent.
- [ ] First platform admin created with a strong unique password.
- [ ] HTTPS certificate valid; HTTP redirects to HTTPS.
- [ ] `APP_ORIGIN` exactly matches the public URL.
- [ ] `npm test` passes against the test database and `npm run build` passes.
- [ ] Database backup schedule, off-site copies and one tested restore.
- [ ] Upload volume backup schedule and restore test.
- [ ] Email provider connected for password reset before advertising self-service reset.
- [ ] Incident contact and support process agreed with Thryve Digital Agency.
