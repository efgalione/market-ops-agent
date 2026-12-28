FROM node:20-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:stable-alpine

RUN apk add --no-cache gettext
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/entrypoint.sh /usr/local/bin/market-ops-web-entrypoint
RUN chmod 755 /usr/local/bin/market-ops-web-entrypoint

EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/market-ops-web-entrypoint"]
CMD ["nginx", "-g", "daemon off;"]
