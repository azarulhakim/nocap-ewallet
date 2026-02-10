# Custom Domain Setup — nocap.life

Complete guide to deploy the Nocap E-Wallet application to the custom domain **nocap.life**.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│                    nocap.life                            │
│                                                         │
│  ┌──────────┐    ┌──────────────┐    ┌──────────────┐  │
│  │   DNS    │───▶│  Web Server  │───▶│  Static SPA  │  │
│  │ (A/CNAME)│    │  (Apache/    │    │  (Expo Web   │  │
│  │          │    │   Nginx)     │    │   Build)     │  │
│  └──────────┘    └──────────────┘    └──────────────┘  │
│                         │                               │
│                         ▼                               │
│                  ┌──────────────┐                       │
│                  │   SSL/TLS    │                       │
│                  │ (Let's       │                       │
│                  │  Encrypt)    │                       │
│                  └──────────────┘                       │
│                         │                               │
│                         ▼                               │
│                  ┌──────────────┐                       │
│                  │   Supabase   │                       │
│                  │  (Backend    │                       │
│                  │   API + DB)  │                       │
│                  └──────────────┘                       │
└─────────────────────────────────────────────────────────┘
```

---

## Prerequisites

- Domain **nocap.life** registered with a domain registrar
- Web hosting provider with Apache or Nginx (e.g., IONOS, DigitalOcean, AWS, Vercel, Netlify)
- For VPS deployment, see [VPS_DEPLOYMENT_GUIDE.md](./VPS_DEPLOYMENT_GUIDE.md) for a complete step-by-step guide
- For Docker-based deployment, see [DOCKER_DEPLOYMENT_GUIDE.md](./DOCKER_DEPLOYMENT_GUIDE.md) for containerized deployment
- Node.js 18+ installed locally
- Access to Supabase project dashboard



---

## Step 1: Build the Web Application

### Install Dependencies

```bash
npm install
```

### Build for Production

```bash
# Standard build
npx expo export --platform web --clear

# Or use the npm script
npm run build
```

This generates a `dist/` directory containing all static files:

```
dist/
├── index.html              # Main SPA entry point
├── manifest.json           # PWA manifest
├── robots.txt              # Search engine crawling rules
├── sitemap.xml             # SEO sitemap
├── .htaccess               # Apache configuration
├── .well-known/
│   ├── apple-app-site-association   # iOS deep linking
│   └── assetlinks.json              # Android deep linking
├── _expo/
│   └── static/
│       ├── js/             # JavaScript bundles
│       └── css/            # Stylesheets
└── assets/
    └── images/
        ├── icon.png        # App icon (192x192, 512x512)
        ├── adaptive-icon.png
        ├── favicon.png
        └── splash-icon.png
```

### Verify the Build

```bash
# Check that critical files exist
ls -la dist/index.html
ls -la dist/.htaccess
ls -la dist/manifest.json
ls -la dist/robots.txt
ls -la dist/sitemap.xml
ls -la dist/.well-known/apple-app-site-association
ls -la dist/.well-known/assetlinks.json
```

---

## Step 2: Configure DNS

Log in to your domain registrar and configure the following DNS records:

### Option A: Shared Hosting (e.g., IONOS, Hostinger, GoDaddy)

| Type  | Host  | Value                  | TTL    |
|-------|-------|------------------------|--------|
| A     | @     | `YOUR_SERVER_IP`       | 3600   |
| CNAME | www   | `nocap.life`           | 3600   |

### Option B: Cloud Hosting (e.g., DigitalOcean, AWS EC2)

| Type  | Host  | Value                  | TTL    |
|-------|-------|------------------------|--------|
| A     | @     | `YOUR_DROPLET_IP`      | 300    |
| CNAME | www   | `nocap.life`           | 300    |
| AAAA  | @     | `YOUR_IPV6_ADDRESS`    | 300    |

### Option C: Platform Hosting (e.g., Vercel, Netlify)

Follow the platform's custom domain setup wizard. Typically:

| Type  | Host  | Value                          | TTL    |
|-------|-------|--------------------------------|--------|
| A     | @     | `76.76.21.21` (Vercel)         | 300    |
| CNAME | www   | `cname.vercel-dns.com` (Vercel)| 300    |

### Verify DNS Propagation

```bash
# Check A record
dig nocap.life A +short

# Check CNAME record
dig www.nocap.life CNAME +short

# Check from multiple locations
nslookup nocap.life
nslookup www.nocap.life

