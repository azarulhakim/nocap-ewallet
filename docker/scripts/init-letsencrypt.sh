#!/bin/bash
# ============================================================
# Nocap E-Wallet — Let's Encrypt SSL Initialization Script
#
# This script obtains the initial SSL certificate from
# Let's Encrypt. Run this ONCE after first deployment.
#
# Usage:
#   chmod +x docker/scripts/init-letsencrypt.sh
#   ./docker/scripts/init-letsencrypt.sh
#
# Prerequisites:
#   - Docker and Docker Compose installed
#   - DNS A record pointing to this server
#   - Ports 80 and 443 open
# ============================================================

set -e

# --------------------------------------------------------
# Configuration
# --------------------------------------------------------
DOMAIN="${DOMAIN:-nocap.life}"
EMAIL="${EMAIL:-admin@nocap.life}"
STAGING="${STAGING:-0}"  # Set to 1 for testing (avoids rate limits)
RSA_KEY_SIZE=4096

# Compose file paths
COMPOSE_FILE="docker-compose.yml"

echo "============================================"
echo "  Let's Encrypt SSL Initialization"
echo "============================================"
echo ""
echo "  Domain:  $DOMAIN"
echo "  Email:   $EMAIL"
echo "  Staging: $( [ "$STAGING" = "1" ] && echo "YES (test mode)" || echo "NO (production)" )"
echo ""

# --------------------------------------------------------
# 1. Check Prerequisites
# --------------------------------------------------------
echo "[1/7] Checking prerequisites..."

if ! command -v docker &> /dev/null; then
    echo "ERROR: Docker is not installed. Please install Docker first."
    exit 1
fi

if ! command -v docker compose &> /dev/null && ! command -v docker-compose &> /dev/null; then
    echo "ERROR: Docker Compose is not installed."
    exit 1
fi

# Determine compose command
if command -v docker compose &> /dev/null; then
    COMPOSE_CMD="docker compose"
else
    COMPOSE_CMD="docker-compose"
fi

echo "  Docker: $(docker --version)"
echo "  Compose: $($COMPOSE_CMD version 2>/dev/null || echo 'available')"
echo ""

# --------------------------------------------------------
# 2. Verify DNS
# --------------------------------------------------------
echo "[2/7] Verifying DNS for $DOMAIN..."

SERVER_IP=$(curl -s ifconfig.me 2>/dev/null || curl -s icanhazip.com 2>/dev/null || echo "unknown")
DNS_IP=$(dig +short $DOMAIN A 2>/dev/null || nslookup $DOMAIN 2>/dev/null | grep -A1 "Name:" | grep "Address:" | awk '{print $2}' || echo "unknown")

echo "  Server IP: $SERVER_IP"
echo "  DNS resolves to: $DNS_IP"

if [ "$SERVER_IP" != "$DNS_IP" ] && [ "$DNS_IP" != "unknown" ]; then
    echo ""
    echo "  WARNING: DNS does not point to this server!"
    echo "  DNS IP ($DNS_IP) != Server IP ($SERVER_IP)"
    echo ""
    read -p "  Continue anyway? (y/N): " CONTINUE
    if [ "$CONTINUE" != "y" ] && [ "$CONTINUE" != "Y" ]; then
        echo "Aborted."
        exit 1
    fi
fi
echo ""

# --------------------------------------------------------
# 3. Create dummy certificate (for initial Nginx startup)
# --------------------------------------------------------
echo "[3/7] Creating temporary self-signed certificate..."

CERT_PATH="./docker/certbot/conf/live/$DOMAIN"
mkdir -p "$CERT_PATH"

if [ ! -f "$CERT_PATH/fullchain.pem" ]; then
    openssl req -x509 -nodes -newkey rsa:2048 \
        -days 1 \
        -keyout "$CERT_PATH/privkey.pem" \
        -out "$CERT_PATH/fullchain.pem" \
        -subj "/CN=$DOMAIN" \
        2>/dev/null
    echo "  Temporary certificate created"
