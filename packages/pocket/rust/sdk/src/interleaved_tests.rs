//! Two outgoing payments in one channel at once: a held payment (a group order, a question) and an
//! instant one sent while it is held. Each is fulfilled or refunded in either order, as the hub's
//! Fiber v0.11.0-rc2 commitments present them (balances exclude pending offered TLCs; a removed
//! TLC moves its amount to the payee when fulfilled and back to the payer when refunded).
//!
//! Found on the dev chain, 7 Dec: the pocket approved a refund for the held payment while only the
//! instant one was being removed. When the held payment was later paid, every commitment was
//! refused with "balances do not match authorized TLC transitions" and the channel stopped.
use fiber_types::{try_derive_tlc_pubkey, HashAlgorithm, SettlementData, SettlementTlc, TLCId};

use crate::commitment::{infer_outcomes, ImpliedOutcome};
use crate::commitment_tests::Fixture;
use crate::*;

const HOLD: u128 = 50;
const TREAT: u128 = 20;
const HOLD_SECRET: [u8; 32] = [9; 32];
const TREAT_SECRET: [u8; 32] = [8; 32];

fn hash_of(secret: [u8; 32]) -> fiber_types::Hash256 {
    HashAlgorithm::CkbHash.hash(secret).into()
}

fn terms(secret: [u8; 32], amount: u128) -> PaymentAuthorization {
    PaymentAuthorization {
        payment_hash: hash_of(secret),
        hash_algorithm: HashAlgorithm::CkbHash,
        inbound: false,
        amount,
        expires_at_ms: 10_000,
        min_tlc_expiry_delta_ms: 1000,
        max_tlc_expiry_ms: 100_000,
    }
}

/// One outgoing TLC in the orientation of the lane it appears in.
fn offered(f: &Fixture, id: u64, secret: [u8; 32], amount: u128, for_remote: bool) -> SettlementTlc {
    let base = f.signer.public_material().base_public_keys.tlc_base_key;
    SettlementTlc {
        tlc_id: if for_remote { TLCId::Offered(id) } else { TLCId::Received(id) },
        hash_algorithm: HashAlgorithm::CkbHash,
        payment_amount: amount,
        payment_hash: hash_of(secret),
        expiry: 20_000,
        local_key: None,
        local_key_pubkey: Some(try_derive_tlc_pubkey(&base, &f.signer.get_commitment_point(1)).unwrap()),
        local_key_commitment_number: Some(1),
        remote_key: f.remote.derive_tlc_key(1).pubkey(),
    }
}

/// The lane's state: balances and which of the two payments are still pending.
fn state(f: &Fixture, for_remote: bool, local: u128, remote: u128, hold: bool, treat: bool) -> SettlementData {
    let mut tlcs = Vec::new();
    if hold {
        tlcs.push(offered(f, 4, HOLD_SECRET, HOLD, for_remote));
    }
    if treat {
        tlcs.push(offered(f, 5, TREAT_SECRET, TREAT, for_remote));
    }
    SettlementData { local_amount: local, remote_amount: remote, tlcs }
}

async fn both(f: &Fixture, version: u64, local: u128, remote: u128, hold: bool, treat: bool) {
    f.sign(true, version, state(f, true, local, remote, hold, treat)).await;
    f.sign(false, version, state(f, false, local, remote, hold, treat)).await;
}

async fn refusal(f: &Fixture, version: u64, local: u128, remote: u128, hold: bool, treat: bool) -> String {
    let (content, context) = f.request(true, version, state(f, true, local, remote, hold, treat)).await;
    f.signer.prepare_commitment(content, context, 100).await.unwrap_err().to_string()
}

/// Opening (400 / 600), the hold of 50 committed, then the treat of 20 while it is held.
async fn hold_then_treat() -> Fixture {
    let f = Fixture::new(false).await;
    f.sign(true, 0, f.opening()).await;
    f.sign(false, 0, f.opening()).await;
    f.signer.authorize_payment(terms(HOLD_SECRET, HOLD)).await.unwrap();
    both(&f, 1, 350, 600, true, false).await;
    f.signer.authorize_payment(terms(TREAT_SECRET, TREAT)).await.unwrap();
    both(&f, 2, 330, 600, true, true).await;
    f
}

