# Maretinda on DigitalOcean + Cloudflare

Production moves off GCP to a single droplet. Target cost: **~$24/month** plus pennies.

| Piece | Runs on | Domain |
|---|---|---|
| Medusa backend (API + background jobs) | Droplet, Docker | api.maretinda.com |
| Storefront (Next.js) | Droplet, Docker | maretinda.com |
| Postgres 17 + pgvector, Redis | Droplet, Docker | — (not exposed) |
| Admin panel, seller panel | Cloudflare Pages | admin.maretinda.com, seller.maretinda.com |
| Marketing website (static export) | Cloudflare Pages | about.maretinda.com |
| Uploaded images, videos, seller documents | Cloudflare R2 bucket `maretinda-media` | media.maretinda.com |
| Nightly DB backups | Cloudflare R2 bucket `maretinda-backups` | — |

Cloudflare sits in front of everything (DNS, CDN, HTTPS, firewall).

GCP is gone (billing removed Oct 2026). Production was restored from the
2026-10-23 backup in `~/Backups/maretinda-2026-10-23/maretinda-prod/`, with
image links rewritten from `storage.googleapis.com/maretinda-prod-uploads/` to
`media.maretinda.com/`. The backend picks R2 whenever `S3_ENDPOINT` and
`S3_BUCKET` are set (`backend/src/utils/r2-storage.ts`, `medusa-config.ts`).

Files here:

- `docker-compose.yml`, `Caddyfile` — what runs on the server (`/opt/maretinda`)
- `scripts/bootstrap-server.sh` — one-time droplet setup
- `scripts/restore-db.sh` — loads a Cloud SQL export or a nightly backup
- `scripts/upload-media.sh` — one-time copy of the old uploads into R2
- `scripts/release.sh` — switches backend/store to a new image, with migration and auto-rollback
- `scripts/backup-db.sh` — nightly `pg_dump` → R2
- `../.github/workflows/deploy-do.yml` — CI

---

## 1. Accounts (one time)

**Cloudflare** (free plan)
1. Add the site `maretinda.com` and switch the domain's nameservers at the registrar to the two Cloudflare gives you.
2. SSL/TLS → Overview → mode **Full (strict)**.
3. SSL/TLS → Origin Server → **Create certificate** for `maretinda.com, *.maretinda.com`, 15 years. Save the two blocks as `origin.pem` and `origin.key`.
4. R2 → enable it, create buckets **`maretinda-backups`** and **`maretinda-media`** (location hint: Asia-Pacific). On `maretinda-media` → Settings → **Custom Domains** → connect `media.maretinda.com` (this makes the media public; backups stay private). Then *Manage R2 API tokens* → **Object Read & Write**, scoped to those two buckets. Note the Access Key ID, Secret, and Account ID.
5. Workers & Pages → create three **Pages** projects by *Direct Upload*: `maretinda-admin`, `maretinda-seller` and `maretinda-website`, production branch `main`. In each, Custom domains → add `admin.maretinda.com` / `seller.maretinda.com` / `about.maretinda.com`. (CI also creates a missing project on its first deploy, but the custom domain is always a dashboard step.)
6. My Profile → API Tokens → create a token with **Account › Cloudflare Pages › Edit** (for CI).

**DigitalOcean**
1. Create a Droplet: Ubuntu 24.04, region **Singapore (SGP1)**, Basic → Regular → **2 vCPU / 4 GB ($24/mo)**, SSH key authentication. Leave the Backups add-on off (R2 covers the database; the server is rebuilt from this folder). Turn on the free Monitoring agent.
2. Networking → Firewalls → create one for the droplet: inbound **22** from your IP, **80 and 443 from Cloudflare's IP ranges only** (https://www.cloudflare.com/ips/). This stops anyone bypassing Cloudflare.
3. Billing → **Billing alerts** → alert at $35.

## 2. Set up the server

```bash
# from the repo root on your laptop
IP=<droplet-ip>
scp deploy/scripts/bootstrap-server.sh root@$IP:
ssh root@$IP bash bootstrap-server.sh

```