else
    echo "  Certificate already exists, skipping"
fi
echo ""

# --------------------------------------------------------
# 4. Download recommended TLS parameters
# --------------------------------------------------------
echo "[4/7] Downloading recommended TLS parameters..."

TLS_PARAMS_PATH="./docker/certbot/conf/options-ssl-nginx.conf"
DH_PARAMS_PATH="./docker/certbot/conf/ssl-dhparams.pem"

if [ ! -f "$TLS_PARAMS_PATH" ]; then
    mkdir -p "$(dirname $TLS_PARAMS_PATH)"
    curl -s https://raw.githubusercontent.com/certbot/certbot/master/certbot-nginx/certbot_nginx/_internal/tls_configs/options-ssl-nginx.conf > "$TLS_PARAMS_PATH"
    echo "  TLS parameters downloaded"
else
    echo "  TLS parameters already exist"
fi

if [ ! -f "$DH_PARAMS_PATH" ]; then
    curl -s https://raw.githubusercontent.com/certbot/certbot/master/certbot/certbot/ssl-dhparams.pem > "$DH_PARAMS_PATH"
    echo "  DH parameters downloaded"
else
    echo "  DH parameters already exist"
fi
echo ""

# --------------------------------------------------------
# 5. Start Nginx
# --------------------------------------------------------
echo "[5/7] Starting Nginx container..."
$COMPOSE_CMD -f $COMPOSE_FILE up -d web
echo "  Waiting for Nginx to be healthy..."
sleep 10

# Verify Nginx is running
if curl -s -o /dev/null -w "%{http_code}" http://localhost | grep -q "200\|301\|302"; then
    echo "  Nginx is running"
else
    echo "  WARNING: Nginx may not be responding correctly"
fi
echo ""

# --------------------------------------------------------
# 6. Request real certificate from Let's Encrypt
# --------------------------------------------------------
echo "[6/7] Requesting SSL certificate from Let's Encrypt..."

# Remove dummy certificate
rm -rf "$CERT_PATH"

# Build Certbot arguments
CERTBOT_ARGS="certonly --webroot -w /var/www/certbot"
CERTBOT_ARGS="$CERTBOT_ARGS --email $EMAIL"
CERTBOT_ARGS="$CERTBOT_ARGS --agree-tos --no-eff-email"
CERTBOT_ARGS="$CERTBOT_ARGS --rsa-key-size $RSA_KEY_SIZE"
CERTBOT_ARGS="$CERTBOT_ARGS -d $DOMAIN -d www.$DOMAIN"
CERTBOT_ARGS="$CERTBOT_ARGS --force-renewal"

# Use staging server for testing
if [ "$STAGING" = "1" ]; then
    CERTBOT_ARGS="$CERTBOT_ARGS --staging"
    echo "  Using Let's Encrypt STAGING server (test mode)"
fi

# Run Certbot
$COMPOSE_CMD -f $COMPOSE_FILE run --rm certbot $CERTBOT_ARGS

echo ""

# --------------------------------------------------------
# 7. Reload Nginx with real certificate
# --------------------------------------------------------
echo "[7/7] Reloading Nginx with SSL certificate..."
$COMPOSE_CMD -f $COMPOSE_FILE exec web nginx -s reload 2>/dev/null || \
    $COMPOSE_CMD -f $COMPOSE_FILE restart web

echo ""
echo "============================================"
echo "  SSL Certificate Installed Successfully!"
echo "============================================"
echo ""
echo "  Your site is now available at:"
echo "    https://$DOMAIN"
echo "    https://www.$DOMAIN"
echo ""
echo "  Certificate auto-renewal is handled by"
echo "  the Certbot container (every 12 hours)."
echo ""
echo "  To verify SSL:"
echo "    curl -I https://$DOMAIN"
echo "    https://www.ssllabs.com/ssltest/analyze.html?d=$DOMAIN"
echo ""
echo "  To start all services:"
echo "    $COMPOSE_CMD -f $COMPOSE_FILE up -d"
echo ""
echo "============================================"
