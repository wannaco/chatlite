# ── ChatLite — a light web chat on PocketBase ──
#
# Build:  docker build -t chatlite .
# Run:    docker run -p 8090:8090 -v chatlite-data:/data \
#           -e PB_ADMIN_EMAIL=you@example.com -e PB_ADMIN_PASSWORD=... chatlite
#
# PocketBase moved off GitHub (the GitHub repo stops at 0.40.6); the release is
# downloaded from its new home, ganigeorgiev.com, using the release record id.

ARG PB_VERSION=0.43.3
ARG PB_RECORD=d9b135udzmc2ifa

FROM alpine:3.21

ARG PB_VERSION
ARG PB_RECORD
ARG TARGETARCH=amd64
ARG GIT_SHA=unknown
ARG BUILD_DATE=unknown
ENV CHATLITE_GIT_SHA=${GIT_SHA} \
    CHATLITE_BUILD_DATE=${BUILD_DATE} \
    CHATLITE_PB_VERSION=${PB_VERSION}

RUN apk add --no-cache ca-certificates tzdata curl unzip && adduser -D -h /app chatlite

WORKDIR /app

RUN curl -fsSL "https://ganigeorgiev.com/api/files/releases/${PB_RECORD}/pocketbase_${PB_VERSION}_linux_${TARGETARCH}.zip" -o /tmp/pb.zip \
 && unzip -o /tmp/pb.zip -d /app \
 && chmod +x /app/pocketbase \
 && rm -f /tmp/pb.zip

COPY entrypoint.sh /entrypoint.sh
COPY pb_hooks ./pb_hooks
COPY pb_public ./pb_public
COPY pb_migrations ./pb_migrations

RUN chmod +x /entrypoint.sh \
 && mkdir -p /data \
 && chown -R chatlite:chatlite /app /data

USER chatlite

VOLUME /data
EXPOSE 8090

ENTRYPOINT ["/entrypoint.sh"]
