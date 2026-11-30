# BlindSwitch: a static binary in an empty image.
# Settings, ban log and auto-off state live in /data (mount a volume there):
#   docker run -v blindswitch-data:/data -p 127.0.0.1:8090:8090 blindswitch
# with /data/config.json (optional, defaults without it).
FROM golang:1.24-alpine AS build
ARG VERSION=dev
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.Version=${VERSION}" -o /blindswitch . \
 && mkdir /data

FROM scratch
LABEL org.opencontainers.image.title="blindswitch" \
      org.opencontainers.image.description="WebSocket relay: rooms, packets, messages and a virtual Ethernet switch for browsers" \
      org.opencontainers.image.licenses="MIT"
COPY --from=build /blindswitch /blindswitch
COPY --from=build --chown=65534:65534 /data /data
WORKDIR /data
VOLUME /data
EXPOSE 8090
USER 65534
ENTRYPOINT ["/blindswitch"]
