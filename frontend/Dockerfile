FROM node:22-slim AS web
WORKDIR /web
COPY frontend/ .
RUN npm install && npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/ backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY --from=web /web/dist frontend/dist
ENV HOSTED=1
WORKDIR /app/backend
CMD gunicorn -w 1 --threads 8 --timeout 120 -b 0.0.0.0:${PORT:-8000} app:app
