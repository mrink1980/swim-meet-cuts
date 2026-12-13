FROM node:22-alpine
WORKDIR /app
COPY app /app
ENV PORT=8099 DATA_DIR=/data
EXPOSE 8099
CMD ["node", "/app/server.js"]
