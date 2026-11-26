FROM node:20-alpine
WORKDIR /app
COPY webs/ref/backEnd/package*.json ./webs/ref/backEnd/
RUN cd webs/ref/backEnd && npm install --omit=dev
COPY . .
EXPOSE 3001
WORKDIR /app/webs/ref/backEnd
CMD ["node", "server.js"]
