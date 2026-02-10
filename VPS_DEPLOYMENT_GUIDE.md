# VPS Deployment Guide — nocap.life

A complete, step-by-step guide to deploy the **Nocap E-Wallet** application on a Virtual Private Server (VPS). This guide assumes you are starting from scratch with a fresh VPS.

> **Alternative:** For Docker-based deployment (recommended for easier management), see [DOCKER_DEPLOYMENT_GUIDE.md](./DOCKER_DEPLOYMENT_GUIDE.md).

---


## Table of Contents

1. [Choose a VPS Provider](#step-1-choose-a-vps-provider)
2. [Provision Your VPS](#step-2-provision-your-vps)
3. [Initial Server Setup & Security](#step-3-initial-server-setup--security)
4. [Install Required Software](#step-4-install-required-software)
5. [Register & Configure Domain DNS](#step-5-register--configure-domain-dns)
6. [Build the Application Locally](#step-6-build-the-application-locally)
7. [Transfer Files to VPS](#step-7-transfer-files-to-vps)
8. [Configure Nginx Web Server](#step-8-configure-nginx-web-server)
9. [Install SSL Certificate (Let's Encrypt)](#step-9-install-ssl-certificate-lets-encrypt)
10. [Configure Supabase for Custom Domain](#step-10-configure-supabase-for-custom-domain)
11. [Verify Deployment](#step-11-verify-deployment)
12. [Set Up Automated Deployments (CI/CD)](#step-12-set-up-automated-deployments-cicd)
13. [Monitoring & Maintenance](#step-13-monitoring--maintenance)
14. [Troubleshooting](#step-14-troubleshooting)
15. [Complete Deployment Checklist](#step-15-complete-deployment-checklist)

---

## Step 1: Choose a VPS Provider

### Recommended Providers

| Provider | Starting Price | Best For | Data Centers |
|----------|---------------|----------|--------------|
| **DigitalOcean** | $4/mo | Beginners, simple UI | 15 regions worldwide |
| **Vultr** | $3.50/mo | Budget-friendly | 32 locations |
| **Linode (Akamai)** | $5/mo | Reliable performance | 11 regions |
| **Hetzner** | €3.79/mo | Best value in EU | Germany, Finland, USA |
| **AWS Lightsail** | $3.50/mo | AWS ecosystem | All AWS regions |
| **Contabo** | €4.99/mo | Most resources per $ | EU, USA, Asia |

### Minimum VPS Requirements

| Resource | Minimum | Recommended |
|----------|---------|-------------|
| **CPU** | 1 vCPU | 2 vCPU |
| **RAM** | 512 MB | 1 GB |
| **Storage** | 10 GB SSD | 25 GB SSD |
| **Bandwidth** | 500 GB/mo | 1 TB/mo |
| **OS** | Ubuntu 22.04 LTS | Ubuntu 24.04 LTS |

> **Note:** Since Nocap is a static SPA (Single Page Application) served by Nginx, it requires very minimal server resources. The cheapest VPS plan from any provider will work perfectly.

---

## Step 2: Provision Your VPS

### 2.1 Create a VPS Instance

Using **DigitalOcean** as an example (similar steps for other providers):

1. Log in to your provider's dashboard
2. Click **Create** → **Droplet** (or equivalent)
3. Choose settings:
   - **Region**: Select closest to your users (e.g., Singapore for Malaysia)
   - **Image**: **Ubuntu 24.04 LTS** (or 22.04 LTS)
   - **Plan**: Basic → Regular SSD → **$4-6/mo plan**
   - **Authentication**: **SSH Key** (recommended) or Password

### 2.2 Set Up SSH Key (Recommended)

If you don't have an SSH key yet:

```bash
# On your LOCAL machine (Mac/Linux)
ssh-keygen -t ed25519 -C "your_email@example.com"

# Press Enter for default location (~/.ssh/id_ed25519)
# Set a passphrase (optional but recommended)

# View your public key
cat ~/.ssh/id_ed25519.pub
```

**For Windows:**
```powershell
# Using PowerShell
ssh-keygen -t ed25519 -C "your_email@example.com"

# View public key
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

Copy the public key output and paste it into your VPS provider's SSH key field during creation.

### 2.3 Note Your Server IP

After creation, note your VPS IP address. Example: `167.71.XXX.XXX`

```bash
# Test SSH connection from your local machine
ssh root@YOUR_SERVER_IP
```

---

## Step 3: Initial Server Setup & Security

### 3.1 Connect to Your VPS

```bash
ssh root@YOUR_SERVER_IP
```

### 3.2 Update System Packages

```bash
apt update && apt upgrade -y
```

### 3.3 Create a Non-Root User

```bash
# Create user (replace 'deploy' with your preferred username)
adduser deploy

# Grant sudo privileges
usermod -aG sudo deploy

# Copy SSH key to new user
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
```

### 3.4 Configure SSH Security

```bash
# Edit SSH config
nano /etc/ssh/sshd_config
```

Make these changes:

```
# Disable root login
PermitRootLogin no

# Disable password authentication (SSH key only)
PasswordAuthentication no

# Change default port (optional, for extra security)
# Port 2222
```

```bash
# Restart SSH service
systemctl restart sshd
```

> **IMPORTANT:** Before closing your current session, open a **new terminal** and test that you can log in as the new user:
> ```bash
> ssh deploy@YOUR_SERVER_IP
> ```

### 3.5 Configure Firewall (UFW)

```bash
# Allow SSH (use your custom port if changed)
sudo ufw allow OpenSSH
# OR if using custom port:
# sudo ufw allow 2222/tcp

# Allow HTTP and HTTPS
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Enable firewall
sudo ufw enable

# Verify rules
sudo ufw status verbose
```

Expected output:
```
Status: active

To                         Action      From
--                         ------      ----
OpenSSH                    ALLOW       Anywhere
80/tcp                     ALLOW       Anywhere
443/tcp                    ALLOW       Anywhere
```

### 3.6 Set Up Automatic Security Updates

```bash
sudo apt install unattended-upgrades -y
sudo dpkg-reconfigure --priority=low unattended-upgrades
# Select "Yes" when prompted
```

### 3.7 Set Timezone

```bash
sudo timediff set-timezone Asia/Kuala_Lumpur
# OR use interactive selector:
sudo dpkg-reconfigure tzdata
```

---

## Step 4: Install Required Software

### 4.1 Install Nginx

```bash
sudo apt install nginx -y

# Start and enable Nginx
sudo systemctl start nginx
sudo systemctl enable nginx

# Verify Nginx is running
sudo systemctl status nginx
```

Visit `http://YOUR_SERVER_IP` in your browser — you should see the Nginx welcome page.

### 4.2 Install Certbot (for SSL)

```bash
sudo apt install certbot python3-certbot-nginx -y
```

### 4.3 Install Node.js (Optional — only if building on server)

> **Note:** You can build the app locally and just upload the `dist/` folder. If you prefer to build on the server, install Node.js:

```bash
# Install Node.js 20 LTS via NodeSource
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install nodejs -y

# Verify installation
node --version   # Should show v20.x.x
npm --version    # Should show 10.x.x
```

### 4.4 Install Useful Utilities

```bash
sudo apt install -y git curl wget htop unzip rsync
```

---

## Step 5: Register & Configure Domain DNS

### 5.1 Register Domain

If you haven't already, register `nocap.life` with a domain registrar:
- **Namecheap**: https://www.namecheap.com
- **Cloudflare Registrar**: https://www.cloudflare.com/products/registrar/
- **Google Domains**: https://domains.google
- **GoDaddy**: https://www.godaddy.com

### 5.2 Configure DNS Records

Log in to your domain registrar's DNS management panel and add these records:

| Type | Name/Host | Value | TTL |
|------|-----------|-------|-----|
| **A** | `@` (or blank) | `YOUR_SERVER_IP` | 300 (5 min) |
| **A** | `www` | `YOUR_SERVER_IP` | 300 (5 min) |

> **Alternative:** Use CNAME for www:
> | Type | Name/Host | Value | TTL |
> |------|-----------|-------|-----|
> | **A** | `@` | `YOUR_SERVER_IP` | 300 |
> | **CNAME** | `www` | `nocap.life` | 300 |

### 5.3 Example: Namecheap DNS Setup

1. Log in to Namecheap → **Domain List** → click **Manage** next to `nocap.life`
2. Go to **Advanced DNS** tab
3. Remove any existing A/CNAME records for `@` and `www`
4. Add:
   - **A Record**: Host = `@`, Value = `YOUR_SERVER_IP`, TTL = Automatic
   - **A Record**: Host = `www`, Value = `YOUR_SERVER_IP`, TTL = Automatic

### 5.4 Example: Cloudflare DNS Setup

1. Log in to Cloudflare → select `nocap.life`
2. Go to **DNS** → **Records**
3. Add:
   - **A**: Name = `@`, IPv4 = `YOUR_SERVER_IP`, Proxy = ON (orange cloud)
   - **CNAME**: Name = `www`, Target = `nocap.life`, Proxy = ON

> **Cloudflare Tip:** If using Cloudflare proxy (orange cloud), you get free CDN, DDoS protection, and SSL. Set SSL mode to **Full (Strict)** under SSL/TLS settings.

### 5.5 Verify DNS Propagation

DNS changes can take 5 minutes to 48 hours to propagate globally. Check progress:

```bash
# From your local machine
dig nocap.life A +short
# Should return: YOUR_SERVER_IP

dig www.nocap.life A +short
# Should return: YOUR_SERVER_IP (or nocap.life if CNAME)

# Check from multiple locations
nslookup nocap.life 8.8.8.8
nslookup nocap.life 1.1.1.1
```

**Online tools:**
- https://dnschecker.org/#A/nocap.life
- https://www.whatsmydns.net/#A/nocap.life

> **Wait for DNS to propagate before proceeding to SSL setup (Step 9).** You can continue with Steps 6-8 while waiting.

---

## Step 6: Build the Application Locally

### 6.1 Clone and Install (on your local machine)

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/nocap-ewallet.git
cd nocap-ewallet

# Install dependencies
npm install
```

### 6.2 Build for Web Production

```bash
# Build the static web application
npx expo export --platform web --clear

# Or use the npm script
npm run build
```

This generates a `dist/` directory with all static files.

### 6.3 Verify the Build Output

```bash
# Check that all critical files exist
ls -la dist/

# You should see:
# dist/
# ├── index.html              ✅ Main entry point
# ├── .htaccess               ✅ Apache config (we'll use Nginx instead)
# ├── manifest.json           ✅ PWA manifest
# ├── robots.txt              ✅ SEO crawling rules
# ├── sitemap.xml             ✅ SEO sitemap
# ├── .well-known/            ✅ Deep linking files
# │   ├── apple-app-site-association
# │   └── assetlinks.json
# ├── _expo/                  ✅ JavaScript bundles
# │   └── static/
# │       ├── js/
# │       └── css/
# └── assets/                 ✅ Images and fonts
```

### 6.4 Test Build Locally (Optional)

```bash
# Install a simple static server
npx serve dist

# Open http://localhost:3000 in your browser
# Test that the app loads and routes work
```

---

## Step 7: Transfer Files to VPS

### 7.1 Create Web Directory on VPS

```bash
# SSH into your VPS
ssh deploy@YOUR_SERVER_IP

# Create the web root directory
sudo mkdir -p /var/www/nocap.life
sudo chown -R deploy:deploy /var/www/nocap.life

# Exit back to local machine
exit
```

### 7.2 Option A: Upload via rsync (Recommended)

```bash
# From your LOCAL machine, in the project directory
rsync -avz --delete \
  dist/ \
  deploy@YOUR_SERVER_IP:/var/www/nocap.life/
```

**Flags explained:**
- `-a`: Archive mode (preserves permissions, timestamps)
- `-v`: Verbose output
- `-z`: Compress during transfer
- `--delete`: Remove files on server that don't exist locally

### 7.3 Option B: Upload via SCP

```bash
# From your LOCAL machine
scp -r dist/* deploy@YOUR_SERVER_IP:/var/www/nocap.life/

# Don't forget hidden files (.htaccess, .well-known)
scp -r dist/.htaccess deploy@YOUR_SERVER_IP:/var/www/nocap.life/
scp -r dist/.well-known deploy@YOUR_SERVER_IP:/var/www/nocap.life/
```

### 7.4 Option C: Upload via SFTP (GUI)

Use an SFTP client like **FileZilla**, **Cyberduck**, or **WinSCP**:

1. Connect to `YOUR_SERVER_IP` with username `deploy` and your SSH key
2. Navigate to `/var/www/nocap.life/`
3. Upload all contents of your local `dist/` folder
4. **Important:** Enable "Show hidden files" to include `.htaccess` and `.well-known`

### 7.5 Option D: Git Clone on Server (Build on Server)

```bash
# SSH into VPS
ssh deploy@YOUR_SERVER_IP

# Clone repository
cd /var/www
git clone https://github.com/YOUR_USERNAME/nocap-ewallet.git nocap-repo
cd nocap-repo

# Install and build
npm install
npx expo export --platform web --clear

# Copy build output to web root
rsync -av --delete dist/ /var/www/nocap.life/
```

### 7.6 Verify Files on Server

```bash
# SSH into VPS
ssh deploy@YOUR_SERVER_IP

# Check files
ls -la /var/www/nocap.life/
ls -la /var/www/nocap.life/.well-known/
cat /var/www/nocap.life/robots.txt
head -5 /var/www/nocap.life/manifest.json
```

---

## Step 8: Configure Nginx Web Server

### 8.1 Create Nginx Server Block

```bash
# SSH into VPS
ssh deploy@YOUR_SERVER_IP

# Create the Nginx configuration file
sudo nano /etc/nginx/sites-available/nocap.life
```

Paste the following configuration:

```nginx
# ============================================================
# nocap.life — Nginx Configuration
# ============================================================

# Redirect HTTP to HTTPS (will be updated by Certbot)
server {
    listen 80;
    listen [::]:80;
    server_name nocap.life www.nocap.life;

    # Allow Let's Encrypt verification
    location /.well-known/acme-challenge/ {
        root /var/www/nocap.life;
    }

    # Redirect all other HTTP traffic to HTTPS
    location / {
        return 301 https://nocap.life$request_uri;
    }
}

# Redirect www to non-www (HTTPS)
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name www.nocap.life;

    # SSL certificates (will be added by Certbot)
    # ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;

    return 301 https://nocap.life$request_uri;
}

# Main server block
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name nocap.life;

    # SSL certificates (will be added by Certbot)
    # ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;

    # SSL settings
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    # Document root
    root /var/www/nocap.life;
    index index.html;

    # --------------------------------------------------------
    # Security Headers
    # --------------------------------------------------------
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(self), microphone=(), geolocation=(self), payment=(self)" always;

    # --------------------------------------------------------
    # Gzip Compression
    # --------------------------------------------------------
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_comp_level 5;
    gzip_types
        text/plain
        text/css
        text/javascript
        application/json
        application/javascript
        application/xml
        application/manifest+json
        image/svg+xml
        font/woff2;

    # --------------------------------------------------------
    # Browser Caching
    # --------------------------------------------------------

    # Hashed static assets (JS/CSS bundles) — cache forever
    location /_expo/static/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # Images and fonts — cache for 30 days
    location ~* \.(png|jpg|jpeg|gif|svg|webp|ico|woff|woff2|ttf|eot)$ {
        expires 30d;
        add_header Cache-Control "public, no-transform";
        try_files $uri =404;
    }

    # --------------------------------------------------------
    # Special Files
    # --------------------------------------------------------

    # .well-known directory (deep linking, SSL verification)
    location /.well-known/ {
        default_type application/json;
        try_files $uri =404;
    }

    # PWA manifest
    location = /manifest.json {
        add_header Cache-Control "public, max-age=3600";
        add_header Content-Type "application/manifest+json";
        try_files $uri =404;
    }

    # Robots and sitemap
    location = /robots.txt {
        add_header Cache-Control "public, max-age=86400";
        try_files $uri =404;
    }

    location = /sitemap.xml {
        add_header Cache-Control "public, max-age=86400";
        add_header Content-Type "application/xml";
        try_files $uri =404;
    }

    # --------------------------------------------------------
    # Security: Block Sensitive Files
    # --------------------------------------------------------

    # Block access to source files
    location ~* \.(ts|tsx|env|sql|map|lock)$ {
        deny all;
        return 404;
    }

    # Block dotfiles (except .well-known)
    location ~ /\.(?!well-known) {
        deny all;
        return 404;
    }

    # --------------------------------------------------------
    # SPA Routing (CRITICAL)
    # --------------------------------------------------------
    # All routes fall back to index.html for client-side routing

    location / {
        try_files $uri $uri/ /index.html;
    }

    # --------------------------------------------------------
    # Error Pages
    # --------------------------------------------------------
    error_page 404 /index.html;
    error_page 500 502 503 504 /index.html;

    # --------------------------------------------------------
    # Logging
    # --------------------------------------------------------
    access_log /var/log/nginx/nocap.life.access.log;
    error_log /var/log/nginx/nocap.life.error.log;
}
```

### 8.2 Enable the Site

```bash
# Create symbolic link to enable the site
sudo ln -s /etc/nginx/sites-available/nocap.life /etc/nginx/sites-enabled/

# Remove default Nginx site (optional)
sudo rm -f /etc/nginx/sites-enabled/default

# Test Nginx configuration for syntax errors
sudo nginx -t
```

Expected output:
```
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

### 8.3 Temporarily Comment Out SSL Blocks

Since we don't have SSL certificates yet, we need to temporarily simplify the config. The SSL server blocks reference certificates that don't exist yet.

```bash
sudo nano /etc/nginx/sites-available/nocap.life
```

**Temporarily comment out the two SSL server blocks** (the `www` redirect and main server on port 443). Keep only the HTTP server block:

```nginx
# Temporary HTTP-only config (until SSL is set up)
server {
    listen 80;
    listen [::]:80;
    server_name nocap.life www.nocap.life;
    root /var/www/nocap.life;
    index index.html;

    location /.well-known/ {
        default_type application/json;
        try_files $uri =404;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
# Test and reload
sudo nginx -t
sudo systemctl reload nginx
```

### 8.4 Verify HTTP Access

Visit `http://nocap.life` in your browser. You should see your application loading.

> **If you see "Welcome to nginx":** Your files may not be in the correct directory. Check `/var/www/nocap.life/index.html` exists.
>
> **If you see "This site can't be reached":** DNS hasn't propagated yet. Try `http://YOUR_SERVER_IP` directly.

---

## Step 9: Install SSL Certificate (Let's Encrypt)

> **Prerequisites:** DNS must be propagated (Step 5) and HTTP must be working (Step 8).

### 9.1 Run Certbot

```bash
sudo certbot --nginx -d nocap.life -d www.nocap.life
```

Certbot will:
1. Ask for your email address (for renewal notifications)
2. Ask you to agree to terms of service
3. Ask if you want to share your email with EFF (optional)
4. Automatically obtain and install the SSL certificate
5. Automatically modify your Nginx config to use SSL

### 9.2 Restore Full Nginx Configuration

After Certbot succeeds, replace the temporary config with the full configuration:

```bash
sudo nano /etc/nginx/sites-available/nocap.life
```

Paste the **full configuration from Step 8.1**, but now uncomment the SSL certificate lines and update them with the Certbot paths:

```nginx
    ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
```

> **Tip:** Certbot may have already updated your config automatically. Check the file to see if SSL paths are already added. If Certbot modified the config, you can keep its version or replace with the full config from Step 8.1 (with SSL lines uncommented).

```bash
# Test and reload
sudo nginx -t
sudo systemctl reload nginx
```

### 9.3 Verify SSL Auto-Renewal

Let's Encrypt certificates expire every 90 days. Certbot sets up automatic renewal:

```bash
# Test renewal process (dry run)
sudo certbot renew --dry-run
```

Expected output:
```
Congratulations, all simulated renewals succeeded
```

### 9.4 Verify HTTPS

```bash
# Test from your local machine
curl -I https://nocap.life
# Expected: HTTP/2 200

curl -I http://nocap.life
# Expected: 301 redirect to https://nocap.life

curl -I https://www.nocap.life
# Expected: 301 redirect to https://nocap.life
```

### 9.5 Test SSL Grade

Visit: https://www.ssllabs.com/ssltest/analyze.html?d=nocap.life

You should get an **A** or **A+** rating.

---

## Step 10: Configure Supabase for Custom Domain

### 10.1 Update Authentication URLs

1. Go to **Supabase Dashboard** → your project
2. Navigate to **Authentication** → **URL Configuration**
3. Set:

| Setting | Value |
|---------|-------|
| **Site URL** | `https://nocap.life` |
| **Redirect URLs** | Add all of the following: |

```
https://nocap.life/**
https://www.nocap.life/**
nocap://auth/callback
exp://localhost:8081/--/auth/callback
```

### 10.2 Update Edge Function CORS (if applicable)

If your Supabase Edge Functions have hardcoded CORS origins, update them:

```typescript
const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://nocap.life',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
```

> **Note:** If your Edge Functions use `'Access-Control-Allow-Origin': '*'`, no changes are needed.

### 10.3 Verify Supabase Connection

Open `https://nocap.life` in your browser, open Developer Tools (F12) → Console tab, and check for any CORS errors or Supabase connection issues.

---

## Step 11: Verify Deployment

### 11.1 Quick Verification Script

Run this from your **local machine**:

```bash
#!/bin/bash
echo "========================================="
echo "  nocap.life Deployment Verification"
echo "========================================="
echo ""

# 1. HTTPS
echo "1. HTTPS Status:"
STATUS=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life)
echo "   https://nocap.life → HTTP $STATUS"
[ "$STATUS" = "200" ] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 2. HTTP redirect
echo "2. HTTP → HTTPS Redirect:"
REDIRECT=$(curl -s -o /dev/null -w "%{redirect_url}" http://nocap.life)
echo "   http://nocap.life → $REDIRECT"
[[ "$REDIRECT" == *"https://nocap.life"* ]] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 3. www redirect
echo "3. www → non-www Redirect:"
REDIRECT=$(curl -s -o /dev/null -w "%{redirect_url}" https://www.nocap.life)
echo "   https://www.nocap.life → $REDIRECT"
[[ "$REDIRECT" == *"https://nocap.life"* ]] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 4. SPA routing
echo "4. SPA Routing (deep link):"
STATUS=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life/auth/login)
echo "   https://nocap.life/auth/login → HTTP $STATUS"
[ "$STATUS" = "200" ] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 5. Security headers
echo "5. Security Headers:"
HEADERS=$(curl -sI https://nocap.life)
echo "$HEADERS" | grep -qi "strict-transport-security" && echo "   ✓ HSTS present" || echo "   ✗ HSTS missing"
echo "$HEADERS" | grep -qi "x-content-type-options" && echo "   ✓ X-Content-Type-Options present" || echo "   ✗ X-Content-Type-Options missing"
echo "$HEADERS" | grep -qi "x-frame-options" && echo "   ✓ X-Frame-Options present" || echo "   ✗ X-Frame-Options missing"
echo ""

# 6. PWA manifest
echo "6. PWA Manifest:"
MANIFEST=$(curl -s https://nocap.life/manifest.json | head -c 100)
echo "   $MANIFEST..."
[[ "$MANIFEST" == *"name"* ]] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 7. Robots.txt
echo "7. Robots.txt:"
ROBOTS=$(curl -s https://nocap.life/robots.txt | head -3)
echo "   $ROBOTS"
[[ "$ROBOTS" == *"User-agent"* ]] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 8. Sitemap
echo "8. Sitemap.xml:"
SITEMAP=$(curl -s https://nocap.life/sitemap.xml | head -3)
echo "   $SITEMAP"
[[ "$SITEMAP" == *"urlset"* ]] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 9. Deep linking files
echo "9. Deep Linking Files:"
APPLE=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life/.well-known/apple-app-site-association)
ANDROID=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life/.well-known/assetlinks.json)
echo "   apple-app-site-association → HTTP $APPLE"
echo "   assetlinks.json → HTTP $ANDROID"
[ "$APPLE" = "200" ] && [ "$ANDROID" = "200" ] && echo "   ✓ PASS" || echo "   ✗ FAIL"
echo ""

# 10. SSL certificate
echo "10. SSL Certificate:"
CERT=$(curl -vI https://nocap.life 2>&1 | grep "expire date")
echo "   $CERT"
echo ""

echo "========================================="
echo "  Verification Complete"
echo "========================================="
```

Save as `verify-deployment.sh`, make executable with `chmod +x verify-deployment.sh`, and run with `./verify-deployment.sh`.

### 11.2 Browser Testing Checklist

Open `https://nocap.life` in your browser and verify:

| Test | How to Check | Expected Result |
|------|-------------|-----------------|
| App loads | Visit homepage | Login/landing page renders |
| HTTPS padlock | Check address bar | Green padlock icon |
| SPA routing | Navigate to `/auth/login` | Login page renders |
| Hard refresh | Press Ctrl+Shift+R on `/auth/login` | Page still works (not 404) |
| PWA manifest | DevTools → Application → Manifest | App info displays |
| No console errors | DevTools → Console | No red errors |
| Supabase connection | Try to log in | Login works or shows proper error |
| Mobile responsive | DevTools → Toggle device toolbar | Layout adapts properly |

### 11.3 Performance Testing

Test your site's performance:

- **Google PageSpeed**: https://pagespeed.web.dev/analysis?url=https://nocap.life
- **GTmetrix**: https://gtmetrix.com
- **WebPageTest**: https://www.webpagetest.org

---

## Step 12: Set Up Automated Deployments (CI/CD)

### 12.1 GitHub Actions — Auto Deploy on Push

Create `.github/workflows/deploy.yml` in your repository:

```yaml
name: Deploy to VPS

on:
  push:
    branches: [main]

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest

    steps:
      # 1. Checkout code
      - name: Checkout repository
        uses: actions/checkout@v4

      # 2. Setup Node.js
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'

      # 3. Install dependencies
      - name: Install dependencies
        run: npm ci

      # 4. Build web application
      - name: Build for web
        run: npx expo export --platform web --clear

      # 5. Verify build output
      - name: Verify build
        run: |
          test -f dist/index.html || exit 1
          test -f dist/manifest.json || exit 1
          test -f dist/robots.txt || exit 1
          echo "Build verification passed"

      # 6. Deploy to VPS via rsync
      - name: Deploy to VPS
        uses: burnett01/rsync-deployments@6.0.0
        with:
          switches: -avz --delete --exclude='.env'
          path: dist/
          remote_path: /var/www/nocap.life/
          remote_host: ${{ secrets.VPS_HOST }}
          remote_user: ${{ secrets.VPS_USER }}
          remote_key: ${{ secrets.VPS_SSH_KEY }}
          remote_port: ${{ secrets.VPS_PORT || 22 }}

      # 7. Post-deploy verification
      - name: Verify deployment
        run: |
          sleep 5
          STATUS=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life)
          echo "Site status: HTTP $STATUS"
          [ "$STATUS" = "200" ] && echo "Deployment successful!" || echo "Warning: Site returned $STATUS"
```

### 12.2 Add GitHub Secrets

Go to your GitHub repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Secret Name | Value | Description |
|-------------|-------|-------------|
| `VPS_HOST` | `167.71.XXX.XXX` | Your VPS IP address |
| `VPS_USER` | `deploy` | SSH username |
| `VPS_SSH_KEY` | (paste private key) | Contents of `~/.ssh/id_ed25519` |
| `VPS_PORT` | `22` | SSH port (default: 22) |

**To get your SSH private key:**
```bash
cat ~/.ssh/id_ed25519
# Copy the ENTIRE output including -----BEGIN and -----END lines
```

### 12.3 Test the Pipeline

```bash
# Make a small change and push
git add .
git commit -m "Test CI/CD deployment"
git push origin main
```

Go to your repository → **Actions** tab to watch the deployment progress.

### 12.4 Alternative: Simple Deploy Script

If you prefer a manual deploy script instead of CI/CD:

Create `deploy.sh` in your project root:

```bash
#!/bin/bash
set -e

echo "🔨 Building application..."
npx expo export --platform web --clear

echo "📤 Uploading to VPS..."
rsync -avz --delete \
  dist/ \
  deploy@YOUR_SERVER_IP:/var/www/nocap.life/

echo "✅ Deployment complete!"
echo "🌐 Visit: https://nocap.life"
```

```bash
chmod +x deploy.sh
./deploy.sh
```

---

## Step 13: Monitoring & Maintenance

### 13.1 Monitor Nginx Logs

```bash
# View access logs (real-time)
sudo tail -f /var/log/nginx/nocap.life.access.log

# View error logs (real-time)
sudo tail -f /var/log/nginx/nocap.life.error.log

# View last 100 errors
sudo tail -100 /var/log/nginx/nocap.life.error.log

# Search for specific errors
sudo grep "500" /var/log/nginx/nocap.life.access.log
sudo grep "404" /var/log/nginx/nocap.life.access.log | tail -20
```

### 13.2 Monitor Server Resources

```bash
# Real-time system monitor
htop

# Disk usage
df -h

# Memory usage
free -h

# Nginx status
sudo systemctl status nginx
```

### 13.3 Set Up Log Rotation

Nginx log rotation is usually configured automatically. Verify:

```bash
cat /etc/logrotate.d/nginx
```

If not present, create it:

```bash
sudo nano /etc/logrotate.d/nginx
```

```
/var/log/nginx/*.log {
    daily
    missingok
    rotate 14
    compress
    delaycompress
    notifempty
    create 0640 www-data adm
    sharedscripts
    postrotate
        [ -f /var/run/nginx.pid ] && kill -USR1 `cat /var/run/nginx.pid`
    endscript
}
```

### 13.4 Set Up Uptime Monitoring (Free)

Monitor your site's uptime with free services:

- **UptimeRobot**: https://uptimerobot.com (free, 5-min checks)
- **Freshping**: https://www.freshworks.com/website-monitoring/
- **StatusCake**: https://www.statuscake.com

Configure to monitor:
- `https://nocap.life` — HTTP(S) check
- Alert via email/Telegram/Slack when down

### 13.5 SSL Certificate Renewal

Certbot handles this automatically, but verify the cron job exists:

```bash
# Check Certbot timer
sudo systemctl status certbot.timer

# Or check crontab
sudo crontab -l | grep certbot

# Manual renewal test
sudo certbot renew --dry-run
```

### 13.6 Server Updates

```bash
# Update packages regularly
sudo apt update && sudo apt upgrade -y

# Reboot if kernel was updated
sudo reboot
```

### 13.7 Backup Strategy

```bash
# Create a backup script
sudo nano /usr/local/bin/backup-nocap.sh
```

```bash
#!/bin/bash
BACKUP_DIR="/var/backups/nocap"
DATE=$(date +%Y%m%d_%H%M%S)

mkdir -p $BACKUP_DIR

# Backup web files
tar -czf $BACKUP_DIR/nocap-web-$DATE.tar.gz /var/www/nocap.life/

# Backup Nginx config
cp /etc/nginx/sites-available/nocap.life $BACKUP_DIR/nginx-config-$DATE.conf

# Keep only last 7 backups
ls -t $BACKUP_DIR/nocap-web-*.tar.gz | tail -n +8 | xargs -r rm

echo "Backup completed: $DATE"
```

```bash
sudo chmod +x /usr/local/bin/backup-nocap.sh

# Add to crontab (daily at 2 AM)
sudo crontab -e
# Add this line:
# 0 2 * * * /usr/local/bin/backup-nocap.sh >> /var/log/nocap-backup.log 2>&1
```

---

## Step 14: Troubleshooting

### Common Issues & Solutions

| # | Issue | Cause | Solution |
|---|-------|-------|----------|
| 1 | **"This site can't be reached"** | DNS not propagated | Wait 1-48 hours; verify with `dig nocap.life` |
| 2 | **Nginx welcome page shows** | Wrong document root or site not enabled | Check `root` path in Nginx config; verify symlink in `sites-enabled` |
| 3 | **404 on page refresh** | SPA routing not configured | Ensure `try_files $uri $uri/ /index.html;` in Nginx config |
| 4 | **"502 Bad Gateway"** | Nginx misconfiguration | Check `sudo nginx -t` and `sudo tail -f /var/log/nginx/error.log` |
| 5 | **SSL certificate error** | Certbot failed or cert expired | Run `sudo certbot --nginx -d nocap.life -d www.nocap.life` again |
| 6 | **Mixed content warnings** | HTTP resources on HTTPS page | Check browser console; update any hardcoded HTTP URLs |
| 7 | **CORS errors** | Supabase not configured for domain | Add `https://nocap.life` to Supabase redirect URLs |
| 8 | **Blank white page** | JavaScript error | Check browser console (F12) for errors |
| 9 | **"Permission denied"** | File ownership issue | Run `sudo chown -R deploy:deploy /var/www/nocap.life` |
| 10 | **Slow loading** | No compression or caching | Verify gzip and caching rules in Nginx config |

### Debug Commands

```bash
# Check if Nginx is running
sudo systemctl status nginx

# Test Nginx configuration
sudo nginx -t

# Reload Nginx (after config changes)
sudo systemctl reload nginx

# Restart Nginx (if reload doesn't work)
sudo systemctl restart nginx

# Check what's listening on port 80/443
sudo ss -tlnp | grep -E ':80|:443'

# Check disk space
df -h

# Check memory
free -h

# Check Nginx error log
sudo tail -50 /var/log/nginx/nocap.life.error.log

# Check if files exist
ls -la /var/www/nocap.life/
ls -la /var/www/nocap.life/index.html

# Test locally on the server
curl -I http://localhost
curl -I http://localhost/manifest.json

# Check DNS from server
dig nocap.life A +short
host nocap.life

# Check SSL certificate details
echo | openssl s_client -servername nocap.life -connect nocap.life:443 2>/dev/null | openssl x509 -noout -dates

# Check firewall rules
sudo ufw status verbose
```

### Certbot Troubleshooting

```bash
# If Certbot fails with "Could not connect"
# 1. Ensure DNS points to your server
dig nocap.life A +short

# 2. Ensure port 80 is open
sudo ufw status | grep 80

# 3. Ensure Nginx is serving on port 80
curl -I http://nocap.life

# 4. Try standalone mode (stop Nginx first)
sudo systemctl stop nginx
sudo certbot certonly --standalone -d nocap.life -d www.nocap.life
sudo systemctl start nginx

# 5. Check Certbot logs
sudo cat /var/log/letsencrypt/letsencrypt.log
```

---

## Step 15: Complete Deployment Checklist

Use this checklist to ensure everything is properly configured:

### Server Setup
- [ ] VPS provisioned with Ubuntu 22.04/24.04 LTS
- [ ] Non-root user created with sudo access
- [ ] SSH key authentication configured
- [ ] Root login disabled
- [ ] Password authentication disabled
- [ ] UFW firewall enabled (ports 22, 80, 443)
- [ ] Automatic security updates enabled

### Software
- [ ] Nginx installed and running
- [ ] Certbot installed
- [ ] Node.js installed (if building on server)

### DNS
- [ ] A record: `@` → VPS IP address
- [ ] A/CNAME record: `www` → VPS IP / `nocap.life`
- [ ] DNS propagation verified via `dig` or dnschecker.org

### Application
- [ ] `npx expo export --platform web --clear` builds without errors
- [ ] All files from `dist/` uploaded to `/var/www/nocap.life/`
- [ ] `index.html` exists at document root
- [ ] `.well-known/` directory uploaded
- [ ] `manifest.json` accessible
- [ ] `robots.txt` accessible
- [ ] `sitemap.xml` accessible

### Nginx
- [ ] Server block created at `/etc/nginx/sites-available/nocap.life`
- [ ] Symlink created in `/etc/nginx/sites-enabled/`
- [ ] `nginx -t` passes without errors
- [ ] SPA routing configured (`try_files $uri $uri/ /index.html`)
- [ ] Gzip compression enabled
- [ ] Browser caching configured
- [ ] Security headers added

### SSL/HTTPS
- [ ] Let's Encrypt certificate obtained via Certbot
- [ ] HTTPS works: `https://nocap.life` returns 200
- [ ] HTTP redirects to HTTPS
- [ ] `www` redirects to non-www
- [ ] Auto-renewal configured: `certbot renew --dry-run` succeeds
- [ ] SSL Labs grade: A or A+

### Supabase
- [ ] Site URL set to `https://nocap.life`
- [ ] Redirect URLs include `https://nocap.life/**`
- [ ] No CORS errors in browser console

### SEO
- [ ] Google Search Console property added
- [ ] Sitemap submitted to Google Search Console
- [ ] Open Graph meta tags verified (metatags.io)

### Monitoring
- [ ] Uptime monitoring configured (UptimeRobot, etc.)
- [ ] Log rotation configured
- [ ] Backup script created and scheduled

### CI/CD (Optional)
- [ ] GitHub Actions workflow created
- [ ] GitHub Secrets configured (VPS_HOST, VPS_USER, VPS_SSH_KEY)
- [ ] Test push triggers successful deployment

---

## Quick Reference Card

### SSH Access
```bash
ssh deploy@YOUR_SERVER_IP
```

### Deploy Update
```bash
# Local: Build
npm run build

# Local: Upload
rsync -avz --delete dist/ deploy@YOUR_SERVER_IP:/var/www/nocap.life/
```

### Server Management
```bash
sudo systemctl status nginx      # Check Nginx status
sudo systemctl reload nginx      # Reload config
sudo systemctl restart nginx     # Restart Nginx
sudo nginx -t                    # Test config
sudo certbot renew --dry-run     # Test SSL renewal
sudo tail -f /var/log/nginx/nocap.life.error.log  # View errors
```

### Key File Locations
```
/var/www/nocap.life/                          # Web root (your app files)
/etc/nginx/sites-available/nocap.life         # Nginx config
/etc/nginx/sites-enabled/nocap.life           # Nginx enabled symlink
/etc/letsencrypt/live/nocap.life/             # SSL certificates
/var/log/nginx/nocap.life.access.log          # Access logs
/var/log/nginx/nocap.life.error.log           # Error logs
```

### Key URLs
| Resource | URL |
|----------|-----|
| Homepage | https://nocap.life |
| Login | https://nocap.life/auth/login |
| Register | https://nocap.life/auth/register |
| Merchant Register | https://nocap.life/auth/merchant-register |
| PWA Manifest | https://nocap.life/manifest.json |
| Robots.txt | https://nocap.life/robots.txt |
| Sitemap | https://nocap.life/sitemap.xml |
| iOS Deep Links | https://nocap.life/.well-known/apple-app-site-association |
| Android Deep Links | https://nocap.life/.well-known/assetlinks.json |
| SSL Test | https://www.ssllabs.com/ssltest/analyze.html?d=nocap.life |
| PageSpeed | https://pagespeed.web.dev/analysis?url=https://nocap.life |

---

## Support

For issues with this deployment guide:
- **Email**: support@nocap.life
- **Documentation**: See [CUSTOM_DOMAIN_SETUP.md](./CUSTOM_DOMAIN_SETUP.md) for additional configuration details
- **Supabase Setup**: See [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) for backend/edge function deployment