# Or use online tools:
# https://dnschecker.org/#A/nocap.life
# https://www.whatsmydns.net/#A/nocap.life
```

> **Note:** DNS propagation can take 5 minutes to 48 hours. Most changes propagate within 1-2 hours.

---

## Step 3: Enable SSL/TLS Certificate

### Option A: Let's Encrypt (Free) — via Certbot

```bash
# Install Certbot
sudo apt update
sudo apt install certbot python3-certbot-apache   # For Apache
# OR
sudo apt install certbot python3-certbot-nginx     # For Nginx

# Generate certificate
sudo certbot --apache -d nocap.life -d www.nocap.life
# OR
sudo certbot --nginx -d nocap.life -d www.nocap.life

# Verify auto-renewal
sudo certbot renew --dry-run
```

### Option B: Hosting Provider SSL

Most hosting providers offer free SSL:

- **IONOS**: SSL is auto-enabled for hosted domains
- **Hostinger**: Enable via hPanel → SSL
- **GoDaddy**: Enable via cPanel → SSL/TLS
- **DigitalOcean**: Use Certbot or their managed SSL

### Option C: Cloudflare (Free SSL + CDN)

1. Add nocap.life to Cloudflare
2. Update nameservers at your registrar to Cloudflare's
3. Enable **Full (Strict)** SSL mode
4. Enable **Always Use HTTPS**
5. Enable **Automatic HTTPS Rewrites**

### Verify SSL

```bash
# Check SSL certificate
curl -vI https://nocap.life 2>&1 | grep -E "SSL|subject|expire"

