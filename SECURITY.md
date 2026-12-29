# Security — The Healthy Hub Cafe app

How the app is protected, what to set in Vercel, and what to do when something goes wrong.
To report a problem: see `/.well-known/security.txt` on the live site.

## What protects what

| Layer | In this app |
|---|---|
| HTTPS / HSTS | Vercel serves HTTPS only (TLS 1.2+, 1.3 on). `Strict-Transport-Security: max-age=31536000; includeSubDomains` on every page. |
| Edge | Vercel DDoS mitigation (always on) and Vercel Firewall. Scanner paths (`.env`, `.git`, `.php`, `wp-*`, `package.json` …) answer 404. |
| Rate limits | Per IP (IPv6 grouped by /64) in every API function, plus login lockouts: 5 wrong PINs or owner tries lock for 15 min. Add the Vercel Firewall rate-limit rule below as the edge layer. |
| Bot check | Cloudflare Turnstile on ordering and online payment, checked on the server (success, hostname, action). A visitor who passes gets the normal limits; one who doesn't is still served (so no real customer is lost) but limited to 3 orders per 10 minutes and marked unverified. On when `TURNSTILE_SECRET` is set. |
| Owner login | Password (`OWNER_PASSWORD`) **and** a 6-digit authenticator-app code (TOTP). 6 single-use recovery codes. Codes can't be reused. |
| Sessions | Random 256-bit token in a `__Host-` cookie (HttpOnly, Secure, SameSite=Strict, Path=/). Only its SHA-256 hash is stored, with an expiry (owner 7 days, member 30 days). Log out ends it on the server. |
| Member PINs | scrypt (N=32768) with a random salt per member and a secret pepper (HMAC key from the server). PIN reset or removal logs the member out everywhere. |
| Ownership | The member is always taken from the session, never from an ID in the request. |
| Payments | Razorpay signature checked in constant time; payment status, order and amount confirmed with Razorpay's API; one payment can't pay twice; every price (custom plates too) is worked out on the server from the menu. |
| Transactions | Every write is a compare-and-swap on the data file (ETag), so all steps succeed or none, and limits can't be beaten by sending requests at the same time. |
| Input | Every request is checked for type, length and format (zod). JSON only, 16 KB max. |
| XSS | Every value is escaped before it reaches the page; Content-Security-Policy allows only the site's own scripts (no inline scripts), fonts are self-hosted. Spreadsheet formulas from data are neutralised in the Excel/CSV feed. |
| CSRF | Every changing request must come from the app's own Origin and be JSON. |
| Headers | CSP, HSTS, X-Frame-Options DENY + frame-ancestors 'none', nosniff, Referrer-Policy, Permissions-Policy, COOP, CORP on the API. |
| Secrets | Only in Vercel environment variables, never in the code or Git. |
| Backups | Every night (Vercel Cron, 02:00 IST) to `backups/YYYY-MM-DD.json`, kept 35 days. The owner can also download a full backup from the dashboard (Excel & backups tab) — keep one off-site copy a month. |
| Data | Only name, phone, plan and meal history are stored. "Remove member & erase their data" deletes a member on request. Logs are JSON without names or phone numbers (IPs are hashed). |
| Tests | `npm test` (29 security and rule tests), `npm run test:browser` (CSP, attack text in every field, framing, logins) — both run on every push in GitHub Actions, with `npm audit`. Dependabot opens monthly update PRs. |
| Monitoring | Sentry uptime check on `/api/member?a=health` every 5 minutes; server errors go to the Sentry project `healthy-hub-cafe` (no personal data). After each production deploy, GitHub checks health and rolls back if `VERCEL_TOKEN` is set. |

## Environment variables (Vercel → Settings → Environment Variables)

| Name | Needed | What |
|---|---|---|
| `OWNER_PASSWORD` | yes | Owner password, 12+ characters. |
| `SESSION_SECRET` | strongly recommended | 64 random characters. Signs tickets and peppers PINs. Changing it logs everyone out and resets all member PINs. |
| `BLOB_READ_WRITE_TOKEN` | yes (set by Vercel Blob) | Data storage. |
| `CRON_SECRET` | recommended | Any long random text. Vercel sends it to the nightly backup. |
| `TURNSTILE_SECRET` | recommended | Cloudflare → Turnstile → widget "Healthy Hub Cafe app" → Secret key. The public site key is already in the code. |
| `SENTRY_DSN` | optional | Only to send errors to a different Sentry project. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | for online payment | Razorpay live keys. |
| `OWNER_MFA_RESET` | only in an emergency | See below. |