`backend.env` was assembled from the old Cloud Run config plus local `backend/.env`
(Secret Manager was unreachable without billing); JWT/COOKIE secrets were generated
on the server. GiyaPay credentials live in the database (`giyapay_config`).

```bash
rsync -r --exclude gcp-export --exclude README.md deploy/ deploy@$IP:/opt/maretinda/
scp origin.pem origin.key deploy@$IP:/opt/maretinda/certs/

ssh deploy@$IP
cd /opt/maretinda
chmod 600 .env backend.env store.env certs/*
nano .env          # R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
nano backend.env   # S3_ENDPOINT, S3_BUCKET, S3_REGION=auto, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FILE_URL
scripts/upload-media.sh restore/uploads
scripts/restore-db.sh restore/medusa-r2.sql.gz
```

The restore prints any SQL errors. Errors mentioning `cloudsql*` roles or "already exists" are expected; anything about a missing table is not.

**DNS** (Cloudflare → DNS, all *Proxied* / orange cloud):

| Type | Name | Content |
|---|---|---|
| A | `@` | droplet IP |
| A | `api` | droplet IP |
| CNAME | `www` | `maretinda.com` |

(`admin`, `seller` and `about` records are created by Pages in step 1.5.)

## 3. CI

Make a key pair just for CI and allow it on the server:

```bash
ssh-keygen -t ed25519 -f ci_deploy -N "" -C github-actions
ssh deploy@$IP 'cat >> ~/.ssh/authorized_keys' < ci_deploy.pub
```

GitHub → repo → Settings → Secrets and variables → Actions → **Secrets**:

| Secret | Value |
|---|---|
| `DO_HOST` | droplet IP |
| `DO_SSH_KEY` | contents of `ci_deploy` (private key) |
| `DO_SSH_KNOWN_HOSTS` | output of `ssh-keyscan $IP` |
| `CLOUDFLARE_API_TOKEN` | Pages token from step 1.6 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |

Then delete the local `ci_deploy` files. The workflow file must be on the `production` branch before it can be run against it:

```bash
gh workflow run deploy-do.yml --ref production -f services=all
gh run watch
```

The first backend build takes ~15 min; later ones reuse the build cache.

## 4. Check before cutover

- [ ] `curl https://api.maretinda.com/health` → `OK`
- [ ] maretinda.com loads products; search (Algolia) works
- [ ] Log in to admin.maretinda.com and seller.maretinda.com
- [ ] Upload a product image in the seller panel (proves the GCS key)
- [ ] Customer sign-up, Google login, COD test order, order emails
- [ ] GiyaPay sandbox payment (callback reaches `api.maretinda.com`)
- [ ] `ssh deploy@$IP /opt/maretinda/scripts/backup-db.sh` → a file appears in R2 under `postgres/`

Outside this repo, check:
- **Google Sign-in**: the OAuth client lives in the billing-less `maretinda-prod` project and its callback (`https://maretinda.com/api/auth/google/callback`) is unchanged. If sign-in fails, create a new OAuth client in any Google Cloud project (no billing needed) and update `GOOGLE_CLIENT_*` in `backend.env`.
- **GiyaPay** merchant settings, if callback/notify URLs are registered on their side.

## 5. Go live

```bash
gh variable set DO_DEPLOY_ENABLED --body true          # pushes to production now deploy here
gh workflow disable prod-deploy.yml                     # the GCP pipeline can no longer succeed
rm -rf deploy/gcp-export
```

---

## Day to day

| Task | Command (on the server, in `/opt/maretinda`) |
|---|---|
| Logs | `docker compose logs -f --tail 200 backend` |
| Status / memory | `docker compose ps` · `docker stats --no-stream` |
| Roll back | `docker images maretinda/backend` → `scripts/release.sh backend <older-sha>` |
| Restore a backup | download from R2 → `scripts/restore-db.sh <file>.dump` |
| Backup log | `tail /var/backups/maretinda/backup.log` |

### Admin two-step sign-in and roles

