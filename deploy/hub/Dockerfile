# The Fiber hub Tsunagu runs on: the official fnn release (v0.11.0-rc2, stock, with the hosted LSP).
FROM debian:bookworm-slim
ARG FNN_VERSION=v0.11.0-rc2
ARG FNN_SHA256=5113a9174b7c92fcfb2bd4aaf36beb408954aa3e9266ab63592f5eb6bf98c7b3
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl tini && rm -rf /var/lib/apt/lists/* \
 && curl -fsSLo /tmp/fnn.tar.gz "https://github.com/nervosnetwork/fiber/releases/download/${FNN_VERSION}/fnn_${FNN_VERSION}-x86_64-linux-portable.tar.gz" \
 && echo "${FNN_SHA256}  /tmp/fnn.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/fnn.tar.gz -C /usr/local/bin fnn && rm /tmp/fnn.tar.gz \
 && useradd --system --uid 10002 --home /data fiber && mkdir -p /data && chown fiber /data
COPY config.testnet.yml /etc/fiber/config.yml
COPY entrypoint.sh /usr/local/bin/hub-entrypoint
# The hub-prune service runs this from the same image, as the same user, over the same volume.
COPY prune-backups.sh /usr/local/bin/hub-prune-backups
COPY healthcheck.sh /usr/local/bin/hub-healthcheck
RUN chmod 0755 /usr/local/bin/hub-entrypoint /usr/local/bin/hub-prune-backups /usr/local/bin/hub-healthcheck
USER fiber
WORKDIR /data
EXPOSE 8228
# -g: a stop signal reaches the whole process group (the migrate mode runs fnn under a shell).
ENTRYPOINT ["tini", "-g", "--", "hub-entrypoint"]
