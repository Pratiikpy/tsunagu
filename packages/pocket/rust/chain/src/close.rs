//! Cooperative close fee shares.
//!
//! Fiber prices each side's share of a cooperative close from the size of a two-output close
//! transaction (fiber-lib `fee::shutdown_tx_size`): one input, the funding lock's and the token's
//! dependencies, the two shutdown cells and the 112-byte funding witness. A token channel's
//! shutdown cells carry the token's type script and a 16-byte amount. The pocket must compute the
//! same size, or the SDK refuses the hub's close transaction.

use ckb_types::{
    bytes::Bytes,
    core::TransactionBuilder,
    packed::{CellDep, CellInput, CellOutput, Script},
    prelude::*,
};

/// Fiber's `FUNDING_CELL_WITNESS_LEN`.
pub const FUNDING_WITNESS_LEN: usize = 16 + 32 + 64;

/// Serialized size of the close transaction Fiber prices.
pub fn close_tx_size(
    local: &Script,
    remote: &Script,
    udt: Option<&Script>,
    cell_deps: usize,
) -> u64 {
    let data = if udt.is_some() {
        Bytes::from(0u128.to_le_bytes().to_vec())
    } else {
        Bytes::new()
    };
    let output = |lock: &Script| {
        CellOutput::new_builder()
            .lock(lock.clone())
            .type_(udt.cloned().pack())
            .capacity(0u64)
            .build()
    };
    TransactionBuilder::default()
        .cell_deps(vec![CellDep::default(); cell_deps])
        .input(CellInput::default())
        .outputs([output(local), output(remote)])
        .outputs_data(vec![data.pack(), data.pack()])
        .witness([0u8; FUNDING_WITNESS_LEN].pack())
        .build()
        .data()
        .serialized_size_in_block() as u64
}

/// One side's share at `rate` shannons per 1,000 bytes.
pub fn fee_share(size: u64, rate: u64) -> u64 {
    rate * size / 1000
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lock(args: usize) -> Script {
        Script::new_builder()
            .args(Bytes::from(vec![7u8; args]).pack())
            .build()
    }

    #[test]
    fn a_plain_close_matches_the_size_the_pocket_always_used() {
        // The pre-token pocket built this exact shape by hand: 2 deps, 2 plain outputs, 112-byte witness.
        let size = close_tx_size(&lock(20), &lock(20), None, 2);
        let by_hand = TransactionBuilder::default()
            .cell_deps(vec![CellDep::default(); 2])
            .input(CellInput::default())
            .outputs(
                [lock(20), lock(20)]
                    .into_iter()
                    .map(|l| CellOutput::new_builder().lock(l).build()),
            )
            .outputs_data(vec![Bytes::default().pack(); 2])
            .witness([0u8; 112].pack())
            .build()
            .data()
            .serialized_size_in_block() as u64;
        assert_eq!(size, by_hand);
    }

    #[test]
    fn a_token_close_is_bigger_by_both_type_scripts_amounts_and_the_token_dep() {
        let udt = Script::new_builder()
            .args(Bytes::from(vec![1u8; 32]).pack())
            .build();
        let plain = close_tx_size(&lock(20), &lock(20), None, 2);
        let token = close_tx_size(&lock(20), &lock(20), Some(&udt), 3);
        let script_bytes = udt.as_slice().len() as u64;
        // Each output gains the type script and 16 data bytes; one more CellDep (37 bytes).
        assert_eq!(token - plain, 2 * (script_bytes + 16) + 37);
        assert_eq!(fee_share(token, 1000), token);
    }
}
