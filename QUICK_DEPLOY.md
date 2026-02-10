# Quick Deploy — nocap.life

Fast-reference deployment guide. See [VPS_DEPLOYMENT_GUIDE.md](./VPS_DEPLOYMENT_GUIDE.md) for VPS step-by-step instructions, [DOCKER_DEPLOYMENT_GUIDE.md](./DOCKER_DEPLOYMENT_GUIDE.md) for Docker-based deployment, or [CUSTOM_DOMAIN_SETUP.md](./CUSTOM_DOMAIN_SETUP.md) for the full general guide.



---

## 1. Build

```bash
npm install
npm run build
# Output: dist/
```

## 2. Verify Build

```bash
ls dist/index.html dist/.htaccess dist/manifest.json dist/robots.txt dist/sitemap.xml
```

## 3. Upload

Upload everything inside `dist/` to your web server's document root.

```bash
# rsync (recommended)
rsync -avz --delete dist/ user@YOUR_SERVER:/var/www/html/

# Or SCP
scp -r dist/* user@YOUR_SERVER:/var/www/html/

# Or FTP
# Upload dist/* to / (document root)
```

## 4. DNS Records

| Type  | Host | Value            |
|-------|------|------------------|
| A     | @    | YOUR_SERVER_IP   |
| CNAME | www  | nocap.life       |

## 5. SSL Certificate

```bash
# Let's Encrypt via Certbot
sudo certbot --apache -d nocap.life -d www.nocap.life
```

Or enable SSL through your hosting provider's dashboard.

## 6. Supabase Configuration

In **Supabase Dashboard** → **Authentication** → **URL Configuration**:

- **Site URL**: `https://nocap.life`
- **Redirect URLs**: `https://nocap.life/**`, `https://www.nocap.life/**`

## 7. Verify

```bash
curl -I https://nocap.life          # Should return 200
curl -I http://nocap.life           # Should redirect to HTTPS
curl -I https://www.nocap.life      # Should redirect to nocap.life
curl -s https://nocap.life/manifest.json | head -3
curl -s https://nocap.life/robots.txt
```

## 8. Submit to Search Engines

- Google Search Console: https://search.google.com/search-console
- Submit sitemap: `https://nocap.life/sitemap.xml`

---

## Test Accounts

| Role     | Mobile       | Password |
|----------|-------------|----------|
| Admin    | 0123456789  | 123456   |
| Member   | 0111111111  | 111111   |
| Merchant | 0133333333  | 333333   |

---

## Key URLs

| Resource                | URL                                                    |
|-------------------------|--------------------------------------------------------|
| Homepage                | https://nocap.life                                     |
| Login                   | https://nocap.life/auth/login                          |
| Register                | https://nocap.life/auth/register                       |
| Merchant Register       | https://nocap.life/auth/merchant-register              |
| PWA Manifest            | https://nocap.life/manifest.json                       |
| Robots.txt              | https://nocap.life/robots.txt                          |
| Sitemap                 | https://nocap.life/sitemap.xml                         |
| iOS Deep Links          | https://nocap.life/.well-known/apple-app-site-association |
| Android Deep Links      | https://nocap.life/.well-known/assetlinks.json         |