## Vercel Firewall (dashboard → project → Firewall)
1. **Bot Protection**: on. **Attack Challenge Mode**: turn on only during an attack.
2. **Custom rule → Rate limit**: path starts with `/api/`, 100 requests per 60 s per IP → deny (429).
3. **Custom rule → Deny**: method is not GET, HEAD, POST, OPTIONS.

## When something goes wrong
- **Owner lost the phone with the authenticator**: log in with a recovery code. No codes left: in Vercel set `OWNER_MFA_RESET` to today's date (e.g. `2027-01-05`), redeploy, log in and scan the new QR code, then delete the variable.
- **Owner password leaked**: change `OWNER_PASSWORD` in Vercel, redeploy, then Dashboard → Excel & backups → **Log out on every device**.
- **Excel link shared by mistake**: Dashboard → Excel & backups → **New Excel link**, then reconnect Excel.
- **Restore a backup**: download the backup file (dashboard, or Vercel → Storage → backups/), then on a computer with the project: `BLOB_READ_WRITE_TOKEN=… node scripts/restore.js healthy-hub-backup-2027-01-05.json`. The restore test runs in `npm test`.
- **Bad release**: Vercel → Deployments → previous deployment → **Instant Rollback**.

## Fake or test orders
In the owner dashboard, Orders tab: **Cancel** crosses an order out. It stays in the list and the Excel sheet
(marked CANCELLED) but is left out of every total. **Restore** undoes it. An order already paid online can't be
cancelled here: refund it in Razorpay first.

## Nightly backup
Only Vercel's scheduler can start it (or a request carrying `CRON_SECRET`, if that is set). Anyone else gets 401.

## Payments (no gateway)
Customers pay by UPI: buttons open Google Pay, PhonePe, Paytm, WhatsApp Pay or any UPI app with the cafe's UPI ID,
or they scan the QR. The order then goes to the kitchen and on WhatsApp; staff check the money in Paytm before
cooking ("Money received" in the dashboard). Razorpay is switched off: its endpoints are not deployed, its sites are
not allowed by the CSP, and it only turns on if PAYMENT_GATEWAY=razorpay is set as well as the keys.

## Live Excel link
- Owner dashboard → Excel & backups → **Excel link safety**: switch the live link off, hide phone numbers in it
  (98xxxxx210; the owner's own download still has full numbers), and see when and from where it was last used.
- A warning shows if the link was opened in a web browser or from more than 3 places in a week. Then press
  **New Excel link** (old link stops at once) and reconnect Excel.
- Responses are never cached or indexed.

## Owner password and lockout
- The owner changes the password in the dashboard (current password needed, 10+ characters, other devices are
  logged out). It is stored only as a peppered scrypt hash and is not in backups. OWNER_PASSWORD in Vercel is only
  the first password.
- 5 wrong tries lock only that device for 15 minutes; 30 wrong tries from anywhere within an hour lock the login for
  15 minutes. A stranger can no longer lock the owner out from their own phone.

## Order alerts (owner phone notifications)
- Free Web Push, no SMS provider. Android: Chrome (install "HH Owner" from the dashboard). iPhone (iOS 16.4+):
  Safari → Share → Add to Home Screen, open HH Owner from the home screen, then "Turn on alerts".
- The push keys are derived from the server secret (no extra env var). Phones are stored owner-only (max 10),
  never in backups, and only real push services (Google, Apple, Mozilla, Microsoft) are accepted as addresses.
- Each new order sends one alert: total, name, items, pick-up/dine/delivery, payment and branch.

## Why payments use "save QR → scan from gallery"
Google Pay (and other UPI apps) only accept payment links from websites when a payment gateway signs them for a
verified merchant. A plain link to the cafe's business UPI ID opens the app and takes the PIN, then the bank rejects
it. Scanning the cafe's QR is a normal shop payment and always works, so the pay screen saves the official QR
(assets/brand/cafe-upi-qr.jpg) and the app buttons only open the UPI app. For one-tap payment with automatic
confirmation, connect a gateway (Paytm Payment Gateway: 0% on UPI for small businesses).