Every admin signs in with a password and a code from an authenticator app; the
first sign-in sets it up and shows ten recovery codes. Roles (Owner, Manager,
Finance, Support, Viewer) are changed by an Owner on the admin's page under
Settings → Users. All admins at release became Owners.

- **An admin lost their phone:** they use a recovery code, or an Owner opens
  their page under Settings → Users → Access → Reset; they set it up again at
  their next sign-in.
- **Locked out entirely** (the only Owner lost their phone and recovery codes):
  on the server, clear that admin's two-step sign-in, and they set it up again:
  ```bash
  cd /opt/maretinda
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM admin_mfa WHERE user_id = (SELECT id FROM \"user\" WHERE lower(email) = lower('"'"'owner@example.com'"'"'));"'
  ```
  (replace the email). To make someone an Owner from the server:
  `... -c "INSERT INTO admin_role (email, role) VALUES ('owner@example.com', 'owner') ON CONFLICT (email) DO UPDATE SET role = 'owner';"`
- The secrets are encrypted with `MFA_ENCRYPTION_KEY`, or `COOKIE_SECRET` when
  that isn't set. Changing it makes every admin set up two-step sign-in again.
- `ADMIN_MFA_REQUIRED=false` in `backend.env` stops requiring it (admins who
  turned it on still use it). Leave it required in production.

### Invoices (BIR e-invoicing)

Documents follow the e-invoice template of 24 November 2026 (RMC 98-2026). No
e-invoice may be issued before BIR grants the Permit to Issue (PTI), so until
then the platform's documents are **billing statements** (MRT-BS-…) and
sellers' are **order summaries** (OS-…), and each says it is not an invoice.

- **When the PTI arrives:** add `INVOICE_PTI_NUMBER=` (the number on the
  permit) to `backend.env` and recreate the backend. From then on plan
  payments, monthly payout fees and credit notes are invoices in a fresh
  series, MRT-2026-0000001. Don't set it earlier: the series can't be undone.
- **Sellers' sales invoices** stay order summaries until the RDO confirms
  Maretinda may issue them on sellers' behalf; then also set
  `SELLER_INVOICING_ENABLED=true`.
- Issuer details default to BIMS's COR (BIMS TECHNOLOGIES INC., TIN
  767-899-470-00000, VAT-registered, the Cebu IT Park address). Override with
  `INVOICE_ISSUER_NAME`, `INVOICE_ISSUER_ADDRESS`, `INVOICE_ISSUER_TIN`,
  `INVOICE_ISSUER_VAT_REGISTERED`, `INVOICE_ISSUER_PHONE`.
  `INVOICE_WITHHOLDING_NOTE` adds the optional EWT line.
- An issued document can't be edited or deleted (a database trigger refuses).
  To reduce one: admin → Invoices → Credit. Admin → Invoices → Data downloads
  a document's structured data for the BIR.
- Monthly on the 1st, each shop gets a document for the fees its payouts
  deducted the month before.

### Returns, refunds and cancellations

Follows the proposed Return, Refund and Cancellation Policy (storefront
`/returns-policy`). Admin → **Returns & Refunds** has four tabs.

- **Returns.** Buyers ask within 7 days of delivery, with photos (and an
  unboxing video for damaged, defective or incomplete items) and a GCash, Maya
  or bank account for the refund. The shop answers in 48 hours or it is
  approved automatically. If the shop disputes, the buyer can escalate; those
  come first in the list and must be decided within 7 days. The decision sets
  whose fault it was, which decides who pays return postage and the fee.
- **Refunds to send.** Every refund is sent by hand: online payments within
  7–14 business days, cash on delivery within 3–5. Send it to the account
  shown, then **Mark as sent** with the reference, exact amount, date and the
  receipt. The buyer is emailed and sees it on the order.
- **Cancellations.** Buyers can ask to cancel a paid-online order before it
  ships. Approving cancels the order and queues the refund (less the
  processing fee).
- **Failed delivery:** on the order page, **Record failed delivery** with the
  courier's return fee. A prepaid order is refunded less shipping, that fee and
  the processing fee. After `COD_RTS_LIMIT` (default 2) failed COD orders, that
  buyer can't choose cash on delivery.
