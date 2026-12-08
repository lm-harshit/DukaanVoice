
FROM node:22-alpine

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev

COPY server.js business.js auth.js migrate.cjs ./

EXPOSE 5000

CMD ["npm", "start"]