fn named(message: &str, secret: [u8; 32], outcome: &str) -> bool {
    message.contains(&format!("{:#x} {outcome}", hash_of(secret)))
}

#[tokio::test]
async fn treat_paid_then_hold_paid_names_only_the_treat() {
    let f = hold_then_treat().await;
    // The treat is paid out while the hold stays: the refusal names the treat alone, as paid.
    let message = refusal(&f, 3, 330, 620, true, false).await;
    assert!(named(&message, TREAT_SECRET, "fulfilled"), "{message}");
    assert!(!message.contains(&format!("{:#x}", hash_of(HOLD_SECRET))), "the held payment must not be named: {message}");
    f.signer.authorize_fulfillment(hash_of(TREAT_SECRET), TREAT_SECRET.into()).await.unwrap();
    both(&f, 3, 330, 620, true, false).await;
    // Then the creator answers and the hold is paid: named as paid, and signed once approved.
    let message = refusal(&f, 4, 330, 670, false, false).await;
    assert!(named(&message, HOLD_SECRET, "fulfilled"), "{message}");
    f.signer.authorize_fulfillment(hash_of(HOLD_SECRET), HOLD_SECRET.into()).await.unwrap();
    both(&f, 4, 330, 670, false, false).await;
    // And the next payment goes through.
    f.signer.authorize_payment(terms([7; 32], 10)).await.unwrap();
    let mut next = f.opening();
    next.local_amount = 320;
    next.remote_amount = 670;
    next.tlcs = vec![offered(&f, 6, [7; 32], 10, true)];
    f.sign(true, 5, next).await;
}

#[tokio::test]
async fn treat_refunded_then_hold_paid() {
    let f = hold_then_treat().await;
    let message = refusal(&f, 3, 350, 600, true, false).await;
    assert!(named(&message, TREAT_SECRET, "refunded"), "{message}");
    f.signer.authorize_cancellation(hash_of(TREAT_SECRET)).await.unwrap();
    both(&f, 3, 350, 600, true, false).await;
    f.signer.authorize_fulfillment(hash_of(HOLD_SECRET), HOLD_SECRET.into()).await.unwrap();
    both(&f, 4, 350, 650, false, false).await;
}

#[tokio::test]
async fn hold_refunded_then_treat_paid() {
    let f = hold_then_treat().await;
    // The order closes early: the hold comes back while the treat is still on its way.
    let message = refusal(&f, 3, 380, 600, false, true).await;
    assert!(named(&message, HOLD_SECRET, "refunded"), "{message}");
    assert!(!message.contains(&format!("{:#x}", hash_of(TREAT_SECRET))), "{message}");
    f.signer.authorize_cancellation(hash_of(HOLD_SECRET)).await.unwrap();
    both(&f, 3, 380, 600, false, true).await;
    f.signer.authorize_fulfillment(hash_of(TREAT_SECRET), TREAT_SECRET.into()).await.unwrap();
    both(&f, 4, 380, 620, false, false).await;
}

#[tokio::test]
async fn hold_paid_then_treat_refunded() {
    let f = hold_then_treat().await;
    let message = refusal(&f, 3, 330, 650, false, true).await;
    assert!(named(&message, HOLD_SECRET, "fulfilled"), "{message}");
    f.signer.authorize_fulfillment(hash_of(HOLD_SECRET), HOLD_SECRET.into()).await.unwrap();
    both(&f, 3, 330, 650, false, true).await;
    f.signer.authorize_cancellation(hash_of(TREAT_SECRET)).await.unwrap();
    both(&f, 4, 350, 650, false, false).await;
}

