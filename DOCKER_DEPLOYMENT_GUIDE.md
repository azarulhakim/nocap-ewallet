# Docker Deployment Guide — nocap.life

A complete step-by-step guide to deploy the **Nocap E-Wallet** application using Docker on any VPS or cloud server. This approach packages the entire application into a portable container with automatic SSL certificate management.

> **Other deployment guides:**
> - [VPS Deployment Guide](./VPS_DEPLOYMENT_GUIDE.md) — Manual Nginx setup on VPS
> - [Custom Domain Setup](./CUSTOM_DOMAIN_SETUP.md) — General domain configuration
> - [Quick Deploy](./QUICK_DEPLOY.md) — Quick reference

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Prerequisites](#prerequisites)
3. [File Structure](#file-structure)
4. [Step 1: Provision a VPS](#step-1-provision-a-vps)
5. [Step 2: Install Docker](#step-2-install-docker)
6. [Step 3: Configure DNS](#step-3-configure-dns)
7. [Step 4: Clone the Repository](#step-4-clone-the-repository)
8. [Step 5: Configure Environment](#step-5-configure-environment)
9. [Step 6: Build and Start Containers](#step-6-build-and-start-containers)
10. [Step 7: Initialize SSL Certificates](#step-7-initialize-ssl-certificates)
11. [Step 8: Enable SSL in Nginx](#step-8-enable-ssl-in-nginx)
12. [Step 9: Deploy to Production](#step-9-deploy-to-production)
13. [Step 10: Verify Deployment](#step-10-verify-deployment)
14. [Container Management](#container-management)
15. [CI/CD with Docker](#cicd-with-docker)
16. [Monitoring and Logs](#monitoring-and-logs)
17. [Backup and Restore](#backup-and-restore)
18. [Scaling](#scaling)
19. [Troubleshooting](#troubleshooting)
20. [Security Hardening](#security-hardening)
21. [Complete Checklist](#complete-checklist)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                        VPS Server                           │
│                                                             │
│  ┌─────────────────── Docker Network ──────────────────┐   │
│  │                                                      │   │
│  │  ┌──────────────┐         ┌──────────────────────┐  │   │
│  │  │   Certbot    │         │    Nginx Container    │  │   │
│  │  │  Container   │◄───────►│                       │  │   │
│  │  │              │  certs  │  ┌──────────────────┐ │  │   │
│  │  │ Auto-renew   │  volume │  │   Expo Web SPA   │ │  │   │
│  │  │ every 12h    │         │  │   (Static HTML/  │ │  │   │
│  │  └──────────────┘         │  │    JS/CSS)       │ │  │   │
│  │                           │  └──────────────────┘ │  │   │
│  │                           │                       │  │   │
│  │                           │  :80 ──► HTTP         │  │   │
│  │                           │  :443 ─► HTTPS        │  │   │
│  │                           └──────────────────────┘  │   │
│  │                                    │                 │   │
│  └────────────────────────────────────│─────────────────┘   │
│                                       │                     │
│  ┌────────────────────────────────────│─────────────────┐   │
│  │  Volumes:                          │                 │   │
│  │  • certbot-conf  (SSL certs)       │                 │   │
│  │  • certbot-www   (ACME challenge)  │                 │   │
│  │  • nginx-logs    (access/error)    │                 │   │
│  └────────────────────────────────────│─────────────────┘   │
│                                       │                     │
│                                       ▼                     │
│                              ┌──────────────┐               │
│                              │   Internet   │               │
│                              │  :80 / :443  │               │
│                              └──────────────┘               │
│                                       │                     │
│                                       ▼                     │
│                              ┌──────────────┐               │
│                              │   Supabase   │               │
│                              │  (External   │               │
│                              │   Backend)   │               │
│                              └──────────────┘               │
└─────────────────────────────────────────────────────────────┘
```

### Why Docker?

| Benefit | Description |
|---------|-------------|
| **Portability** | Same container runs on any server (DigitalOcean, AWS, Hetzner, etc.) |
| **Reproducibility** | Identical environment every time — no "works on my machine" issues |
| **Easy rollback** | Revert to previous image tag instantly |
| **Isolation** | Application is sandboxed from the host system |
| **Auto-SSL** | Certbot container handles certificate renewal automatically |
| **One-command deploy** | `docker compose up -d` starts everything |
| **Resource control** | CPU and memory limits prevent runaway processes |

---

## Prerequisites

### On Your Local Machine
- Git installed
- Docker Desktop (optional, for local testing)

### On Your VPS
- Ubuntu 22.04 or 24.04 LTS (recommended)
- Minimum: 1 vCPU, 1 GB RAM, 20 GB SSD
- Root or sudo access
- Ports 80 and 443 open

### Domain
- `nocap.life` registered and DNS configured (see [Step 3](#step-3-configure-dns))

---

## File Structure

```
project-root/
├── Dockerfile                          # Multi-stage build (Node → Nginx)
├── .dockerignore                       # Files excluded from Docker build
├── docker-compose.yml                  # Base compose (Nginx + Certbot)
├── docker-compose.prod.yml             # Production overrides (limits, security)
├── docker/
│   ├── nginx/
│   │   ├── nginx.conf                  # Main Nginx configuration
│   │   └── default.conf                # Server block (SPA routing, caching)
│   └── scripts/
│       ├── docker-entrypoint.sh        # Container startup script
│       └── init-letsencrypt.sh         # First-time SSL setup
├── app/                                # Expo application source
├── public/                             # Static public files
└── package.json                        # Node.js dependencies
```

---

## Step 1: Provision a VPS

### Recommended Providers

| Provider | Starting Price | Docker Support |
|----------|---------------|----------------|
| **DigitalOcean** | $6/mo | 1-click Docker droplet |
| **Hetzner** | €4.51/mo | Cloud-init support |
| **Vultr** | $6/mo | Docker marketplace app |
| **Linode** | $5/mo | StackScripts |
| **AWS Lightsail** | $5/mo | Container service available |

### Minimum Requirements for Docker

| Resource | Minimum | Recommended |
|----------|---------|-------------|
| **CPU** | 1 vCPU | 2 vCPU |
| **RAM** | 1 GB | 2 GB |
| **Storage** | 20 GB SSD | 40 GB SSD |
| **OS** | Ubuntu 22.04 LTS | Ubuntu 24.04 LTS |

> **Note:** Docker requires more RAM than bare Nginx due to the container overhead. 1 GB is the minimum; 2 GB is recommended for comfortable builds.

### Initial Server Setup

```bash
# SSH into your new VPS
ssh root@YOUR_SERVER_IP

# Update system
apt update && apt upgrade -y

# Create deploy user
adduser deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy

# Configure firewall
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable

# Switch to deploy user
su - deploy
```

---

## Step 2: Install Docker

### Option A: Quick Install (Recommended)

```bash
# Install Docker using the official convenience script
curl -fsSL https://get.docker.com | sudo sh

# Add your user to the docker group (no sudo needed for docker commands)
sudo usermod -aG docker $USER

# Apply group changes (log out and back in, or run:)
newgrp docker

# Verify installation
docker --version
docker compose version
```

### Option B: Manual Install (Ubuntu)

```bash
# Remove old versions
sudo apt remove docker docker-engine docker.io containerd runc 2>/dev/null

# Install prerequisites
sudo apt update
sudo apt install -y ca-certificates curl gnupg lsb-release

# Add Docker's official GPG key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

# Add Docker repository
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# Install Docker Engine
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Add user to docker group
sudo usermod -aG docker $USER
newgrp docker

# Verify
docker run hello-world
```

### Verify Docker Installation

```bash
docker --version          # Docker version 27.x.x
docker compose version    # Docker Compose version v2.x.x
docker run hello-world    # Should print "Hello from Docker!"
```

---

## Step 3: Configure DNS

Before deploying, point your domain to the VPS:

| Type | Name | Value | TTL |
|------|------|-------|-----|
| **A** | `@` | `YOUR_SERVER_IP` | 300 |
| **A** | `www` | `YOUR_SERVER_IP` | 300 |

### Verify DNS Propagation

```bash
# From your local machine or VPS
dig nocap.life A +short
# Should return: YOUR_SERVER_IP

dig www.nocap.life A +short
# Should return: YOUR_SERVER_IP
```

> **Important:** Wait for DNS to propagate before proceeding to SSL setup (Step 7). You can check at https://dnschecker.org/#A/nocap.life

---

## Step 4: Clone the Repository

```bash
# SSH into your VPS as the deploy user
ssh deploy@YOUR_SERVER_IP

# Clone the repository
cd ~
git clone https://github.com/YOUR_USERNAME/nocap-ewallet.git
cd nocap-ewallet
```

---

## Step 5: Configure Environment

### Create Environment File

```bash
# Create .env file for Docker Compose
cat > .env << 'EOF'
# ============================================
# Nocap E-Wallet — Docker Environment
# ============================================

# Domain (used by Nginx and Certbot)
DOMAIN=nocap.life

# Timezone
TZ=Asia/Kuala_Lumpur

# Let's Encrypt email (for SSL certificate notifications)
EMAIL=admin@nocap.life

# Set to 1 for testing (uses Let's Encrypt staging server)
STAGING=0

# Watchtower (optional auto-update)
WATCHTOWER_MONITOR_ONLY=false
EOF
```

### Environment Variables Reference

| Variable | Default | Description |
|----------|---------|-------------|
| `DOMAIN` | `nocap.life` | Primary domain for the application |
| `TZ` | `UTC` | Container timezone |
| `EMAIL` | `admin@nocap.life` | Email for Let's Encrypt notifications |
| `STAGING` | `0` | Use Let's Encrypt staging server (`1` = yes) |
| `WATCHTOWER_MONITOR_ONLY` | `false` | Only monitor, don't auto-update (`true` = monitor only) |

---

## Step 6: Build and Start Containers

### Development / First Run (HTTP only)

Start with HTTP first to verify the application works:

```bash
# Build and start containers
docker compose up -d --build

# Watch the build progress
docker compose logs -f web
```

### Verify HTTP Access

```bash
# Test locally on the server
curl -I http://localhost
# Expected: HTTP/1.1 200 OK

# Test health endpoint
curl http://localhost/health
# Expected: OK

# Test from external (use your domain or IP)
curl -I http://nocap.life
# Expected: HTTP/1.1 200 OK
```

### Check Container Status

```bash
docker compose ps
```

Expected output:
```
NAME            IMAGE              COMMAND                  SERVICE   STATUS          PORTS
nocap-web       nocap-ewallet-web  "/docker-entrypoint.…"  web       Up (healthy)    0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp
nocap-certbot   certbot/certbot    "/bin/sh -c 'trap ex…"  certbot   Up              
```

---

## Step 7: Initialize SSL Certificates

### Option A: Automated Script (Recommended)

```bash
# Make the script executable
chmod +x docker/scripts/init-letsencrypt.sh

# Run the SSL initialization script
# Set environment variables first
export DOMAIN=nocap.life
export EMAIL=admin@nocap.life
export STAGING=0  # Set to 1 for testing first!

./docker/scripts/init-letsencrypt.sh
```

> **Tip:** Run with `STAGING=1` first to test. Let's Encrypt has rate limits (5 certificates per domain per week). Once verified, run again with `STAGING=0`.

### Option B: Manual SSL Setup

```bash
# 1. Ensure Nginx is running on port 80
docker compose up -d web

# 2. Request certificate using Certbot container
docker compose run --rm certbot certonly \
    --webroot \
    -w /var/www/certbot \
    --email admin@nocap.life \
    --agree-tos \
    --no-eff-email \
    -d nocap.life \
    -d www.nocap.life

# 3. Verify certificate was created
docker compose exec web ls -la /etc/letsencrypt/live/nocap.life/

# 4. Restart Nginx to load the certificate
docker compose restart web
```

### Verify SSL Certificate

```bash
# Check certificate details
docker compose run --rm certbot certificates

# Test HTTPS
curl -I https://nocap.life
# Expected: HTTP/2 200
```

---

## Step 8: Enable SSL in Nginx

After obtaining the SSL certificate, update the Nginx configuration to serve HTTPS.

### Update `docker/nginx/default.conf`

Replace the existing server block or add an SSL server block:

```bash
# Edit the Nginx config on the server
nano docker/nginx/default.conf
```

Add this **above** the existing server block:

```nginx
# Redirect HTTP to HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name nocap.life www.nocap.life;

    # Let's Encrypt challenge
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    # Redirect all other traffic to HTTPS
    location / {
        return 301 https://nocap.life$request_uri;
    }
}

# Redirect www to non-www (HTTPS)
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name www.nocap.life;

    ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    return 301 https://nocap.life$request_uri;
}
```

Then update the **main server block** to listen on 443 with SSL:

```nginx
# Main server block
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name nocap.life;

    # SSL certificates
    ssl_certificate /etc/letsencrypt/live/nocap.life/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nocap.life/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    root /usr/share/nginx/html;
    index index.html;

    # ... (keep all existing location blocks, security headers, etc.)
}
```

### Rebuild and Restart

```bash
docker compose up -d --build
```

---

## Step 9: Deploy to Production

### Using Production Overrides

The `docker-compose.prod.yml` adds production-grade settings:

```bash
# Build and deploy with production settings
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

### What Production Mode Adds

| Feature | Description |
|---------|-------------|
| **Resource Limits** | CPU: 1 core, Memory: 256 MB max |
| **Read-Only Filesystem** | Container filesystem is read-only (security) |
| **No New Privileges** | Prevents privilege escalation |
| **Enhanced Health Checks** | 15s interval, 5 retries |
| **Extended Logging** | 20 MB max per file, 10 files retained |
| **Watchtower** | Optional auto-update monitoring |
| **Always Restart** | Containers restart on failure or reboot |

### Enable Watchtower (Optional)

Watchtower automatically updates containers when new images are available:

```bash
# Start with Watchtower monitoring profile
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile monitoring up -d
```

### Create a Deploy Alias

Add to `~/.bashrc` for convenience:

```bash
# Add deploy aliases
echo '
# Nocap deployment aliases
alias nocap-deploy="cd ~/nocap-ewallet && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build"
alias nocap-logs="cd ~/nocap-ewallet && docker compose logs -f"
alias nocap-status="cd ~/nocap-ewallet && docker compose ps"
alias nocap-restart="cd ~/nocap-ewallet && docker compose restart"
alias nocap-stop="cd ~/nocap-ewallet && docker compose down"
' >> ~/.bashrc

source ~/.bashrc
```

---

## Step 10: Verify Deployment

### Automated Verification

```bash
#!/bin/bash
echo "========================================="
echo "  Nocap Docker Deployment Verification"
echo "========================================="

DOMAIN="${DOMAIN:-nocap.life}"

# Container status
echo ""
echo "1. Container Status:"
docker compose ps --format "table {{.Name}}\t{{.Status}}\t{{.Ports}}"

# Health check
echo ""
echo "2. Health Check:"
HEALTH=$(curl -s -o /dev/null -w "%{http_code}" http://localhost/health)
echo "   /health → HTTP $HEALTH"
[ "$HEALTH" = "200" ] && echo "   PASS" || echo "   FAIL"

# HTTPS
echo ""
echo "3. HTTPS:"
STATUS=$(curl -s -o /dev/null -w "%{http_code}" https://$DOMAIN 2>/dev/null)
echo "   https://$DOMAIN → HTTP $STATUS"
[ "$STATUS" = "200" ] && echo "   PASS" || echo "   FAIL (SSL may not be configured yet)"

# HTTP redirect
echo ""
echo "4. HTTP → HTTPS Redirect:"
REDIRECT=$(curl -s -o /dev/null -w "%{redirect_url}" http://$DOMAIN 2>/dev/null)
echo "   http://$DOMAIN → $REDIRECT"

# SPA routing
echo ""
echo "5. SPA Routing:"
SPA=$(curl -s -o /dev/null -w "%{http_code}" https://$DOMAIN/auth/login 2>/dev/null)
echo "   /auth/login → HTTP $SPA"
[ "$SPA" = "200" ] && echo "   PASS" || echo "   FAIL"

# Manifest
echo ""
echo "6. PWA Manifest:"
MANIFEST=$(curl -s https://$DOMAIN/manifest.json 2>/dev/null | head -c 80)
echo "   $MANIFEST..."

# Security headers
echo ""
echo "7. Security Headers:"
HEADERS=$(curl -sI https://$DOMAIN 2>/dev/null)
echo "$HEADERS" | grep -qi "strict-transport" && echo "   HSTS: present" || echo "   HSTS: missing"
echo "$HEADERS" | grep -qi "x-content-type" && echo "   X-Content-Type-Options: present" || echo "   X-Content-Type-Options: missing"
echo "$HEADERS" | grep -qi "x-frame-options" && echo "   X-Frame-Options: present" || echo "   X-Frame-Options: missing"

# Disk usage
echo ""
echo "8. Docker Disk Usage:"
docker system df --format "table {{.Type}}\t{{.Size}}\t{{.Reclaimable}}"

echo ""
echo "========================================="
```

### Browser Testing Checklist

| Test | URL | Expected |
|------|-----|----------|
| Homepage | `https://nocap.life` | App loads |
| HTTPS padlock | Address bar | Green padlock |
| HTTP redirect | `http://nocap.life` | Redirects to HTTPS |
| www redirect | `https://www.nocap.life` | Redirects to non-www |
| SPA routing | `https://nocap.life/auth/login` | Login page renders |
| Hard refresh | Ctrl+Shift+R on any route | Page still works |
| PWA manifest | DevTools → Application → Manifest | App info shows |
| Health check | `https://nocap.life/health` | Returns "OK" |

---

## Container Management

### Common Commands

```bash
# ─── Lifecycle ───────────────────────────────────
docker compose up -d                    # Start all services
docker compose up -d --build            # Rebuild and start
docker compose down                     # Stop and remove containers
docker compose restart                  # Restart all services
docker compose restart web              # Restart only Nginx

# ─── Status ──────────────────────────────────────
docker compose ps                       # List containers
docker compose ps -a                    # Include stopped containers
docker compose top                      # Running processes

# ─── Logs ────────────────────────────────────────
docker compose logs                     # All logs
docker compose logs -f                  # Follow logs (live)
docker compose logs -f web              # Follow Nginx logs only
docker compose logs --tail=100 web      # Last 100 lines
docker compose logs --since=1h          # Logs from last hour

# ─── Shell Access ────────────────────────────────
docker compose exec web sh              # Shell into Nginx container
docker compose exec web nginx -t        # Test Nginx config
docker compose exec web cat /etc/nginx/conf.d/default.conf

# ─── Updates ─────────────────────────────────────
docker compose pull                     # Pull latest base images
docker compose up -d --build --force-recreate  # Full rebuild

# ─── Cleanup ─────────────────────────────────────
docker system prune -f                  # Remove unused data
docker image prune -f                   # Remove unused images
docker volume prune -f                  # Remove unused volumes (CAREFUL!)
```

### Zero-Downtime Deployment

```bash
# Build new image without stopping current container
docker compose build web

# Recreate only the web container (brief downtime ~2 seconds)
docker compose up -d --no-deps --build web

# Verify new container is healthy
docker compose ps
```

### Rolling Back

```bash
# List available images
docker images | grep nocap

# Tag current image before deploying new version
docker tag nocap-ewallet-web:latest nocap-ewallet-web:backup-$(date +%Y%m%d)

# If new deployment fails, restore backup
docker tag nocap-ewallet-web:backup-20260210 nocap-ewallet-web:latest
docker compose up -d
```

---

## CI/CD with Docker

### GitHub Actions — Auto Deploy on Push

Create `.github/workflows/docker-deploy.yml`:

```yaml
name: Docker Deploy to VPS

on:
  push:
    branches: [main]

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write

    steps:
      # 1. Checkout code
      - name: Checkout
        uses: actions/checkout@v4

      # 2. Build Docker image
      - name: Build Docker image
        run: docker build -t nocap-web:${{ github.sha }} .

      # 3. Save and transfer image to VPS
      - name: Deploy to VPS
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.VPS_HOST }}
          username: ${{ secrets.VPS_USER }}
          key: ${{ secrets.VPS_SSH_KEY }}
          script: |
            cd ~/nocap-ewallet
            git pull origin main
            docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
            docker image prune -f
            echo "Deployment complete at $(date)"

      # 4. Verify deployment
      - name: Verify
        run: |
          sleep 15
          STATUS=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life)
          echo "Site status: HTTP $STATUS"
          [ "$STATUS" = "200" ] && echo "SUCCESS" || echo "WARNING: HTTP $STATUS"
```

### Required GitHub Secrets

| Secret | Value | Description |
|--------|-------|-------------|
| `VPS_HOST` | `167.71.XXX.XXX` | VPS IP address |
| `VPS_USER` | `deploy` | SSH username |
| `VPS_SSH_KEY` | `-----BEGIN OPENSSH...` | SSH private key |

### Simple Deploy Script (Alternative)

Create `deploy.sh` in the project root:

```bash
#!/bin/bash
set -e

SERVER="${VPS_HOST:-deploy@YOUR_SERVER_IP}"
PROJECT_DIR="~/nocap-ewallet"

echo "Deploying Nocap E-Wallet via Docker..."

# Push code to server
ssh $SERVER "cd $PROJECT_DIR && git pull origin main"

# Build and restart containers
ssh $SERVER "cd $PROJECT_DIR && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build"

# Clean up old images
ssh $SERVER "docker image prune -f"

# Verify
sleep 10
STATUS=$(curl -s -o /dev/null -w "%{http_code}" https://nocap.life)
echo "Deployment complete. Site status: HTTP $STATUS"
```

```bash
chmod +x deploy.sh
./deploy.sh
```

---

## Monitoring and Logs

### View Logs

```bash
# Nginx access logs
docker compose logs -f web 2>/dev/null | grep "GET\|POST"

# Nginx error logs
docker compose exec web tail -f /var/log/nginx/nocap.error.log

# Certbot logs
docker compose logs certbot

# All container logs since a specific time
docker compose logs --since="2026-02-10T00:00:00" web
```

### Resource Monitoring

```bash
# Real-time container stats
docker stats

# Output:
# CONTAINER     CPU %   MEM USAGE / LIMIT   MEM %   NET I/O       BLOCK I/O
# nocap-web     0.05%   15.2MiB / 256MiB    5.94%   1.2MB / 500kB 0B / 0B
# nocap-certbot 0.00%   8.1MiB / 64MiB      12.66%  0B / 0B       0B / 0B

# Disk usage by Docker
docker system df

# Detailed container inspection
docker inspect nocap-web --format '{{.State.Health.Status}}'
```

### Set Up External Monitoring

| Service | URL | Free Tier |
|---------|-----|-----------|
| **UptimeRobot** | https://uptimerobot.com | 50 monitors, 5-min checks |
| **Freshping** | https://freshworks.com/website-monitoring | 50 monitors |
| **Healthchecks.io** | https://healthchecks.io | 20 checks |

Monitor these endpoints:
- `https://nocap.life` — Main site
- `https://nocap.life/health` — Health check endpoint
- `https://nocap.life/manifest.json` — PWA manifest

---

## Backup and Restore

### Backup SSL Certificates

```bash
# Backup certificates
docker compose exec web tar -czf - /etc/letsencrypt > backup-certs-$(date +%Y%m%d).tar.gz

# Or copy from volume
docker run --rm -v nocap-certbot-conf:/certs -v $(pwd):/backup alpine \
    tar -czf /backup/certbot-backup-$(date +%Y%m%d).tar.gz /certs
```

### Backup Nginx Logs

```bash
# Copy logs from volume
docker run --rm -v nocap-nginx-logs:/logs -v $(pwd):/backup alpine \
    tar -czf /backup/nginx-logs-$(date +%Y%m%d).tar.gz /logs
```

### Restore Certificates

```bash
# Restore certificates to volume
docker run --rm -v nocap-certbot-conf:/certs -v $(pwd):/backup alpine \
    sh -c "cd / && tar -xzf /backup/certbot-backup-20260210.tar.gz"

# Restart Nginx to load restored certificates
docker compose restart web
```

### Automated Backup Script

```bash
#!/bin/bash
# Save as /usr/local/bin/backup-nocap-docker.sh
BACKUP_DIR="/var/backups/nocap"
DATE=$(date +%Y%m%d_%H%M%S)

mkdir -p $BACKUP_DIR

# Backup SSL certificates
docker run --rm -v nocap-certbot-conf:/certs -v $BACKUP_DIR:/backup alpine \
    tar -czf /backup/certs-$DATE.tar.gz /certs 2>/dev/null

# Backup application code
tar -czf $BACKUP_DIR/app-$DATE.tar.gz ~/nocap-ewallet/ \
    --exclude=node_modules --exclude=.git 2>/dev/null

# Keep only last 7 backups
ls -t $BACKUP_DIR/certs-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm
ls -t $BACKUP_DIR/app-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm

echo "Backup completed: $DATE"
```

```bash
sudo chmod +x /usr/local/bin/backup-nocap-docker.sh

# Add to crontab (daily at 3 AM)
(crontab -l 2>/dev/null; echo "0 3 * * * /usr/local/bin/backup-nocap-docker.sh >> /var/log/nocap-backup.log 2>&1") | crontab -
```

---

## Scaling

### Horizontal Scaling with Docker Compose

For high traffic, you can run multiple Nginx instances behind a load balancer:

```bash
# Scale to 3 Nginx instances
docker compose up -d --scale web=3
```

> **Note:** This requires an external load balancer (e.g., HAProxy, Traefik, or cloud load balancer) to distribute traffic across instances.

### Using Traefik as Load Balancer

For advanced setups, add Traefik to `docker-compose.prod.yml`:

```yaml
services:
  traefik:
    image: traefik:v3.0
    container_name: nocap-traefik
    command:
      - "--providers.docker=true"
      - "--entrypoints.web.address=:80"
      - "--entrypoints.websecure.address=:443"
      - "--certificatesresolvers.letsencrypt.acme.httpchallenge.entrypoint=web"
      - "--certificatesresolvers.letsencrypt.acme.email=admin@nocap.life"
      - "--certificatesresolvers.letsencrypt.acme.storage=/letsencrypt/acme.json"
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - traefik-certs:/letsencrypt
```

---

## Troubleshooting

### Common Issues

| # | Issue | Cause | Solution |
|---|-------|-------|----------|
| 1 | **Build fails: "npm ci" error** | Missing package-lock.json or node_modules issues | Run `npm install` locally first to generate lock file; ensure `.dockerignore` excludes `node_modules` |
| 2 | **Container exits immediately** | Nginx config error | Run `docker compose logs web` to see error; fix config and rebuild |
| 3 | **Port 80/443 already in use** | Another service (Apache, Nginx) on host | Stop host service: `sudo systemctl stop nginx apache2` |
| 4 | **SSL certificate fails** | DNS not propagated or port 80 blocked | Verify DNS: `dig nocap.life`; check firewall: `sudo ufw status` |
| 5 | **Health check failing** | App not built correctly | Shell in: `docker compose exec web ls /usr/share/nginx/html/` |
| 6 | **"Permission denied" errors** | File ownership issues | Check Dockerfile `chown` commands; rebuild image |
| 7 | **Container OOM killed** | Insufficient memory | Increase memory limit in `docker-compose.prod.yml` or upgrade VPS |
| 8 | **Certbot renewal fails** | Port 80 not accessible | Ensure HTTP server block exists with ACME challenge location |
| 9 | **Old content after rebuild** | Docker cache** | Build with `--no-cache`: `docker compose build --no-cache web` |
| 10 | **Cannot connect to Docker** | Docker not running or permission issue | Start Docker: `sudo systemctl start docker`; add user to group: `sudo usermod -aG docker $USER` |

### Debug Commands

```bash
# Check container status and health
docker compose ps
docker inspect nocap-web --format '{{json .State.Health}}'

# View container resource usage
docker stats --no-stream

# Shell into container for debugging
docker compose exec web sh

# Check Nginx config inside container
docker compose exec web nginx -t
docker compose exec web cat /etc/nginx/conf.d/default.conf

# Check if files exist in container
docker compose exec web ls -la /usr/share/nginx/html/
docker compose exec web ls -la /usr/share/nginx/html/.well-known/

# Check SSL certificate
docker compose exec web ls -la /etc/letsencrypt/live/nocap.life/

# Test from inside the container
docker compose exec web curl -I http://localhost
docker compose exec web curl http://localhost/health

# View Docker build cache
docker builder prune --all --dry-run

# Full rebuild (no cache)
docker compose build --no-cache
docker compose up -d
```

### Certbot Troubleshooting

```bash
# Check certificate status
docker compose run --rm certbot certificates

# Force renewal
docker compose run --rm certbot renew --force-renewal

# Test renewal (dry run)
docker compose run --rm certbot renew --dry-run

# Delete and re-request certificate
docker compose run --rm certbot delete --cert-name nocap.life
docker compose run --rm certbot certonly --webroot -w /var/www/certbot \
    --email admin@nocap.life --agree-tos --no-eff-email \
    -d nocap.life -d www.nocap.life
```

---

## Security Hardening

### Production Security Features

The `docker-compose.prod.yml` includes these security measures:

| Feature | Description |
|---------|-------------|
| **Read-only filesystem** | Container filesystem cannot be modified at runtime |
| **No new privileges** | Prevents privilege escalation inside container |
| **Resource limits** | CPU and memory caps prevent resource exhaustion |
| **tmpfs mounts** | Writable directories use temporary in-memory storage |
| **Non-root user** | Nginx runs as `nginx` user, not root |
| **Minimal base image** | Alpine-based image with minimal attack surface |

### Additional Hardening

```bash
# 1. Keep Docker updated
sudo apt update && sudo apt upgrade docker-ce -y

# 2. Enable Docker content trust (image signing)
export DOCKER_CONTENT_TRUST=1

# 3. Scan images for vulnerabilities
docker scout cves nocap-ewallet-web:latest

# 4. Limit container capabilities
# (Already configured in docker-compose.prod.yml)

# 5. Set up fail2ban for Docker
sudo apt install fail2ban -y
```

---

## Complete Checklist

### Pre-Deployment
- [ ] VPS provisioned (1+ GB RAM, Ubuntu 22.04/24.04)
- [ ] SSH key authentication configured
- [ ] Firewall configured (ports 22, 80, 443)
- [ ] Docker and Docker Compose installed
- [ ] DNS A records configured for `nocap.life` and `www.nocap.life`
- [ ] DNS propagation verified

### Deployment
- [ ] Repository cloned to VPS
- [ ] `.env` file created with correct values
- [ ] `docker compose up -d --build` succeeds
- [ ] All containers running (`docker compose ps`)
- [ ] Health check passing (`curl http://localhost/health`)
- [ ] Application accessible via HTTP

### SSL
- [ ] `init-letsencrypt.sh` executed successfully
- [ ] SSL certificate obtained
- [ ] HTTPS working (`curl -I https://nocap.life`)
- [ ] HTTP redirects to HTTPS
- [ ] www redirects to non-www
- [ ] SSL Labs grade A or A+ (https://ssllabs.com/ssltest)
- [ ] Certificate auto-renewal configured (Certbot container running)

### Application
- [ ] Homepage loads correctly
- [ ] SPA routing works (refresh on `/auth/login` works)
- [ ] PWA manifest accessible (`/manifest.json`)
- [ ] robots.txt accessible
- [ ] sitemap.xml accessible
- [ ] `.well-known` files accessible
- [ ] Security headers present (HSTS, X-Frame-Options, etc.)
- [ ] No console errors in browser DevTools

### Production
- [ ] Production compose file used (`docker-compose.prod.yml`)
- [ ] Resource limits configured
- [ ] Logging configured with rotation
- [ ] Backup script created and scheduled
- [ ] Uptime monitoring configured
- [ ] CI/CD pipeline set up (optional)

### Supabase
- [ ] Site URL set to `https://nocap.life`
- [ ] Redirect URLs configured
- [ ] No CORS errors in browser console
- [ ] Login flow works end-to-end

---

## Quick Reference Card

### Deploy

```bash
# First deployment
git clone https://github.com/YOUR_USERNAME/nocap-ewallet.git
cd nocap-ewallet
cp .env.example .env  # Edit with your values
docker compose up -d --build
chmod +x docker/scripts/init-letsencrypt.sh
./docker/scripts/init-letsencrypt.sh
```

### Update

```bash
cd ~/nocap-ewallet
git pull origin main
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker image prune -f
```

### Monitor

```bash
docker compose ps                        # Container status
docker compose logs -f web               # Live logs
docker stats                             # Resource usage
curl -I https://nocap.life               # HTTP check
```

### Emergency

```bash
docker compose restart web               # Restart Nginx
docker compose down && docker compose up -d  # Full restart
docker compose logs --tail=200 web       # Recent logs
docker compose exec web nginx -t         # Test config
```

### Key Locations

| Item | Location |
|------|----------|
| Project files | `~/nocap-ewallet/` |
| Docker Compose | `~/nocap-ewallet/docker-compose.yml` |
| Nginx config | `~/nocap-ewallet/docker/nginx/default.conf` |
| SSL certificates | Docker volume: `nocap-certbot-conf` |
| Nginx logs | Docker volume: `nocap-nginx-logs` |
| Environment | `~/nocap-ewallet/.env` |

---

## Support

- **Email**: support@nocap.life
- **VPS Guide**: [VPS_DEPLOYMENT_GUIDE.md](./VPS_DEPLOYMENT_GUIDE.md)
- **Domain Setup**: [CUSTOM_DOMAIN_SETUP.md](./CUSTOM_DOMAIN_SETUP.md)
- **Backend Setup**: [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)
