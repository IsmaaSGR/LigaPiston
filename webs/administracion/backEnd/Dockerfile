FROM node:20-alpine
WORKDIR /app
COPY webs/administracion/backEnd/package*.json ./webs/administracion/backEnd/
COPY webs/code/backEnd/package*.json ./webs/code/backEnd/ 2>/dev/null || true
RUN cd webs/administracion/backEnd && npm install --omit=dev
COPY . .
EXPOSE 3002
WORKDIR /app/webs/administracion/backEnd
CMD ["node", "server.js"]