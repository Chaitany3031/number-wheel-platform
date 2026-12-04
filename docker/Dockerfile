FROM node:24-slim AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN npm ci

COPY . .
RUN npm run build --workspace=packages/shared \
 && npm run build --workspace=apps/api \
 && npm run build --workspace=apps/web

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["npm", "run", "start", "--workspace=apps/api"]
