# Token API + viewer page. Build context = repo root (needs server/ and web/).
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# --ignore-scripts: postinstall copies livekit-client into extension/, which isn't in the image.
RUN npm ci --omit=dev --ignore-scripts
COPY server/src ./src
COPY web /app/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/index.ts"]
