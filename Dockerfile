# =============================================================================
# RIM UI — Production Dockerfile (Web SPA)
# Multi-stage build: deps → builder → runtime (nginx)
# Serves the web build of RIM (Tauri desktop features disabled at runtime)
# =============================================================================

# ---------- Stage 1: Dependencies --------------------------------------------
FROM node:24-alpine AS deps
WORKDIR /app

# .npmrc sets legacy-peer-deps; without it npm ci fails on ERESOLVE.
COPY package.json package-lock.json* .npmrc ./
RUN npm ci --ignore-scripts

# ---------- Stage 2: Builder -------------------------------------------------
FROM node:24-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build-time config: set the GraphQL endpoint for the production API
# Override at build time: docker build --build-arg VITE_GRAPHQL_ENDPOINT=https://api.rim.app/api
ARG VITE_GRAPHQL_ENDPOINT=http://localhost:8080/api
ENV VITE_GRAPHQL_ENDPOINT=${VITE_GRAPHQL_ENDPOINT}

RUN npm run build

# ---------- Stage 3: Runtime (nginx) -----------------------------------------
FROM nginx:1.27-alpine AS runtime

# API host for CSP connect-src — derived from the same build arg used by Vite.
# Pass the same value used in the builder stage:
#   docker build --build-arg VITE_GRAPHQL_ENDPOINT=https://api.rim.app/api .
# The RUN step below strips the path component to produce the bare origin
# (e.g. https://api.rim.app) used in the CSP connect-src directive.
ARG VITE_GRAPHQL_ENDPOINT=http://localhost:8080/api

# Remove default nginx config
RUN rm /etc/nginx/conf.d/default.conf

# Derive the bare origin (scheme + host, no path) from the endpoint arg.
# Example: "https://api.rim.app/api" → "https://api.rim.app"
# The ws(s):// variant mirrors the http(s):// scheme for WebSocket support.
RUN API_ORIGIN=$(echo "$VITE_GRAPHQL_ENDPOINT" | sed -n 's|^\(https\?://[^/]*\).*|\1|p') && \
    WS_ORIGIN=$(echo "$API_ORIGIN" | sed 's|^http|ws|') && \
    cat > /etc/nginx/conf.d/rim.conf <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    include /etc/nginx/rim-security-headers.conf;

    # Gzip compression
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_min_length 256;
    gzip_types
        text/plain
        text/css
        text/javascript
        application/javascript
        application/json
        application/xml
        application/wasm
        image/svg+xml;

    # Cache hashed assets aggressively (Vite adds content hash)
    location /assets/ {
        expires 1y;
        include /etc/nginx/rim-security-headers.conf;
        add_header Cache-Control "public, immutable";
    }

    # The web plugin frame shell states its own content security policy in a
    # <meta>. Policies intersect, so this location sends that same baseline
    # (plus frame-ancestors) instead of the app's, whose script-src 'self' would
    # block the blob: scripts plugins run from. The app's default-src 'self'
    # already lets its pages frame these files. The frames have the opaque
    # origin null and load shell.js as a CORS request, so any origin may read it.
    location /plugin-frame/ {
        add_header Access-Control-Allow-Origin "*" always;
        add_header Cache-Control "no-cache";
        add_header Strict-Transport-Security "max-age=31536000" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header Content-Security-Policy "default-src 'none'; script-src 'self' rim-plugin://shell blob: 'wasm-unsafe-eval'; style-src 'self' blob: 'unsafe-inline'; img-src 'self' blob: data: https:; font-src 'self' blob: data:; media-src blob: data:; connect-src https: wss:; worker-src blob:; frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'" always;
    }

    # SPA fallback — all routes serve index.html. A browser asks each time whether its copy
    # is current: the page names the hashed assets of one release.
    location / {
        include /etc/nginx/rim-security-headers.conf;
        add_header Cache-Control "no-cache";
        try_files \$uri \$uri/ /index.html;
    }

    # Health check endpoint
    location = /health {
        access_log off;
        return 200 "ok";
        add_header Content-Type text/plain;
    }
}
NGINX

# The headers every app location shares, written apart because a location with its own
# add_header directives does not inherit the server block's.
RUN API_ORIGIN=$(echo "$VITE_GRAPHQL_ENDPOINT" | sed -n 's|^\(https\?://[^/]*\).*|\1|p') && \
    WS_ORIGIN=$(echo "$API_ORIGIN" | sed 's|^http|ws|') && \
    cat > /etc/nginx/rim-security-headers.conf <<HEADERS
# Security headers for the app. A location that sets its own add_header inherits none of
# these, so every such location includes this file.
add_header X-Frame-Options "SAMEORIGIN" always;
add_header X-Content-Type-Options "nosniff" always;
# X-XSS-Protection "1; mode=block" is deprecated — set to "0" and rely on
# CSP for XSS defense-in-depth instead.
add_header X-XSS-Protection "0" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
# HSTS has no effect on a plain-HTTP answer; it applies once a TLS proxy fronts this server.
add_header Strict-Transport-Security "max-age=31536000" always;
# Content-Security-Policy: XSS defense-in-depth for the web build.
# connect-src is pinned to the API origin derived from VITE_GRAPHQL_ENDPOINT
# at docker build time — no wildcard localhost allowed in production.
# style-src includes 'unsafe-inline' because Tailwind CSS v4 injects inline
# styles at build time. 'wasm-unsafe-eval' lets the page compile the encrypted
# conversations' MLS module (WebAssembly), nothing else.
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' $API_ORIGIN $WS_ORIGIN; frame-ancestors 'none'" always;
HEADERS

# Copy built SPA from builder
COPY --from=builder /app/dist /usr/share/nginx/html

# Non-root nginx (alpine image supports this)
RUN chown -R nginx:nginx /usr/share/nginx/html && \
    chown -R nginx:nginx /var/cache/nginx && \
    chown -R nginx:nginx /var/log/nginx && \
    touch /var/run/nginx.pid && \
    chown -R nginx:nginx /var/run/nginx.pid

USER nginx

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -q --spider http://localhost/health || exit 1

CMD ["nginx", "-g", "daemon off;"]
