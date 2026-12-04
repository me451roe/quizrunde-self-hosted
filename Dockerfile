FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 BIND=0.0.0.0 QUIZ_DATA_DIRECTORY=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && install -d -o node -g node /data
COPY --chown=node:node *.mjs ./
COPY --chown=node:node public/ public/
COPY --chown=node:node drizzle/ drizzle/
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
