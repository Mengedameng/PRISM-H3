# syntax=docker/dockerfile:1.7

# This is an overlay image. Replace COMFYUI_BASE_IMAGE with the private
# Compshare image that already contains the verified H3/ComfyUI runtime.
ARG COMFYUI_BASE_IMAGE=prism-h3-private-base:required

FROM node:22-bookworm-slim AS node-runtime

FROM node:22-bookworm-slim AS prism-build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY app ./app
COPY db ./db
COPY lib ./lib
COPY public ./public
COPY scripts/copy-standalone-runtime.mjs ./scripts/copy-standalone-runtime.mjs
COPY next-env.d.ts next.config.ts postcss.config.mjs tsconfig.json vite.config.ts ./
RUN npm run build

FROM ${COMFYUI_BASE_IMAGE} AS runtime
LABEL org.opencontainers.image.title="PRISM H3 Compshare private-image POC"
LABEL org.opencontainers.image.description="Private single-user PRISM Web overlay for a prebuilt H3/ComfyUI runtime"
LABEL com.prismh3.release-stage="private-poc"

SHELL ["/bin/bash", "-o", "pipefail", "-c"]
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl tini \
    && rm -rf /var/lib/apt/lists/*

COPY --from=node-runtime /usr/local/ /usr/local/
COPY --from=prism-build /src/dist/standalone/ /opt/prism-h3/
COPY deploy/compshare-poc/start-prism-cloud.sh /usr/local/bin/start-prism-cloud
COPY deploy/compshare-poc/healthcheck.sh /usr/local/bin/prism-cloud-healthcheck
RUN chmod 0755 /usr/local/bin/start-prism-cloud /usr/local/bin/prism-cloud-healthcheck \
    && mkdir -p /workspace/prism-h3-data /start.d \
    && ln -s /usr/local/bin/start-prism-cloud /start.d/20-prism-h3-cloud.sh

ENV PRISM_APP_DIR=/opt/prism-h3 \
    PRISM_DATA_DIR=/workspace/prism-h3-data \
    COMFYUI_DIR=/workspace/ComfyUI \
    COMFYUI_PYTHON=python3 \
    COMFY_URL=http://127.0.0.1:8188 \
    PRISM_H3_BROWSER_COMFY_URL="" \
    PRISM_H3_RUNTIME_PROFILE=12gb_stable \
    PRISM_WEB_HOST=0.0.0.0 \
    PRISM_WEB_PORT=3000 \
    PRISM_MANAGE_COMFYUI=1

# Only the PRISM workbench is exposed. ComfyUI remains on container localhost.
EXPOSE 3000
VOLUME ["/workspace/prism-h3-data"]
HEALTHCHECK --interval=20s --timeout=5s --start-period=120s --retries=3 \
  CMD ["/usr/local/bin/prism-cloud-healthcheck"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/start.d/20-prism-h3-cloud.sh"]