#[tokio::test]
async fn both_removed_in_one_commitment_are_told_apart() {
    let f = hold_then_treat().await;
    // The hold is paid and the treat refunded in the same update.
    let message = refusal(&f, 3, 350, 650, false, false).await;
    assert!(named(&message, HOLD_SECRET, "fulfilled") && named(&message, TREAT_SECRET, "refunded"), "{message}");
    f.signer.authorize_fulfillment(hash_of(HOLD_SECRET), HOLD_SECRET.into()).await.unwrap();
    f.signer.authorize_cancellation(hash_of(TREAT_SECRET)).await.unwrap();
    both(&f, 3, 350, 650, false, false).await;
}

#[tokio::test]
async fn a_hold_wrongly_approved_as_refunded_can_still_be_paid_while_it_is_live() {
    // What an earlier pocket did: approve a refund for every pending payment it saw, the hold
    // included, while only the treat was being paid out.
    let f = hold_then_treat().await;
    f.signer.authorize_fulfillment(hash_of(TREAT_SECRET), TREAT_SECRET.into()).await.unwrap();
    f.signer.authorize_cancellation(hash_of(HOLD_SECRET)).await.unwrap();
    both(&f, 3, 330, 620, true, false).await;
    // The hold is then paid: refused as before until the proven payout is recorded...
    let (content, context) = f.request(true, 4, state(&f, true, 330, 670, false, false)).await;
    f.assert_rejected(content, context, "balances do not match authorized TLC transitions").await;
    // ...and the preimage turns the mistaken refund approval into the payout, so the channel moves.
    f.signer.authorize_fulfillment(hash_of(HOLD_SECRET), HOLD_SECRET.into()).await.unwrap();
    both(&f, 4, 330, 670, false, false).await;
}

#[tokio::test]
async fn a_refund_already_signed_can_never_become_a_payout() {
    let f = hold_then_treat().await;
    f.signer.authorize_cancellation(hash_of(HOLD_SECRET)).await.unwrap();
    // One lane has signed the hold's refund.
    f.sign(true, 3, state(&f, true, 380, 600, false, true)).await;
    let error = f
        .signer
        .authorize_fulfillment(hash_of(HOLD_SECRET), HOLD_SECRET.into())
        .await
        .unwrap_err()
        .to_string();
    assert!(error.contains("cannot change after approval"), "{error}");
}

#[tokio::test]
async fn an_incoming_payment_s_outcome_can_never_be_reversed() {
    let f = Fixture::new(false).await;
    let inbound = f.terms(true);
    f.signer.authorize_invoice(inbound.clone(), [9; 32].into()).await.unwrap();
    f.signer.authorize_cancellation(inbound.payment_hash).await.unwrap();
    assert!(f.signer.authorize_fulfillment(inbound.payment_hash, [9; 32].into()).await.is_err());
}

#[test]
fn outcomes_are_named_only_when_the_balances_allow_one_reading() {
    // One outgoing TLC of 20 removed: to the payee is a payout, back to us a refund.
    assert_eq!(infer_outcomes(&[(false, 20)], (330, 600), (0, 0), (330, 620)), vec![ImpliedOutcome::Fulfilled]);
    assert_eq!(infer_outcomes(&[(false, 20)], (330, 600), (0, 0), (350, 600)), vec![ImpliedOutcome::Refunded]);
    // An incoming TLC: collected credits us.
    assert_eq!(infer_outcomes(&[(true, 20)], (330, 580), (0, 0), (350, 580)), vec![ImpliedOutcome::Fulfilled]);
    // Two outgoing TLCs of the same amount, one paid and one refunded: no way to tell which.
    assert_eq!(
        infer_outcomes(&[(false, 20), (false, 20)], (310, 600), (0, 0), (330, 620)),
        vec![ImpliedOutcome::Unknown, ImpliedOutcome::Unknown]
    );
    // Balances that fit no outcome at all.
    assert_eq!(infer_outcomes(&[(false, 20)], (330, 600), (0, 0), (340, 610)), vec![ImpliedOutcome::Unknown]);
    // A new TLC added in the same update is taken into account.
    assert_eq!(infer_outcomes(&[(false, 20)], (330, 600), (15, 0), (315, 620)), vec![ImpliedOutcome::Fulfilled]);
}
