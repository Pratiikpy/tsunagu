//! The pocket's plain-CKB fee reserve.
//!
//! Fiber's watchtower hands an externally signed channel an unfunded settlement template. Most
//! settlements can pay their fee out of the payout itself, but two cannot: claiming back an
//! outgoing payment that timed out (the contract wants a second input carrying an absolute
//! `since`), and a token payout whose cell needs more CKB than the template gives it. Those need a
//! plain-CKB input the pocket can sign by itself, also on a new phone holding only the recovery
//! kit. So the reserve sits under a standard secp256k1 lock whose key is derived from the pocket's
//! root secret, which the kit already carries.

use ckb_types::{
    bytes::Bytes,
    core::ScriptHashType,
    packed::{Script, Transaction, WitnessArgs},
    prelude::*,
    H256,
};
use hkdf::Hkdf;
use secp256k1::{Message, PublicKey, SecretKey, SECP256K1};
use sha2::Sha256;

/// `secp256k1_blake160_sighash_all`, the same type hash on mainnet, testnet and Fiber's dev chain.
pub const SIGHASH_ALL_CODE_HASH: [u8; 32] = [
    0x9b, 0xd7, 0xe0, 0x6f, 0x3e, 0xcf, 0x4b, 0xe0, 0xf2, 0xfc, 0xd2, 0x18, 0x8b, 0x23, 0xf1, 0xb9,
    0xfc, 0xc8, 0x8e, 0x5d, 0x4b, 0x65, 0xa8, 0x63, 0x7b, 0x17, 0x72, 0x3b, 0xbd, 0xa3, 0xcc, 0xe8,
];
/// Bytes of a recoverable signature in a sighash witness lock.
pub const SIGNATURE_LEN: usize = 65;
/// Shannons a plain cell under the reserve lock occupies (8 capacity + 53 lock bytes).
pub const RESERVE_CELL_OCCUPIED: u64 = 61 * 100_000_000;

const SALT: &[u8] = b"tsunagu-pocket-reserve-key-v1";
const INFO: &[u8] = b"secp256k1 fee reserve";

/// The reserve's signing key. The secret never leaves this struct.
pub struct ReserveKey {
    secret: SecretKey,
}

impl ReserveKey {
    /// The reserve key for a pocket's 32-byte root secret: HKDF-SHA256 with its own salt, so it
    /// shares nothing with the channel keys or the creator's pledge key derived from the same root.
    pub fn derive(root: &[u8]) -> Result<Self, String> {
        if root.len() != 32 {
            return Err("the root secret must be 32 bytes".into());
        }
        let hk = Hkdf::<Sha256>::new(Some(SALT), root);
        for counter in 0u8..=255 {
            let mut okm = [0u8; 32];
            hk.expand(&[INFO, &[counter]].concat(), &mut okm)
                .map_err(|_| "reserve key derivation failed".to_string())?;
            if let Ok(secret) = SecretKey::from_byte_array(&okm) {
                return Ok(Self { secret });
            }
        }
        Err("reserve key derivation failed".into())
    }

    pub fn public_key(&self) -> PublicKey {
        self.secret.public_key(SECP256K1)
    }

    /// The reserve's lock: sighash-all over blake160 of the compressed public key.
    pub fn lock(&self) -> Script {
        lock_for(&self.public_key())
    }

    /// Sign every input of `tx` locked by the reserve (`indices`, ascending, at least one) with
    /// CKB's sighash-all: one signature over the transaction hash and the group's witnesses,
    /// placed in the first group witness's lock. Other inputs' witnesses are left untouched.
    pub fn sign_inputs(&self, tx: &Transaction, indices: &[usize]) -> Result<Transaction, String> {
        let first = *indices.first().ok_or("no reserve inputs to sign")?;
        if indices.windows(2).any(|w| w[0] >= w[1]) {
            return Err("reserve input indices must be ascending".into());
        }
        let inputs = tx.raw().inputs().len();
        if indices.iter().any(|&i| i >= inputs) {
            return Err("reserve input index out of range".into());
        }
        let mut witnesses: Vec<Bytes> = tx.witnesses().into_iter().map(|w| w.raw_data()).collect();
        if witnesses.len() < inputs {
            witnesses.resize(inputs, Bytes::new());
        }
        let placeholder = witness_with_lock(&witnesses[first], &[0u8; SIGNATURE_LEN])?;
        witnesses[first] = placeholder.clone();
        let message = sighash_all_message(tx, &witnesses, indices)?;
        let signature =
            SECP256K1.sign_ecdsa_recoverable(&Message::from_digest(message), &self.secret);
        let (id, compact) = signature.serialize_compact();
        let mut sig = [0u8; SIGNATURE_LEN];
        sig[..64].copy_from_slice(&compact);
        sig[64] = i32::from(id) as u8;
        witnesses[first] = witness_with_lock(&placeholder, &sig)?;
        Ok(tx
            .clone()
            .as_builder()
            .witnesses(
                witnesses
                    .into_iter()
                    .map(|w| w.pack())
                    .collect::<Vec<_>>()
                    .pack(),
            )
            .build())
    }
}