- **What shops owe.** A refund charged to a shop (its fault after it was
  paid, or return postage and fees it must cover) comes off its next payouts
  and COD remittances; anything left after 14 days comes from its security
  deposit. Finance records deposits and waives charges on the seller's admin
  page. `SELLER_SECURITY_DEPOSIT_MIN` (default 0 = no deposit required).
- `PAYMENT_PROCESSING_RATE` (default `0.025`) is the fee kept on refunds a
  buyer causes. Change it when the GiyaPay rates are confirmed.
- Evidence and receipts are private: only the buyer, that shop and support or
  finance admins can open them. They are stored in the database for now.

### Email confirmation and seller alerts

New buyers get a "confirm your email" link at sign-up and can't pay or place an
order until they open it; seller applicants get one with their application and
can't be approved until it's confirmed. Accounts and applications from before
2026-11-19, and Google sign-ups, count as confirmed. It depends on email
working (Resend), so check that first.

- **"The link never arrived":** the buyer can send a new one from checkout or My
  Account. Support can confirm it on the customer's admin page (Email
  confirmation → Mark as confirmed); for an applicant, in the application review
  (Email confirmed → Mark as confirmed). Do it only when they've shown they own
  the address, e.g. by writing from it.
- `EMAIL_VERIFICATION_REQUIRED=false` in `backend.env` switches it off
  everywhere. It is on whenever `NODE_ENV=production`.
- Sellers are emailed when a buyer reviews their shop or a product. Shops on
  Growth or Premium are also emailed when an item's stock drops to
  `LOW_STOCK_THRESHOLD` (default 5) and again when it runs out (the plan's
  "smart inventory and alerts"); Starter shops see the same status on their
  Inventory page.
- The mobile app's sign-up shows the Turnstile check from the storefront's
  `/api/mobile-captcha` page, switched on by the same `TURNSTILE_SITE_KEY`. Build
  the app with `EXPO_PUBLIC_STOREFRONT_URL` pointing at the storefront for that
  environment (default `https://maretinda.com`).

**Known limits**
- A backend release restarts Medusa: ~30–60 s of API errors. Deploy at quiet hours.
- Cloudflare's free plan caps request bodies at **100 MB**: larger reel videos can't be uploaded.
- Everything in `maretinda-media` is public by URL — including seller application documents (permits, BIR certificates), exactly as on GCS before. Moving those to a private bucket with signed URLs is a worthwhile follow-up.
- One server: if it is down, the site is down. That is the trade for the price at this stage.

### Alerts: site down, backup missed

Both are free and live outside our servers, so they still alert when a server is gone.

