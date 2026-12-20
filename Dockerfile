# ---------- Stage 1: 构建 React + TypeScript 前端 ----------
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---------- Stage 2: 生产运行（仅 Node 内置模块） ----------
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4173
COPY --from=build /app/server.mjs ./
COPY --from=build /app/lib ./lib
COPY --from=build /app/dist ./dist
EXPOSE 4173
CMD ["node", "server.mjs"]
