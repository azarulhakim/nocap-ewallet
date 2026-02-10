#!/bin/sh
# ============================================================
# Nocap E-Wallet — Docker Entrypoint Script
#
# This script runs before Nginx starts and handles:
# 1. Environment variable substitution in Nginx config
# 2. SSL certificate directory creation
# 3. Startup verification
# ============================================================

set -e

echo "============================================"
echo "  Nocap E-Wallet — Starting Container"
echo "============================================"
echo ""

# --------------------------------------------------------
# 1. Environment Variable Substitution
# --------------------------------------------------------
# Replace domain placeholder in Nginx config if DOMAIN env var is set
if [ -n "$DOMAIN" ]; then
    echo "[config] Setting domain to: $DOMAIN"
    sed -i "s/nocap\.life/$DOMAIN/g" /etc/nginx/conf.d/default.conf
fi

# --------------------------------------------------------
# 2. Create Required Directories
# --------------------------------------------------------
echo "[init] Creating required directories..."
mkdir -p /var/www/certbot
mkdir -p /var/cache/nginx
mkdir -p /var/log/nginx

# --------------------------------------------------------
# 3. Verify Application Files
# --------------------------------------------------------
echo "[verify] Checking application files..."

if [ -f /usr/share/nginx/html/index.html ]; then
    echo "  [OK] index.html found"
else
    echo "  [WARN] index.html NOT found — app may not load"
fi

if [ -f /usr/share/nginx/html/manifest.json ]; then
    echo "  [OK] manifest.json found"
else
    echo "  [WARN] manifest.json NOT found"
fi

if [ -d /usr/share/nginx/html/.well-known ]; then
    echo "  [OK] .well-known/ directory found"
else
    echo "  [WARN] .well-known/ directory NOT found"
fi

if [ -f /usr/share/nginx/html/robots.txt ]; then
    echo "  [OK] robots.txt found"
else
    echo "  [WARN] robots.txt NOT found"
fi

if [ -f /usr/share/nginx/html/sitemap.xml ]; then
    echo "  [OK] sitemap.xml found"
else
    echo "  [WARN] sitemap.xml NOT found"
fi

# --------------------------------------------------------
# 4. Test Nginx Configuration
# --------------------------------------------------------
echo ""
echo "[nginx] Testing configuration..."
nginx -t 2>&1

# --------------------------------------------------------
# 5. Display Startup Info
# --------------------------------------------------------
echo ""
echo "============================================"
echo "  Container Ready"
echo "--------------------------------------------"
echo "  Domain:  ${DOMAIN:-nocap.life}"
echo "  Port:    80 (HTTP), 443 (HTTPS)"
echo "  Health:  http://localhost/health"
echo "  Root:    /usr/share/nginx/html"
echo "============================================"
echo ""

# --------------------------------------------------------
# 6. Execute CMD (start Nginx)
# --------------------------------------------------------
exec "$@"
