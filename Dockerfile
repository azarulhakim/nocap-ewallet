# ============================================================
# Nocap E-Wallet — Multi-Stage Dockerfile
# Domain: nocap.life
#
# Stage 1: Build the Expo web application (Node.js)
# Stage 2: Serve the static build via Nginx
# ============================================================

# ----------------------------------------------------------
# Stage 1: Build
# ----------------------------------------------------------
FROM node:20-alpine AS builder

# Set build arguments
ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

# Set working directory
WORKDIR /app

# Install system dependencies for native modules
RUN apk add --no-cache python3 make g++ git

# Copy package files first (for Docker layer caching)
COPY package.json package-lock.json* ./

# Install all dependencies (including devDependencies for build)
RUN npm ci --ignore-scripts=false 2>/dev/null || npm install

# Copy application source code
COPY . .

# Build the Expo web application
RUN npx expo export --platform web --clear

# Verify build output
RUN test -f dist/index.html && echo "Build successful: dist/index.html exists" || (echo "BUILD FAILED: dist/index.html not found" && exit 1)
RUN ls -la dist/

# ----------------------------------------------------------
# Stage 2: Production Nginx Server
# ----------------------------------------------------------
FROM nginx:1.27-alpine AS production

# Install curl for health checks
RUN apk add --no-cache curl tzdata

# Set timezone (configurable via build arg)
ARG TZ=UTC
ENV TZ=${TZ}

# Remove default Nginx configuration
RUN rm -rf /etc/nginx/conf.d/default.conf /usr/share/nginx/html/*

# Copy custom Nginx configuration
COPY docker/nginx/nginx.conf /etc/nginx/nginx.conf
COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf

# Copy built application from builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

# Ensure correct permissions
RUN chown -R nginx:nginx /usr/share/nginx/html && \
    chmod -R 755 /usr/share/nginx/html

# Create required directories
RUN mkdir -p /var/cache/nginx /var/log/nginx /var/run && \
    chown -R nginx:nginx /var/cache/nginx /var/log/nginx /var/run

# Copy entrypoint script
COPY docker/scripts/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

# Expose ports
EXPOSE 80 443

# Health check — verify Nginx is serving the application
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
    CMD curl -f http://localhost/manifest.json || exit 1

# Labels for container metadata
LABEL maintainer="Nocap <support@nocap.life>"
LABEL description="Nocap E-Wallet — Progressive Web Application"
LABEL version="1.0.0"
LABEL org.opencontainers.image.source="https://github.com/nocap/ewallet"
LABEL org.opencontainers.image.url="https://nocap.life"

# Use custom entrypoint
ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
