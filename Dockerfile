# 지원금 찾기 MCP: 서버 한 곳에 띄워 주소로 쓰는 배포용 이미지
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npx tsc -p . && chmod +x dist/src/cli.js

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    SUBSIDY_MCP_DATA_DIR=/data \
    SUBSIDY_MCP_SAMPLE=0 \
    SUBSIDY_MCP_SYNC_INTERVAL_HOURS=24 \
    TRUST_PROXY=1 \
    NODE_OPTIONS=--max-old-space-size=300 \
    SCHOLARSHIP_CSV=/app/data/scholarship_20261110.csv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist/src ./dist/src
COPY sample ./sample
COPY data ./data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://localhost:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/src/cli.js", "--http"]