/// An unsigned transaction moving every reserve cell to `destination`, less a fee of `fee_rate`
/// shannons per 1,000 bytes (at least 1,000). Returns it with the fee; the caller signs inputs
/// `0..cells.len()` with the reserve key. Refused when the result could not hold its own cell.
pub fn sweep_tx(
    cells: &[(ckb_types::packed::OutPoint, u64)],
    destination: &Script,
    sighash_dep: &ckb_types::packed::CellDep,
    fee_rate: u64,
) -> Result<(Transaction, u64), String> {
    use ckb_types::packed::{CellInput, CellOutput, RawTransaction};
    if cells.is_empty() {
        return Err("the reserve holds nothing".into());
    }
    if cells.len() > 64 {
        return Err("too many reserve cells for one transaction".into());
    }
    let total = cells
        .iter()
        .try_fold(0u64, |sum, (_, c)| sum.checked_add(*c))
        .ok_or("reserve overflow")?;
    let build = |capacity: u64| {
        let mut witnesses = vec![WitnessArgs::new_builder()
            .lock(Some(Bytes::from(vec![0u8; SIGNATURE_LEN])).pack())
            .build()
            .as_bytes()];
        witnesses.extend(std::iter::repeat_n(Bytes::new(), cells.len() - 1));
        Transaction::new_builder()
            .raw(
                RawTransaction::new_builder()
                    .cell_deps(vec![sighash_dep.clone()].pack())
                    .inputs(
                        cells
                            .iter()
                            .map(|(op, _)| CellInput::new(op.clone(), 0))
                            .collect::<Vec<_>>()
                            .pack(),
                    )
                    .outputs(
                        vec![CellOutput::new_builder()
                            .lock(destination.clone())
                            .capacity(capacity)
                            .build()]
                        .pack(),
                    )
                    .outputs_data(vec![Bytes::new().pack()].pack())
                    .build(),
            )
            .witnesses(
                witnesses
                    .into_iter()
                    .map(|w| w.pack())
                    .collect::<Vec<_>>()
                    .pack(),
            )
            .build()
    };
    let fee = (build(0).serialized_size_in_block() as u64 * fee_rate / 1000).max(1_000);
    let out = total
        .checked_sub(fee)
        .ok_or("the reserve cannot pay its own fee")?;
    let occupied = ckb_types::packed::CellOutput::new_builder()
        .lock(destination.clone())
        .build()
        .occupied_capacity(ckb_types::core::Capacity::zero())
        .map_err(|_| "capacity overflow")?
        .as_u64();
    if out < occupied {
        return Err("the reserve is too small to move to that address".into());
    }
    Ok((build(out), fee))
}

/// The sighash-all lock for a public key.
pub fn lock_for(public_key: &PublicKey) -> Script {
    let hash = ckb_hash::blake2b_256(public_key.serialize());
    Script::new_builder()
        .code_hash(H256(SIGHASH_ALL_CODE_HASH).pack())
        .hash_type(ScriptHashType::Type)
        .args(Bytes::copy_from_slice(&hash[..20]).pack())
        .build()
}

/// The witness `raw` as WitnessArgs with its lock replaced by `lock` (an empty witness becomes
/// fresh WitnessArgs). Refuses a witness that is not WitnessArgs rather than overwrite it.
fn witness_with_lock(raw: &Bytes, lock: &[u8]) -> Result<Bytes, String> {
    let args = if raw.is_empty() {
        WitnessArgs::default()
    } else {
        WitnessArgs::from_slice(raw)
            .map_err(|_| "reserve witness is not WitnessArgs".to_string())?
    };
    Ok(args
        .as_builder()
        .lock(Some(Bytes::copy_from_slice(lock)).pack())
        .build()
        .as_bytes())
}

/// CKB sighash-all: blake2b(tx hash, the group's first witness, the group's other witnesses,
/// every witness beyond the inputs), each witness prefixed by its length as u64 little-endian.
pub fn sighash_all_message(
    tx: &Transaction,
    witnesses: &[Bytes],
    group: &[usize],
) -> Result<[u8; 32], String> {
    let inputs = tx.raw().inputs().len();
    let mut hasher = ckb_hash::new_blake2b();
    hasher.update(tx.calc_tx_hash().as_slice());
    for &i in group {
        let w = witnesses.get(i).ok_or("missing group witness")?;
        hasher.update(&(w.len() as u64).to_le_bytes());
        hasher.update(w);
    }
    for w in witnesses.iter().skip(inputs) {
        hasher.update(&(w.len() as u64).to_le_bytes());
        hasher.update(w);
    }
    let mut out = [0u8; 32];
    hasher.finalize(&mut out);
    Ok(out)
}

#[cfg(test)]
mod tests;
