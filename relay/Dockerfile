# Switchboard relay. Node's http server and the pg driver; Postgres holds the data.
#   docker build -t switchboard-relay relay
#   docker run -p 8787:8787 -e DATABASE_URL=postgres://... switchboard-relay
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:24-alpine
WORKDIR /app
# Amazon RDS certificate authorities, so the relay can check the database's certificate (sslmode=verify-full).
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /app/rds-ca.pem
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

ARG GIT_SHA=""
LABEL org.opencontainers.image.source="https://github.com/boss6825/switchboard" \
      org.opencontainers.image.description="Switchboard relay and accounts API" \
      org.opencontainers.image.licenses="AGPL-3.0" \
      org.opencontainers.image.revision="${GIT_SHA}"
ENV NODE_ENV=production \
    HOST=127.0.0.1 \
    PORT=8787 \
    RELAY_DB_CA=/app/rds-ca.pem \
    GIT_SHA=${GIT_SHA}

USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "src/server.mjs"]
