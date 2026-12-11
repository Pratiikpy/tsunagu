#!/bin/sh
# Compose healthcheck for the hub: its RPC answers node_info inside the container.
# With LSP_OPERATOR_TOKEN set (compose passes it), the call is authorised and must return a result;
# without it, any JSON-RPC answer (an "Unauthorized" error included) proves the RPC is serving.
set -eu
body='{"jsonrpc":"2.0","id":1,"method":"node_info","params":[]}'
if [ -n "${LSP_OPERATOR_TOKEN:-}" ]; then
  curl -fsS -m 5 -H 'content-type: application/json' -H "authorization: Bearer $LSP_OPERATOR_TOKEN" \
    -d "$body" http://127.0.0.1:8227 | grep -q '"result"'
else
  curl -sS -m 5 -H 'content-type: application/json' -d "$body" http://127.0.0.1:8227 | grep -q '"jsonrpc"'
fi
