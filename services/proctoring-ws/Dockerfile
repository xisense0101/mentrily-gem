FROM golang:1.22-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /proctoring-ws ./cmd/server

FROM alpine:3.20
RUN adduser -D -H mentrily
USER mentrily
COPY --from=builder /proctoring-ws /proctoring-ws
EXPOSE 4100
CMD ["/proctoring-ws"]
