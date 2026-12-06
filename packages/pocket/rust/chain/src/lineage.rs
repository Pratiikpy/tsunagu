//! Commitment lineage, per asset.
//!
//! A force-closed channel leaves a commitment cell at output zero of the commitment transaction.
//! Each settlement spends it and, unless both sides are paid, leaves a successor commitment cell at
//! output zero again. Before the pocket signs a settlement it walks that chain back to a commitment
//! it signed itself, checking every link here. A token (xUDT) channel's cells carry the token's
//! type script and a 16-byte little-endian amount; a plain-CKB channel's cells carry neither.

use ckb_types::packed::{CellOutput, Script};

/// Length of a V2 commitment lock's args (Fiber `ChannelFeatures::LOCK_ARGS_LEN`).
pub const LOCK_ARGS_LEN: usize = fiber_types::ChannelFeatures::LOCK_ARGS_LEN;
/// Bytes of an xUDT amount in cell data.
pub const TOKEN_DATA_LEN: usize = 16;

/// The token amount a commitment cell holds: `None` for a plain-CKB cell. Any other shape is
/// refused: a plain cell with data, or a token cell whose data is not exactly one amount.
pub fn commitment_tokens(output: &CellOutput, data: &[u8]) -> Result<Option<u128>, String> {
    match output.type_().to_opt() {
        None if data.is_empty() => Ok(None),
        None => Err("plain CKB commitment carries data".into()),
        Some(_) => {
            let bytes: [u8; TOKEN_DATA_LEN] = data
                .try_into()
                .map_err(|_| "token commitment data must be exactly 16 bytes".to_string())?;
            Ok(Some(u128::from_le_bytes(bytes)))
        }
    }
}

/// The commitment the pocket signed must hold exactly the channel's approved asset: no type
/// script for a CKB channel, the approved token's type script (code hash, hash type and args)
/// for a token channel.
pub fn check_source(
    output: &CellOutput,
    data: &[u8],
    approved: Option<&Script>,
) -> Result<(), String> {
    if output.type_().to_opt().as_ref() != approved {
        return Err("commitment asset differs from the channel's approved asset".into());
    }
    commitment_tokens(output, data).map(|_| ())
}

/// `output` (with `data`) must be a successor commitment cell of `previous`: the same contract,
/// the same channel parameters in its args, marked as a descendant, holding the same asset, and
/// never more tokens than its parent held.
pub fn check_descendant(
    output: &CellOutput,
    data: &[u8],
    previous: &CellOutput,
    previous_data: &[u8],
) -> Result<(), String> {
    let lock = output.lock();
    let prev_lock = previous.lock();
    let args = lock.args().raw_data();
    let prev = prev_lock.args().raw_data();
    if args.len() != LOCK_ARGS_LEN {
        return Err("invalid V2 commitment args".into());
    }
    fiber_types::ChannelFeatures::from_bits(args[57]).map_err(|e| e.to_string())?;
    if !(lock.code_hash() == prev_lock.code_hash()
        && lock.hash_type() == prev_lock.hash_type()
        && args.len() == prev.len()
        && args[57..] == prev[57..]
        && args[..36] == prev[..36]
        && args[56] == 1)
    {
        return Err("not a commitment descendant".into());
    }
    if output.type_() != previous.type_() {
        return Err("commitment descendant changed its asset".into());
    }
    match (
        commitment_tokens(output, data)?,
        commitment_tokens(previous, previous_data)?,
    ) {
        (None, None) => Ok(()),
        (Some(next), Some(parent)) if next <= parent => Ok(()),
        (Some(_), Some(_)) => Err("commitment descendant holds more tokens than its parent".into()),
        _ => Err("commitment descendant changed its asset".into()),
    }
}

#[cfg(test)]
mod tests;