# Test SSL grade
# Visit: https://www.ssllabs.com/ssltest/analyze.html?d=nocap.life
```

---

## Step 4: Upload Files to Web Server

### Option A: FTP/SFTP Upload

```bash
# Using SFTP
sftp user@nocap.life
put -r dist/* /var/www/html/
# OR for IONOS
put -r dist/* /

# Using SCP
scp -r dist/* user@YOUR_SERVER_IP:/var/www/html/
```

### Option B: rsync (Recommended for Updates)

```bash
rsync -avz --delete \
  dist/ \
  user@YOUR_SERVER_IP:/var/www/html/ \
  --exclude='.env'
```

### Option C: Git-based Deployment

```bash
# On server
cd /var/www/html
git pull origin main

# Or use CI/CD (GitHub Actions, etc.)
```

### Option D: Platform CLI

```bash
# Vercel
npx vercel --prod

# Netlify
npx netlify deploy --prod --dir=dist

# Firebase Hosting
npx firebase deploy --only hosting
```

### Verify File Upload

Ensure these files are at the document root:

```
/var/www/html/          (or your hosting root)
├── index.html          ✅ Required
├── .htaccess           ✅ Required (Apache)
├── manifest.json       ✅ Required (PWA)
├── robots.txt          ✅ Required (SEO)
├── sitemap.xml         ✅ Required (SEO)
├── .well-known/        ✅ Required (Deep linking)
├── _expo/              ✅ Required (App bundles)
└── assets/             ✅ Required (Images/fonts)
```

---

## Step 5: Web Server Configuration

### Apache (if not using .htaccess)

Create or edit `/etc/apache2/sites-available/nocap.life.conf`:

```apache
<VirtualHost *:80>
    ServerName nocap.life
    ServerAlias www.nocap.life
    Redirect permanent / https://nocap.life/
</VirtualHost>

<VirtualHost *:443>
    ServerName nocap.life
    ServerAlias www.nocap.life
    DocumentRoot /var/www/html

    SSLEngine on
    SSLCertificateFile /etc/letsencrypt/live/nocap.life/fullchain.pem
    SSLCertificateKeyFile /etc/letsencrypt/live/nocap.life/privkey.pem

    <Directory /var/www/html>
        AllowOverride All
        Require all granted
    </Directory>

    # Ensure .well-known is accessible
    <Directory /var/www/html/.well-known>
        Require all granted
        Options -Indexes
    </Directory>
</VirtualHost>
```

```bash
# Enable site and modules
sudo a2ensite nocap.life.conf
sudo a2enmod rewrite ssl headers deflate expires
sudo systemctl restart apache2
```

### Nginx

Create `/etc/nginx/sites-available/nocap.life`:

```nginx
# Redirect HTTP to HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name nocap.life www.nocap.life;
    return 301 https://nocap.life$request_uri;
}

# Redirect www to non-www
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name www.nocap.life;

    ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;

    return 301 https://nocap.life$request_uri;
}

# Main server block
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name nocap.life;

    ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    root /var/www/html;
    index index.html;

    # Security headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(self), microphone=(), geolocation=(self), payment=(self)" always;

    # Gzip compression
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml image/svg+xml;

    # Static assets caching
    location ~* \.(js|css|png|jpg|jpeg|gif|svg|webp|woff|woff2|ico)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # .well-known directory
    location /.well-known/ {
        try_files $uri =404;
    }

    # PWA manifest
    location = /manifest.json {
        add_header Cache-Control "public, max-age=3600";
        add_header Content-Type "application/manifest+json";
        try_files $uri =404;
    }

    # Robots and sitemap
    location = /robots.txt { try_files $uri =404; }
    location = /sitemap.xml { try_files $uri =404; }

    # SPA fallback — serve index.html for all routes
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
# Enable site
sudo ln -s /etc/nginx/sites-available/nocap.life /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

---

## Step 6: Configure Supabase

### Authentication URLs

In **Supabase Dashboard** → **Authentication** → **URL Configuration**:

| Setting          | Value                                |
|------------------|--------------------------------------|
| Site URL         | `https://nocap.life`                 |
| Redirect URLs    | `https://nocap.life/**`              |
|                  | `https://www.nocap.life/**`          |
|                  | `nocap://auth/callback`              |
|                  | `exp://localhost:8081/--/auth/callback` |

### CORS / Allowed Origins

If using Supabase Edge Functions, ensure `nocap.life` is in allowed origins:

```typescript
// In edge functions
const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://nocap.life',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
```

### RLS Policies

Ensure Row Level Security policies don't restrict based on origin. They should authenticate via JWT tokens, which work regardless of domain.

---

## Step 7: Configure Deep Linking (Mobile Apps)

### iOS Universal Links

1. Replace `TEAM_ID` in `.well-known/apple-app-site-association` with your Apple Developer Team ID
2. Ensure the file is served with `Content-Type: application/json`
3. The file must be accessible at: `https://nocap.life/.well-known/apple-app-site-association`

```bash
# Verify
curl -I https://nocap.life/.well-known/apple-app-site-association
# Should return Content-Type: application/json
```

### Android App Links

1. Replace `SHA256_FINGERPRINT_HERE` in `.well-known/assetlinks.json` with your app's signing certificate fingerprint:

```bash
# Get SHA256 fingerprint
keytool -list -v -keystore your-keystore.jks -alias your-alias | grep SHA256
```

2. Verify at: `https://nocap.life/.well-known/assetlinks.json`

```bash
# Google's verification tool
# https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://nocap.life&relation=delegate_permission/common.handle_all_urls
```

---

## Step 8: Verify Deployment

### Quick Verification Checklist

```bash
# 1. HTTPS works
curl -I https://nocap.life
# Expected: HTTP/2 200

# 2. HTTP redirects to HTTPS
curl -I http://nocap.life
# Expected: 301 → https://nocap.life

# 3. www redirects to non-www
curl -I https://www.nocap.life
# Expected: 301 → https://nocap.life

# 4. SPA routing works
curl -I https://nocap.life/auth/login
# Expected: HTTP/2 200 (served by index.html)

# 5. Security headers present
curl -sI https://nocap.life | grep -E "Strict-Transport|X-Content-Type|X-Frame"
# Expected: All three headers present

# 6. PWA manifest accessible
curl -s https://nocap.life/manifest.json | head -5
# Expected: JSON with app name

# 7. Robots.txt accessible
curl -s https://nocap.life/robots.txt
# Expected: Crawling rules

# 8. Sitemap accessible
curl -s https://nocap.life/sitemap.xml
# Expected: XML with URLs

# 9. Deep linking files accessible
curl -s https://nocap.life/.well-known/apple-app-site-association | head -5
curl -s https://nocap.life/.well-known/assetlinks.json | head -5

# 10. Static assets load
curl -I https://nocap.life/assets/images/icon.png
# Expected: HTTP/2 200
```

### Browser Testing

1. Open `https://nocap.life` — app should load
2. Open `https://www.nocap.life` — should redirect to `https://nocap.life`
3. Open `http://nocap.life` — should redirect to `https://nocap.life`
4. Navigate to `/auth/login` — page should render (SPA routing)
5. Hard refresh on `/auth/login` — should still work (server-side routing)
6. Check browser DevTools → Application → Manifest — PWA info should display
7. Check browser DevTools → Network — verify HSTS and security headers

### SEO Verification

1. **Google Search Console**: Add and verify `nocap.life`
   - Go to: https://search.google.com/search-console
   - Add property → URL prefix → `https://nocap.life`
   - Verify via DNS TXT record or HTML file
   - Submit sitemap: `https://nocap.life/sitemap.xml`

2. **Google Rich Results Test**: https://search.google.com/test/rich-results
   - Test `https://nocap.life` for structured data

3. **Meta Tags Preview**: https://metatags.io/?url=https://nocap.life
   - Verify Open Graph and Twitter Card previews

### Performance Testing

```bash
# Google PageSpeed Insights
# https://pagespeed.web.dev/analysis?url=https://nocap.life

# GTmetrix
# https://gtmetrix.com/ → Test https://nocap.life

# WebPageTest
# https://www.webpagetest.org/ → Test https://nocap.life
```

---

## Troubleshooting

### Common Issues

| Issue | Cause | Solution |
|-------|-------|----------|
| Site shows hosting provider default page | DNS not propagated or wrong document root | Wait for DNS propagation; verify document root path |
| 404 on page refresh | SPA routing not configured | Ensure `.htaccess` is uploaded and `mod_rewrite` is enabled |
| Mixed content warnings | HTTP resources on HTTPS page | Update all resource URLs to HTTPS |
| SSL certificate error | Certificate not issued or expired | Run `certbot renew` or check hosting SSL settings |
| `.well-known` returns 404 | Directory not uploaded or blocked | Ensure `.well-known/` directory is in document root |
| CORS errors in console | Supabase not configured for new domain | Add `nocap.life` to Supabase redirect URLs |
| PWA not installable | Manifest not served correctly | Check `Content-Type: application/manifest+json` |
| www not redirecting | CNAME record missing | Add CNAME record: `www` → `nocap.life` |

### Enable Apache mod_rewrite

```bash
sudo a2enmod rewrite
sudo systemctl restart apache2
```

### Check Apache Error Logs

```bash
sudo tail -f /var/log/apache2/error.log
```

### Check Nginx Error Logs

```bash
sudo tail -f /var/log/nginx/error.log
```

---

## Deployment Checklist

Use this checklist before going live:

- [ ] **Build**: `npx expo export --platform web --clear` completes without errors
- [ ] **Files**: All files from `dist/` uploaded to document root
- [ ] **DNS**: A record points to server IP
- [ ] **DNS**: CNAME record for `www` points to `nocap.life`
- [ ] **DNS**: Propagation verified via `dig` or dnschecker.org
- [ ] **SSL**: HTTPS certificate active and valid
- [ ] **SSL**: HTTP → HTTPS redirect working
- [ ] **SSL**: www → non-www redirect working
- [ ] **HSTS**: Strict-Transport-Security header present
- [ ] **SPA**: Client-side routing works on page refresh
- [ ] **PWA**: Manifest loads at `/manifest.json`
- [ ] **SEO**: `robots.txt` accessible
- [ ] **SEO**: `sitemap.xml` accessible with correct URLs
- [ ] **SEO**: Open Graph meta tags render correctly
- [ ] **SEO**: Google Search Console property added and sitemap submitted
- [ ] **Deep Links**: `.well-known/apple-app-site-association` accessible
- [ ] **Deep Links**: `.well-known/assetlinks.json` accessible
- [ ] **Supabase**: Site URL updated to `https://nocap.life`
- [ ] **Supabase**: Redirect URLs include `https://nocap.life/**`
- [ ] **Security**: Sensitive files (.ts, .env, .sql) blocked
- [ ] **Security**: Directory listing disabled
- [ ] **Performance**: Gzip compression enabled
- [ ] **Performance**: Browser caching headers set
- [ ] **Testing**: Login/register flow works end-to-end
- [ ] **Testing**: Member dashboard loads after authentication
- [ ] **Testing**: Merchant dashboard loads after authentication
- [ ] **Testing**: Payment flows complete successfully

---

## Continuous Deployment

### GitHub Actions Example

Create `.github/workflows/deploy.yml`:

```yaml
name: Deploy to nocap.life

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '18'
          cache: 'npm'

      - run: npm ci
      - run: npx expo export --platform web --clear

      - name: Deploy via rsync
        uses: burnett01/rsync-deployments@6.0.0
        with:
          switches: -avz --delete
          path: dist/
          remote_path: /var/www/html/
          remote_host: ${{ secrets.DEPLOY_HOST }}
          remote_user: ${{ secrets.DEPLOY_USER }}
          remote_key: ${{ secrets.DEPLOY_KEY }}
```

### Required GitHub Secrets

| Secret        | Value                     |
|---------------|---------------------------|
| DEPLOY_HOST   | Your server IP or hostname |
| DEPLOY_USER   | SSH username               |
| DEPLOY_KEY    | SSH private key            |

---

## Support

- **Domain**: nocap.life
- **Bundle ID (iOS)**: `life.nocap.ewallet`
- **Package Name (Android)**: `life.nocap.ewallet`
- **URL Scheme**: `nocap://`
