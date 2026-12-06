use ckb_types::{
    bytes::Bytes,
    packed::{CellInput, CellOutput, OutPoint, Transaction, WitnessArgs},
    prelude::*,
    H256,
};
use secp256k1::{ecdsa::RecoverableSignature, ecdsa::RecoveryId, Message, SECP256K1};

use super::*;

fn tx(inputs: usize, witnesses: Vec<Bytes>) -> Transaction {
    let raw = ckb_types::packed::RawTransaction::new_builder()
        .inputs(
            (0..inputs)
                .map(|i| {
                    CellInput::new_builder()
                        .previous_output(
                            OutPoint::new_builder()
                                .tx_hash(H256([i as u8; 32]).pack())
                                .index(0u32)
                                .build(),
                        )
                        .build()
                })
                .collect::<Vec<_>>()
                .pack(),
        )
        .outputs(vec![CellOutput::new_builder().capacity(100u64).build()].pack())
        .outputs_data(vec![Bytes::new().pack()].pack())
        .build();
    Transaction::new_builder()
        .raw(raw)
        .witnesses(
            witnesses
                .into_iter()
                .map(|w| w.pack())
                .collect::<Vec<_>>()
                .pack(),
        )
        .build()
}

fn recover(tx: &Transaction, group: &[usize]) -> secp256k1::PublicKey {
    let witnesses: Vec<Bytes> = tx.witnesses().into_iter().map(|w| w.raw_data()).collect();
    let args = WitnessArgs::from_slice(&witnesses[group[0]]).unwrap();
    let sig = args.lock().to_opt().unwrap().raw_data();
    assert_eq!(sig.len(), SIGNATURE_LEN);
    let mut zeroed = witnesses.clone();
    zeroed[group[0]] = args
        .as_builder()
        .lock(Some(Bytes::from(vec![0u8; SIGNATURE_LEN])).pack())
        .build()
        .as_bytes();
    let message = sighash_all_message(tx, &zeroed, group).unwrap();
    let id = RecoveryId::try_from(i32::from(sig[64])).unwrap();
    let rec = RecoverableSignature::from_compact(&sig[..64], id).unwrap();
    SECP256K1
        .recover_ecdsa(&Message::from_digest(message), &rec)
        .unwrap()
}

#[test]
fn the_reserve_key_is_stable_per_root_and_distinct_across_roots() {
    let a = ReserveKey::derive(&[7u8; 32]).unwrap();
    let b = ReserveKey::derive(&[7u8; 32]).unwrap();
    let c = ReserveKey::derive(&[8u8; 32]).unwrap();
    assert_eq!(a.lock(), b.lock());
    assert_ne!(a.lock(), c.lock());
    assert!(ReserveKey::derive(&[7u8; 31]).is_err());
}

#[test]
fn the_reserve_lock_is_standard_sighash_all_over_blake160() {
    let key = ReserveKey::derive(&[1u8; 32]).unwrap();
    let lock = key.lock();
    assert_eq!(lock.code_hash().as_slice(), &SIGHASH_ALL_CODE_HASH);
    assert_eq!(
        lock.hash_type(),
        ckb_types::core::ScriptHashType::Type.into()
    );
    assert_eq!(
        lock.args().raw_data().as_ref(),
        &ckb_hash::blake2b_256(key.public_key().serialize())[..20]
    );
    let cell = CellOutput::new_builder().lock(lock).build();
    assert_eq!(
        cell.occupied_capacity(ckb_types::core::Capacity::zero())
            .unwrap()
            .as_u64(),
        RESERVE_CELL_OCCUPIED
    );
}

#[test]
fn a_signed_reserve_input_recovers_to_the_reserve_key_and_leaves_other_witnesses_alone() {
    let key = ReserveKey::derive(&[2u8; 32]).unwrap();
    let commitment_witness = Bytes::from(vec![9u8; 120]);
    let unsigned = tx(
        3,
        vec![commitment_witness.clone(), Bytes::new(), Bytes::new()],
    );
    let signed = key.sign_inputs(&unsigned, &[1, 2]).unwrap();
    assert_eq!(
        signed.witnesses().get(0).unwrap().raw_data(),
        commitment_witness,
        "commitment witness untouched"
    );
    assert_eq!(
        signed.raw().as_slice(),
        unsigned.raw().as_slice(),
        "the signed body is unchanged"
    );
    assert_eq!(recover(&signed, &[1, 2]), key.public_key());
}

