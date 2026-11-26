FROM node:20-alpine
WORKDIR /app
COPY webs/tier/backEnd/package*.json ./webs/tier/backEnd/
RUN cd webs/tier/backEnd && npm install --omit=dev
COPY . .
EXPOSE 3000
WORKDIR /app/webs/tier/backEnd
CMD ["node", "server.js"]
