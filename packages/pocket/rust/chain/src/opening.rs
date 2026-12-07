//! Bounds the funding wallet enforces on a channel opening by itself, before it approves a debit.

/// The most plain CKB the hub may ask the wallet to lock as a token channel's reserve, in shannons.
/// Fiber's reserve is the channel cell's occupied capacity (about 180 CKB for an xUDT cell under a
/// lock with 58-byte args) plus the closing fee; the signer checks the exact value later, but the
/// wallet refuses anything above this bound itself, before it approves any debit.
pub const MAX_TOKEN_CHANNEL_RESERVE_SHANNONS: u64 = 300 * 100_000_000;

/// The CKB a token channel takes from the wallet, as asked by the hub's opening context: refused
/// (fail closed) when it is zero or above MAX_TOKEN_CHANNEL_RESERVE_SHANNONS.
pub fn token_channel_reserve(local_reserved_ckb_amount: u64) -> Result<u128, &'static str> {
    if local_reserved_ckb_amount == 0 {
        return Err("token channel reserve is zero");
    }
    if local_reserved_ckb_amount > MAX_TOKEN_CHANNEL_RESERVE_SHANNONS {
        return Err("token channel reserve exceeds the wallet's limit");
    }
    Ok(u128::from(local_reserved_ckb_amount))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_normal_xudt_reserve_passes() {
        // 180 CKB of cell plus 1 CKB of closing fee, as Fiber computes it for a RUSD channel.
        assert_eq!(token_channel_reserve(181 * 100_000_000), Ok(181 * 100_000_000));
        assert_eq!(token_channel_reserve(MAX_TOKEN_CHANNEL_RESERVE_SHANNONS), Ok(u128::from(MAX_TOKEN_CHANNEL_RESERVE_SHANNONS)));
    }

    #[test]
    fn a_reserve_above_the_limit_is_refused() {
        assert!(token_channel_reserve(MAX_TOKEN_CHANNEL_RESERVE_SHANNONS + 1).is_err());
        assert!(token_channel_reserve(u64::MAX).is_err());
    }

    #[test]
    fn a_zero_reserve_is_refused() {
        assert!(token_channel_reserve(0).is_err());
    }
}