- **Uptime** ([UptimeRobot](https://uptimerobot.com), free plan, 5-minute checks,
  email alerts). Monitors: `https://api.maretinda.com/health` (keyword `OK`),
  `https://maretinda.com/ph`, `https://seller.maretinda.com`,
  `https://admin.maretinda.com`, and `https://test-api.maretinda.com/health`
  (test, so you also hear if Oracle stops the test server).
- **Backup heartbeat** ([Healthchecks.io](https://healthchecks.io), free
  Hobbyist plan). One check, period **1 day**, grace **2 hours**. Put its ping
  URL in the droplet's `/opt/maretinda/.env` as
  `BACKUP_PING_URL=https://hc-ping.com/<uuid>`. `backup-db.sh` pings it after
  each good backup and pings `<url>/fail` as soon as a step fails; a night with
  no ping at all also alerts. Test it once with
  `ssh deploy@<droplet> /opt/maretinda/scripts/backup-db.sh`.

## Test server (Oracle Cloud)

Oracle Cloud Always Free, Ampere A1 (Arm), 4 OCPU / 24 GB, Singapore, instance
`maretinda-test`. It runs the backend (test-api.maretinda.com) and the
storefront (teststore.maretinda.com) from the same Compose file as production.
The admin and seller panels are the Cloudflare Pages projects
`maretinda-admin-test` and `maretinda-seller-test` (testadmin., testseller.).
Pushes to `main` deploy all of it (`.github/workflows/deploy-test.yml`); images
are built on the server because it is Arm.

Its data is a copy of production with every customer and seller email, phone,
address and bank detail replaced (`scripts/scrub-test-data.sql`). It shares
production's media bucket: never use the upload-delete routes there.

**Oracle may stop it.** Oracle reclaims Always Free instances that look idle
for 7 days (CPU, network and, on A1, memory all under 20%; see
[Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm)).
The test-api uptime monitor tells you when that happens.

1. **Stopped:** Oracle console → Compute → Instances → `maretinda-test` →
   **Start**. The disk is kept, so everything comes back as it was. Check
   `curl https://test-api.maretinda.com/health`.
2. **Gone** (instance deleted), rebuild it, about an hour:
   1. Create an instance in the Singapore home region: shape
      `VM.Standard.A1.Flex` with 4 OCPU / 24 GB, image Ubuntu 24.04, your SSH
      key, in VCN `maretinda-vcn` / `public-subnet` with a public IP. The
      subnet's security list must allow 22, 80 and 443 in. If the VCN is gone
      too, build it by hand (the instance wizard's quick VCN can't give a public
      IP): VCN, internet gateway, route `0.0.0.0/0` → gateway, public subnet
      `10.0.0.0/24`, those three ingress rules.
   2. `scp deploy/scripts/bootstrap-server.sh ubuntu@<ip>:` then
      `ssh ubuntu@<ip> sudo MARETINDA_ENV=test bash bootstrap-server.sh`
      (opens Oracle's iptables, makes the `deploy` user, no backup cron).
   3. Add the CI key to `/home/deploy/.ssh/authorized_keys` (the public half of
      the `DO_SSH_KEY` secret, comment `github-actions@maretinda`).
   4. Secrets: on your laptop, with a copy of production's backend.env,
      `python3 deploy/scripts/make-test-env.py prod-backend.env out/` and copy
      `out/backend.env` and `out/store.env` to `/opt/maretinda/`. Create
      `/opt/maretinda/.env`:
      ```
      API_DOMAIN=test-api.maretinda.com
      STORE_DOMAIN=teststore.maretinda.com
      POSTGRES_USER=medusa_app
      POSTGRES_PASSWORD=<new random>
      POSTGRES_DB=medusa
      ```
      Copy `certs/origin.pem` and `certs/origin.key` from the droplet (the same
      Cloudflare origin certificate covers `*.maretinda.com`). `chmod 600` all of them.
   5. Cloudflare DNS: point the `test-api` and `teststore` A records (proxied)
      at the new IP.
   6. GitHub → Settings → Secrets → Actions: set `TEST_HOST` to the new IP and
      `TEST_SSH_KNOWN_HOSTS` to the output of `ssh-keyscan <ip>`.
   7. Data: copy last night's backup from the droplet
      (`/var/backups/maretinda/medusa-*.dump`) to the test server, then
      `ssh deploy@<ip> 'cd /opt/maretinda && scripts/refresh-test-data.sh ~/<file>.dump'`.
      It refuses to run unless `.env` names a test-* API domain, then restores,
      scrubs, migrates and starts the backend. Delete the dump
      afterwards: it is unscrubbed.
   8. Actions → **Deploy to test** → Run workflow → `all`.

Keep copies of the test `.env`, `backend.env` and `store.env` in the team's
password manager; they exist only on the server.

## Scaling

| Stage | When | Change |
|---|---|---|
| 1 | Memory/CPU above ~70% for days | Droplet → Resize → **CPU and RAM only** (keeps the option to shrink back), 8 GB / $48. Then in `.env`: `MEDUSA_WORKER_MODE=server` and `COMPOSE_PROFILES=split`, and `docker compose up -d`. |
| 2 | Real revenue / data you can't lose | DigitalOcean Managed Postgres (point-in-time restore); point `DATABASE_URL` at it and drop the `postgres` service. |
| 3 | Sustained heavy traffic | Several app droplets behind a load balancer + managed Postgres/Redis, or back to GCP with startup credits. The app already supports it. |
