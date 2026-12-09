#!/usr/bin/env bash
# The dev chain's Lightning payer for e2e/lightning.spec.ts: the regtest LND node "fan" from the CCH
# spike (research/cch-spike, set up under ~/cch-spike in WSL), and the CCH node's own LND "ingrid".
# Run inside WSL. Prints one JSON object per call.
set -uo pipefail
S=${CCH_SPIKE_DIR:-$HOME/cch-spike}
LN() { local n=$1 p=$2; shift 2; "$S/bin/lncli" -n regtest --lnddir="$S/ln/$n" --rpcserver "127.0.0.1:$p" "$@"; }
case "${1:-}" in
  # Pay an invoice as a wallet would (its own amount); waits until it settles or fails.
  pay)    LN fan 11109 payinvoice --force --json --pay_req "$2" 2>&1 | jq -c '{status, value_sat, fee_sat, payment_hash, failure_reason}' 2>/dev/null || echo '{"status":"refused"}' ;;
  # Try to pay a fixed-amount invoice with another amount (a careless payer).
  payamt) out=$(LN fan 11109 payinvoice --force --json --amt "$3" --pay_req "$2" 2>&1); echo "$out" | jq -c '{status, value_sat}' 2>/dev/null || jq -cn --arg e "$out" '{status:"refused", error:$e}' ;;
  # The fan's spendable sats in its one channel.
  balance) LN fan 11109 listchannels | jq -c '{local: ([.channels[].local_balance | tonumber] | add)}' ;;
  # The fan's record of payments of one hash.
  payments) LN fan 11109 listpayments --include_incomplete | jq -c "[.payments[] | select(.payment_hash==\"${2#0x}\") | {status, value_sat, failure_reason}]" ;;
  # The CCH's hold invoice for one hash, on its own LND.
  hold)   LN ingrid 10109 lookupinvoice "${2#0x}" | jq -c '{state, value, amt_paid_sat}' ;;
  # A Lightning invoice from the fan's wallet (the creator's take-out destination in the spec).
  invoice) LN fan 11109 addinvoice --amt "$2" --memo "tsunagu take-out (e2e)" | jq -c '{payment_request, r_hash}' ;;
  lookup) LN fan 11109 lookupinvoice "${2#0x}" | jq -c '{state, amt_paid_sat}' ;;
  *) echo '{"error":"usage: pay|payamt|balance|payments|hold|invoice|lookup"}'; exit 2 ;;
esac
