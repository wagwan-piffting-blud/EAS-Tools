# syntax=docker/dockerfile:1.7

ARG CHROMIUM_PACKAGE=chromium-headless-shell
ARG CHROMIUM_BINARY=/usr/lib/chromium/chromium-headless-shell

# The image is only Chromium, the libraries it and the suite binary load, and fonts. The runner
# bind-mounts the repository and the suite binary it was started from at `docker run`, so this
# image changes only when this file does, and building it needs no context (see .dockerignore).
FROM debian:trixie-slim AS chromium-runtime
ARG CHROMIUM_PACKAGE
ARG CHROMIUM_BINARY
RUN apt-get update && \
    apt-get install --yes --no-install-recommends ${CHROMIUM_PACKAGE} fonts-liberation pax-utils && \
    rm -rf /var/lib/apt/lists/*
# The suite binary needs libc, libm and libgcc_s; Chromium's tree has the first two.
RUN mkdir -p /runtime/usr/local/bin /runtime/usr/lib /runtime/etc /runtime/usr/share/fonts /runtime/workspace && \
    cp -a /usr/lib/chromium /runtime/usr/lib/chromium && \
    cp -a /etc/fonts /runtime/etc/fonts && \
    cp -a /usr/share/fonts/truetype /runtime/usr/share/fonts/ && \
    { lddtree -l ${CHROMIUM_BINARY}; find /usr/lib -name libgcc_s.so.1 -print -quit; } | sort -u > /tmp/runtime-libs && \
    while IFS= read -r library; do \
        case "$library" in /lib/*|/lib64/*) destination="/runtime/usr$library" ;; *) destination="/runtime$library" ;; esac; \
        mkdir -p "$(dirname "$destination")"; \
        cp -L "$library" "$destination"; \
    done < /tmp/runtime-libs && \
    : > /runtime/usr/local/bin/eas-tools-e2e && \
    chmod 755 /runtime/usr/local/bin/eas-tools-e2e

FROM gcr.io/distroless/static-debian13:nonroot
ARG CHROMIUM_BINARY
COPY --from=chromium-runtime /runtime/ /
WORKDIR /workspace
ENV EAS_TOOLS_CHROME=${CHROMIUM_BINARY} \
    EAS_TOOLS_HEADLESS=1 \
    EAS_TOOLS_REPO_ROOT=/workspace \
    HOME=/tmp
ENTRYPOINT ["/usr/local/bin/eas-tools-e2e"]