#[test]
fn the_signature_commits_to_the_whole_group_and_extra_witnesses() {
    let key = ReserveKey::derive(&[3u8; 32]).unwrap();
    let signed = key
        .sign_inputs(
            &tx(
                2,
                vec![Bytes::new(), Bytes::new(), Bytes::from(vec![1u8; 4])],
            ),
            &[1],
        )
        .unwrap();
    // Changing a witness beyond the inputs changes the message, so recovery no longer yields the key.
    let mut witnesses: Vec<Bytes> = signed
        .witnesses()
        .into_iter()
        .map(|w| w.raw_data())
        .collect();
    witnesses[2] = Bytes::from(vec![2u8; 4]);
    let tampered = signed
        .as_builder()
        .witnesses(
            witnesses
                .into_iter()
                .map(|w| w.pack())
                .collect::<Vec<_>>()
                .pack(),
        )
        .build();
    assert_ne!(recover(&tampered, &[1]), key.public_key());
}

#[test]
fn signing_refuses_bad_groups_and_foreign_witnesses() {
    let key = ReserveKey::derive(&[4u8; 32]).unwrap();
    assert!(key.sign_inputs(&tx(2, vec![]), &[]).is_err());
    assert!(key.sign_inputs(&tx(2, vec![]), &[2]).is_err());
    assert!(key.sign_inputs(&tx(3, vec![]), &[2, 1]).is_err());
    assert!(key
        .sign_inputs(
            &tx(2, vec![Bytes::new(), Bytes::from(vec![1u8, 2, 3])]),
            &[1]
        )
        .is_err());
}

/// A vector from CKB's own sighash-all: signing with this key and message must give this lock.
#[test]
fn the_lock_matches_a_known_ckb_address_key() {
    // CKB dev chain's well-known first account (ckb `dev` chain spec, also Fiber's e2e funding key).
    let secret = secp256k1::SecretKey::from_byte_array(&hex32(
        "d00c06bfd800d27397002dca6fb0993d5ba6399b4238b2f29ee9deb97593d2bc",
    ))
    .unwrap();
    let lock = lock_for(&secret.public_key(SECP256K1));
    assert_eq!(
        hex(lock.args().raw_data().as_ref()),
        "c8328aabcd9b9e8e64fbc566c4385c3bdeb219d7"
    );
}

fn hex32(s: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[test]
fn a_sweep_moves_every_reserve_cell_to_the_destination_less_its_fee_and_signs_as_one_group() {
    let key = ReserveKey::derive(&[5u8; 32]).unwrap();
    let dep = ckb_types::packed::CellDep::new_builder()
        .dep_type(1u8)
        .build();
    let destination = lock_for(&ReserveKey::derive(&[6u8; 32]).unwrap().public_key());
    let cells = vec![
        (
            OutPoint::new_builder().index(1u32).build(),
            100 * 100_000_000,
        ),
        (
            OutPoint::new_builder().index(2u32).build(),
            61 * 100_000_000,
        ),
    ];
    let (unsigned, fee) = sweep_tx(&cells, &destination, &dep, 1000).unwrap();
    assert_eq!(fee, (unsigned.serialized_size_in_block() as u64).max(1_000));
    let out = unsigned.raw().outputs().get(0).unwrap();
    assert_eq!(out.lock(), destination);
    assert_eq!(
        Unpack::<u64>::unpack(&out.capacity()),
        161 * 100_000_000 - fee
    );
    let signed = key.sign_inputs(&unsigned, &[0, 1]).unwrap();
    assert_eq!(
        signed.serialized_size_in_block(),
        unsigned.serialized_size_in_block(),
        "the fee was priced on the signed size"
    );
    assert_eq!(recover(&signed, &[0, 1]), key.public_key());
}

#[test]
fn a_sweep_refuses_an_empty_or_dust_reserve() {
    let dep = ckb_types::packed::CellDep::default();
    let destination = ReserveKey::derive(&[6u8; 32]).unwrap().lock();
    assert!(sweep_tx(&[], &destination, &dep, 1000).is_err());
    assert!(sweep_tx(
        &[(OutPoint::default(), 60 * 100_000_000)],
        &destination,
        &dep,
        1000
    )
    .is_err());
}
