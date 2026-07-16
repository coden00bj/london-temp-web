FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY server.js ./
COPY public ./public
EXPOSE 3000
# public/ is also bind-mounted at runtime for live (rebuild-free) content updates;
# the COPY above is the fallback so the image runs standalone too.
CMD ["node", "server.js"]
