# Stage 1: Build the React + Vite frontend
FROM node:24-alpine AS frontend-builder
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Build the statically linked Go server binary
FROM golang:1.26-alpine AS backend-builder
WORKDIR /src
COPY backend/go.* ./
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/calculator ./cmd/server

# Stage 3: Minimal non-root distroless runtime image
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=backend-builder /out/calculator /calculator
COPY --from=frontend-builder /app/dist /app/static
ENV PORT=8080 \
    STATIC_DIR=/app/static
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["/calculator", "-healthcheck"]
ENTRYPOINT ["/calculator"]
