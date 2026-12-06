use ckb_types::{
    bytes::Bytes,
    core::{Capacity, ScriptHashType},
    packed::{CellDep, CellInput, CellOutput, OutPoint, Script, Transaction},
    prelude::*,
    H256,
};

use super::*;
use crate::reserve::ReserveKey;

const CKB: u64 = 100_000_000;

fn script(code: u8, args: usize, kind: ScriptHashType) -> Script {
    Script::new_builder()
        .code_hash(H256([code; 32]).pack())
        .hash_type(kind)
        .args(Bytes::from(vec![code; args]).pack())
        .build()
}

fn xudt() -> Script {
    script(0x50, 32, ScriptHashType::Data2)
}

fn commitment(capacity: u64, udt: bool) -> CellOutput {
    CellOutput::new_builder()
        .lock(script(0x74, 58, ScriptHashType::Type))
        .type_(if udt { Some(xudt()) } else { None }.pack())
        .capacity(capacity)
        .build()
}

fn occupied(o: &CellOutput, data: usize) -> u64 {
    o.occupied_capacity(Capacity::bytes(data).unwrap())
        .unwrap()
        .as_u64()
}

/// A watchtower template the way fiber-lib builds one for an external signer.
fn template(
    residual: Option<(u64, u128)>,
    payout_capacity: u64,
    payout: Option<u128>,
) -> Transaction {
    let mut outputs = vec![];
    let mut data = vec![];
    if let Some((cap, tokens)) = residual {
        outputs.push(commitment(cap, payout.is_some()));
        data.push(if payout.is_some() {
            Bytes::from(tokens.to_le_bytes().to_vec())
        } else {
            Bytes::new()
        });
    }
    outputs.push(
        CellOutput::new_builder()
            .lock(Script::default())
            .type_(if payout.is_some() { Some(xudt()) } else { None }.pack())
            .capacity(payout_capacity)
            .build(),
    );
    data.push(
        payout
            .map(|t| Bytes::from(t.to_le_bytes().to_vec()))
            .unwrap_or_default(),
    );
    Transaction::new_builder()
        .raw(
            ckb_types::packed::RawTransaction::new_builder()
                .cell_deps(deps(2).pack())
                .inputs(vec![CellInput::new_builder().previous_output(op(0xcc)).build()].pack())
                .outputs(outputs.pack())
                .outputs_data(
                    data.into_iter()
                        .map(|d| d.pack())
                        .collect::<Vec<_>>()
                        .pack(),
                )
                .build(),
        )
        .witnesses(vec![Bytes::from(vec![5u8; 200]).pack()].pack())
        .build()
}

fn op(tag: u8) -> OutPoint {
    OutPoint::new_builder()
        .tx_hash(H256([tag; 32]).pack())
        .index(0u32)
        .build()
}

fn deps(n: usize) -> Vec<CellDep> {
    (0..n)
        .map(|i| CellDep::new_builder().out_point(op(0xd0 + i as u8)).build())
        .collect()
}

fn destination() -> Script {
    script(0x9b, 20, ScriptHashType::Type)
}

fn total_out(tx: &Transaction) -> u64 {
    tx.raw()
        .outputs()
        .into_iter()
        .map(|o| Unpack::<u64>::unpack(&o.capacity()))
        .sum()
}

fn reserve(caps: &[u64]) -> Reserve {
    let lock = ReserveKey::derive(&[1u8; 32]).unwrap().lock();
    Reserve {
        lock,
        cells: caps
            .iter()
            .enumerate()
            .map(|(i, c)| (op(0x10 + i as u8), *c))
            .collect(),
    }
}

fn every_output_holds_its_cell(tx: &Transaction) {
    for (o, d) in tx.raw().outputs().into_iter().zip(tx.raw().outputs_data()) {
        let cap: u64 = o.capacity().unpack();
        assert!(
            cap >= occupied(&o, d.raw_data().len()),
            "output below occupied capacity"
        );
    }
}

