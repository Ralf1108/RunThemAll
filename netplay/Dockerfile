# Netplay relay: a static binary in an empty image.
FROM golang:1.24-alpine AS build
ARG VERSION=dev
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.Version=${VERSION}" -o /netplay .

FROM scratch
LABEL org.opencontainers.image.title="netplay-relay" \
      org.opencontainers.image.description="WebSocket relay: rooms, packets, messages and a virtual Ethernet switch for browsers" \
      org.opencontainers.image.licenses="MIT"
COPY --from=build /netplay /netplay
EXPOSE 8090
USER 65534
ENTRYPOINT ["/netplay"]
