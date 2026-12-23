# Si costruisce dalla cartella principale: docker compose -f vps/compose.yml build
FROM node:24-alpine
WORKDIR /app
COPY vps/package.json ./package.json
COPY src ./src
COPY public ./public
COPY vps/*.mjs ./vps/
ENV NODE_ENV=production PORT=8080 DATA_DIR=/dati
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "vps/server.mjs"]