#[test]
fn a_ckb_payout_pays_its_own_fee_and_goes_to_the_destination() {
    let t = template(None, 500 * CKB, None);
    let d = deps(2);
    let plan = fund(
        &Template {
            tx: &t,
            commitment_capacity: 500 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: None,
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap();
    assert!(plan.reserve_inputs.is_empty());
    let out = plan.tx.raw().outputs().get(0).unwrap();
    assert_eq!(out.lock(), destination());
    assert_eq!(500 * CKB - total_out(&plan.tx), plan.fee);
    assert_eq!(
        plan.fee,
        (plan.tx.serialized_size_in_block() as u64).max(MIN_FEE)
    );
    assert_eq!(plan.tx.witnesses().len(), 1);
}

#[test]
fn a_token_payout_keeps_its_tokens_and_type_and_pays_the_fee_in_ckb() {
    // We settle first: commitment holds both reserves (2 x 181 CKB), the successor keeps 180 CKB.
    let successor = 180 * CKB;
    let t = template(Some((successor, 600)), 182 * CKB, Some(400));
    let d = deps(3);
    let plan = fund(
        &Template {
            tx: &t,
            commitment_capacity: 362 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: None,
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap();
    let raw = plan.tx.raw();
    assert_eq!(
        raw.outputs().get(0).unwrap(),
        t.raw().outputs().get(0).unwrap(),
        "residual commitment untouched"
    );
    let payout = raw.outputs().get(1).unwrap();
    assert_eq!(payout.lock(), destination());
    assert_eq!(payout.type_().to_opt(), Some(xudt()));
    assert_eq!(
        raw.outputs_data().get(1).unwrap().raw_data().as_ref(),
        &400u128.to_le_bytes()
    );
    assert_eq!(362 * CKB - total_out(&plan.tx), plan.fee);
    assert_eq!(raw.cell_deps().len(), 3);
    every_output_holds_its_cell(&plan.tx);
}

#[test]
fn a_token_payout_short_of_its_cell_is_topped_up_from_the_reserve_with_change() {
    // The counterparty reserved only the acceptor minimum: excess 124 CKB < a 142 CKB payout cell.
    let t = template(Some((180 * CKB, 600)), 124 * CKB, Some(400));
    let d = deps(4);
    let r = reserve(&[100 * CKB]);
    let plan = fund(
        &Template {
            tx: &t,
            commitment_capacity: 304 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: Some(&r),
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap();
    assert_eq!(plan.reserve_inputs, vec![op(0x10)]);
    assert_eq!(plan.reserve_indices, vec![1]);
    let raw = plan.tx.raw();
    let payout = raw.outputs().get(1).unwrap();
    assert_eq!(
        Unpack::<u64>::unpack(&payout.capacity()),
        occupied(&payout, 16),
        "topped up to its own cell"
    );
    let change = raw.outputs().get(2).unwrap();
    assert_eq!(change.lock(), r.lock);
    assert_eq!(304 * CKB + 100 * CKB - total_out(&plan.tx), plan.fee);
    assert_eq!(plan.tx.witnesses().len(), 2);
    every_output_holds_its_cell(&plan.tx);
}

#[test]
fn without_a_reserve_a_short_payout_is_refused_not_underfunded() {
    let t = template(Some((180 * CKB, 600)), 124 * CKB, Some(400));
    let d = deps(3);
    let err = fund(
        &Template {
            tx: &t,
            commitment_capacity: 304 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: None,
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap_err();
    assert!(matches!(err, FundError::NeedsReserve { .. }));
    let empty = reserve(&[]);
    let err = fund(
        &Template {
            tx: &t,
            commitment_capacity: 304 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: Some(&empty),
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap_err();
    assert!(matches!(err, FundError::NeedsReserve { .. }));
}

#[test]
fn a_timeout_claim_spends_the_reserve_with_the_required_since_on_its_first_input() {
    let since = 0x4000_0000_6500_0000u64;
    let t = template(Some((250 * CKB, 0)), 100 * CKB, None);
    let d = deps(3);
    let r = reserve(&[70 * CKB, 80 * CKB]);
    let plan = fund(
        &Template {
            tx: &t,
            commitment_capacity: 350 * CKB,
            required_expiry_since: Some(since),
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: Some(&r),
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap();
    let inputs: Vec<_> = plan.tx.raw().inputs().into_iter().collect();
    assert_eq!(inputs.len(), 3);
    assert_eq!(Unpack::<u64>::unpack(&inputs[1].since()), since);
    assert_eq!(Unpack::<u64>::unpack(&inputs[2].since()), 0);
    assert_eq!(
        Unpack::<u64>::unpack(&inputs[0].since()),
        0,
        "the commitment input keeps the template's since"
    );
    assert_eq!(350 * CKB + 150 * CKB - total_out(&plan.tx), plan.fee);
    let payout: u64 = plan.tx.raw().outputs().get(1).unwrap().capacity().unpack();
    assert_eq!(payout, 100 * CKB, "the claimed payment arrives whole");
}

#[test]
fn a_timeout_claim_without_a_reserve_says_so() {
    let t = template(Some((300 * CKB, 0)), 50 * CKB, None);
    let d = deps(2);
    let err = fund(
        &Template {
            tx: &t,
            commitment_capacity: 350 * CKB,
            required_expiry_since: Some(0x4000_0000_0000_0001),
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: None,
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap_err();
    assert!(matches!(err, FundError::NeedsReserve { .. }));
}

#[test]
fn a_reserve_too_small_for_change_gives_what_is_left_to_the_payout() {
    let t = template(Some((250 * CKB, 0)), 100 * CKB, None);
    let d = deps(3);
    let r = reserve(&[CKB]);
    let plan = fund(
        &Template {
            tx: &t,
            commitment_capacity: 350 * CKB,
            required_expiry_since: Some(0x4000_0000_0000_0001),
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: Some(&r),
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap();
    assert_eq!(plan.tx.raw().outputs().len(), 2, "no change cell");
    let payout: u64 = plan.tx.raw().outputs().get(1).unwrap().capacity().unpack();
    assert_eq!(payout, 101 * CKB - plan.fee);
}

#[test]
fn a_reserve_that_cannot_cover_the_shortfall_reports_how_much_is_missing() {
    let t = template(Some((180 * CKB, 600)), 100 * CKB, Some(400));
    let d = deps(3);
    let r = reserve(&[CKB]);
    let err = fund(
        &Template {
            tx: &t,
            commitment_capacity: 280 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: Some(&r),
            fee_rate: 1000,
            max_fee: 200_000,
        },
    )
    .unwrap_err();
    let FundError::ReserveTooSmall { missing } = err else {
        panic!("{err:?}")
    };
    assert!(missing > 40 * CKB && missing < 43 * CKB, "{missing}");
}

#[test]
fn the_fee_cap_is_enforced() {
    let t = template(None, 500 * CKB, None);
    let d = deps(2);
    let err = fund(
        &Template {
            tx: &t,
            commitment_capacity: 500 * CKB,
            required_expiry_since: None,
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: None,
            fee_rate: 1000,
            max_fee: 10,
        },
    )
    .unwrap_err();
    assert!(matches!(err, FundError::FeeAboveMaximum { .. }));
}

#[test]
fn a_template_whose_payout_is_already_pointed_somewhere_is_refused() {
    let t = template(None, 500 * CKB, None);
    let pointed = t
        .raw()
        .outputs()
        .get(0)
        .unwrap()
        .as_builder()
        .lock(script(1, 20, ScriptHashType::Type))
        .build();
    let raw = t.raw().as_builder().outputs(vec![pointed].pack()).build();
    let t = t.as_builder().raw(raw).build();
    let d = deps(2);
    assert!(fund(
        &Template {
            tx: &t,
            commitment_capacity: 500 * CKB,
            required_expiry_since: None
        },
        &Funding {
            destination: &destination(),
            cell_deps: &d,
            reserve: None,
            fee_rate: 1000,
            max_fee: 200_000
        },
    )
    .is_err());
}

#[test]
fn paid_fee_is_inputs_minus_outputs() {
    let t = template(None, 10 * CKB, None);
    assert_eq!(paid_fee(&t, &[11 * CKB]).unwrap(), CKB);
    assert!(paid_fee(&t, &[CKB]).is_err());
}
