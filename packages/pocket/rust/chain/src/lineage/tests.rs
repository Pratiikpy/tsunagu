use ckb_types::{
    bytes::Bytes,
    core::ScriptHashType,
    packed::{CellOutput, Script},
    prelude::*,
    H256,
};

use super::*;

fn commitment_lock(descendant: bool, tag: u8) -> Script {
    let mut args = vec![tag; 36];
    args.extend_from_slice(&[0xab; 20]); // settlement hash (changes per settlement)
    args.push(u8::from(descendant));
    args.push(1); // features: V2
    Script::new_builder()
        .code_hash(H256([0x74; 32]).pack())
        .hash_type(ScriptHashType::Type)
        .args(Bytes::from(args).pack())
        .build()
}

fn xudt(owner: u8) -> Script {
    Script::new_builder()
        .code_hash(H256([0x50; 32]).pack())
        .hash_type(ScriptHashType::Data2)
        .args(Bytes::from(vec![owner; 32]).pack())
        .build()
}

fn cell(descendant: bool, udt: Option<Script>) -> CellOutput {
    CellOutput::new_builder()
        .lock(commitment_lock(descendant, 1))
        .type_(udt.pack())
        .capacity(362u64 * 100_000_000)
        .build()
}

fn amount(n: u128) -> Vec<u8> {
    n.to_le_bytes().to_vec()
}

#[test]
fn a_token_descendant_holding_fewer_tokens_of_the_same_asset_is_accepted() {
    let parent = cell(false, Some(xudt(1)));
    let child = cell(true, Some(xudt(1)));
    assert_eq!(
        check_descendant(&child, &amount(400), &parent, &amount(1000)),
        Ok(())
    );
    assert_eq!(
        check_descendant(&child, &amount(1000), &parent, &amount(1000)),
        Ok(())
    );
}

#[test]
fn a_plain_ckb_descendant_is_still_accepted() {
    assert_eq!(
        check_descendant(&cell(true, None), &[], &cell(false, None), &[]),
        Ok(())
    );
}

#[test]
fn a_descendant_whose_token_args_were_swapped_is_refused() {
    let parent = cell(false, Some(xudt(1)));
    let child = cell(true, Some(xudt(2)));
    assert!(check_descendant(&child, &amount(10), &parent, &amount(10))
        .unwrap_err()
        .contains("asset"));
}

#[test]
fn a_descendant_whose_token_code_was_swapped_is_refused() {
    let parent = cell(false, Some(xudt(1)));
    let other_code = xudt(1)
        .as_builder()
        .code_hash(H256([0x51; 32]).pack())
        .build();
    let child = cell(true, Some(other_code));
    assert!(check_descendant(&child, &amount(10), &parent, &amount(10)).is_err());
}

#[test]
fn a_descendant_that_drops_or_adds_the_token_is_refused() {
    let token = cell(false, Some(xudt(1)));
    let plain = cell(true, None);
    assert!(check_descendant(&plain, &[], &token, &amount(10)).is_err());
    assert!(check_descendant(
        &cell(true, Some(xudt(1))),
        &amount(10),
        &cell(false, None),
        &[]
    )
    .is_err());
}

#[test]
fn a_descendant_holding_more_tokens_than_its_parent_is_refused() {
    let parent = cell(false, Some(xudt(1)));
    let child = cell(true, Some(xudt(1)));
    let err = check_descendant(&child, &amount(1001), &parent, &amount(1000)).unwrap_err();
    assert!(err.contains("more tokens"), "{err}");
}

#[test]
fn token_data_that_is_not_exactly_one_amount_is_refused() {
    let parent = cell(false, Some(xudt(1)));
    let child = cell(true, Some(xudt(1)));
    let mut long = amount(5);
    long.push(0);
    assert!(check_descendant(&child, &long, &parent, &amount(10)).is_err());
    assert!(check_descendant(&child, &amount(5)[..15], &parent, &amount(10)).is_err());
    assert!(check_descendant(&child, &amount(5), &parent, &[]).is_err());
}

#[test]
fn a_plain_commitment_carrying_data_is_refused() {
    assert!(check_descendant(&cell(true, None), &[1], &cell(false, None), &[]).is_err());
}

#[test]
fn a_cell_not_marked_as_a_descendant_or_from_another_channel_is_refused() {
    let parent = cell(false, Some(xudt(1)));
    assert!(
        check_descendant(&cell(false, Some(xudt(1))), &amount(1), &parent, &amount(1)).is_err()
    );
    let foreign = cell(true, Some(xudt(1)))
        .as_builder()
        .lock(commitment_lock(true, 9))
        .build();
    assert!(check_descendant(&foreign, &amount(1), &parent, &amount(1)).is_err());
}

#[test]
fn the_signed_source_must_hold_exactly_the_approved_asset() {
    let approved = xudt(1);
    assert_eq!(
        check_source(&cell(false, Some(xudt(1))), &amount(7), Some(&approved)),
        Ok(())
    );
    assert!(check_source(&cell(false, Some(xudt(3))), &amount(7), Some(&approved)).is_err());
    assert!(check_source(&cell(false, None), &[], Some(&approved)).is_err());
    assert!(check_source(&cell(false, Some(xudt(1))), &amount(7), None).is_err());
    assert_eq!(check_source(&cell(false, None), &[], None), Ok(()));
    assert!(check_source(&cell(false, Some(xudt(1))), &[0; 3], Some(&approved)).is_err());
}
