use super::*;

fn statement(id: &str) -> Statement {
    Statement { campaign_id: id.into(), target: 2, deadline_ms: 1_800_000_000_000 }
}

struct Fixture {
    oracle: Oracle,
    creator: CreatorKey,
    terms: CampaignTerms,
}

fn fixture() -> Fixture {
    let mut oracle = Oracle::generate().unwrap();
    let st = statement("campaign-1");
    let nonce = oracle.precommit(&st).unwrap();
    let creator = CreatorKey::generate().unwrap();
    let terms = CampaignTerms {
        statement: st,
        oracle_pubkey: oracle.public_key().unwrap(),
        oracle_nonce: nonce,
        creator_pubkey: creator.public_key().unwrap(),
    };
    Fixture { oracle, creator, terms }
}

fn attest(f: &Fixture) -> Attestation {
    f.oracle.sign(&f.terms.statement, &f.terms.oracle_nonce).unwrap()
}

#[test]
fn round_trip_recovers_preimage_matching_hash() {
    let f = fixture();
    let (p, pledge) = fan_create_pledge(&f.terms).unwrap();
    assert_eq!(pledge.context.payment_hash, sha256(&p).to_vec());
    let att = attest(&f);
    // Signature point is computable before signing and matches s*G afterwards.
    let s = verify_attestation(&f.terms.oracle_pubkey, &f.terms.statement, &att).unwrap();
    assert_eq!(ProjectivePoint::GENERATOR * s, pledge.context.signature_point().unwrap());
    match f.creator.open(&pledge, &att).unwrap() {
        OpenOutcome::Preimage { preimage } => assert_eq!(preimage, p.to_vec()),
        other => panic!("unexpected {other:?}"),
    }
}

#[test]
fn pledge_does_not_contain_plaintext_preimage() {
    let f = fixture();
    let (p, pledge) = fan_create_pledge(&f.terms).unwrap();
    let json = serde_json::to_string(&pledge).unwrap();
    assert!(!json.contains(&hex::encode(p)));
}

#[test]
fn cannot_open_without_valid_oracle_scalar() {
    let f = fixture();
    let (_, pledge) = fan_create_pledge(&f.terms).unwrap();
    // Forged attestation with a random s.
    let forged = Attestation { nonce: f.terms.oracle_nonce.clone(), s: random_scalar().unwrap().to_repr().to_vec() };
    assert_eq!(f.creator.open(&pledge, &forged), Err(HoldError::InvalidAttestation));
    // Even bypassing the attestation check: the creator strips its layer, but the inner
    // layer does not open with any scalar other than s (here: random, and the public S's hash).
    let digest = pledge.context.digest();
    let (inner_bytes, _) = open_with_scalar(&f.creator.secret, &pledge.outer, OUTER_LABEL, &digest).unwrap();
    let inner = Layer::from_bytes(&inner_bytes).unwrap();
    assert!(open_with_scalar(&random_scalar().unwrap(), &inner, INNER_LABEL, &digest).is_err());
    // fiber-game's XOR(H(S)) trick does not apply: H(S) is public but the key needs s*A.
    let public_s = hash_to_scalar(&[&encode_point(&pledge.context.signature_point().unwrap()).unwrap()]);
    assert!(open_with_scalar(&public_s, &inner, INNER_LABEL, &digest).is_err());
}

#[test]
fn oracle_alone_cannot_open_without_creator_key() {
    let f = fixture();
    let (_, pledge) = fan_create_pledge(&f.terms).unwrap();
    let att = attest(&f);
    let impostor = CreatorKey::generate().unwrap(); // e.g. the oracle trying with its own key
    assert_eq!(impostor.open(&pledge, &att), Err(HoldError::KeyCommitment));
    let oracle_as_creator = CreatorKey::from_bytes(&f.oracle.secret).unwrap();
    assert!(oracle_as_creator.open(&pledge, &att).is_err());
}

#[test]
fn signature_on_other_statement_does_not_open() {
    let base = statement("campaign-1");
    for other in [
        Statement { campaign_id: "campaign-2".into(), ..base.clone() },
        Statement { target: 3, ..base.clone() },
        Statement { deadline_ms: base.deadline_ms + 1, ..base.clone() },
    ] {
        let mut f = fixture();
        let (_, pledge) = fan_create_pledge(&f.terms).unwrap();
        let other_nonce = f.oracle.precommit(&other).unwrap();
        let other_att = f.oracle.sign(&other, &other_nonce).unwrap();
        // Different R: rejected outright.
        assert_eq!(f.creator.open(&pledge, &other_att), Err(HoldError::InvalidAttestation));
        // Same R relabelled: s does not verify against this statement's S.
        let relabelled = Attestation { nonce: f.terms.oracle_nonce.clone(), s: other_att.s.clone() };
        assert_eq!(f.creator.open(&pledge, &relabelled), Err(HoldError::InvalidAttestation));
    }
}

#[test]
fn tampered_ciphertext_is_rejected() {
    let f = fixture();
    let (_, pledge) = fan_create_pledge(&f.terms).unwrap();
    let att = attest(&f);
    let mut tampered = pledge.clone();
    tampered.outer.ciphertext[5] ^= 1;
    assert_eq!(f.creator.open(&tampered, &att), Err(HoldError::FanSignature));
    // A tamperer who also re-signs (a new fan key) still fails AEAD authentication.
    let fan = fresh_fan_key().unwrap();
    let sig: Signature = fan.sign(&Pledge::signed_message(&tampered.context, &tampered.outer));
    tampered.fan_pubkey = fan.verifying_key().to_encoded_point(true).as_bytes().to_vec();
    tampered.fan_signature = sig.to_bytes().to_vec();
    assert_eq!(f.creator.open(&tampered, &att), Err(HoldError::Decrypt));
    // Changing the bound payment hash breaks the signature too.
    let mut rehashed = pledge.clone();
    rehashed.context.payment_hash = vec![7; 32];
    assert_eq!(f.creator.open(&rehashed, &att), Err(HoldError::FanSignature));
}

#[test]
fn nonce_reuse_across_statements_is_refused() {
    let mut oracle = Oracle::generate().unwrap();
    let a = statement("campaign-a");
    let b = statement("campaign-b");
    let ra = oracle.precommit(&a).unwrap();
    assert_eq!(oracle.precommit(&a).unwrap(), ra, "precommit is idempotent");
    assert_eq!(oracle.sign(&b, &ra), Err(HoldError::NonceReuse));
    assert_eq!(oracle.sign(&b, &[2u8; 33]), Err(HoldError::UnknownNonce));
    assert!(oracle.sign(&a, &ra).is_ok());
    assert_eq!(oracle.sign(&a, &ra).unwrap(), oracle.sign(&a, &ra).unwrap(), "re-signing the same statement is deterministic");
}

#[test]
fn why_reuse_is_refused_two_signatures_with_one_nonce_leak_the_key() {
    let mut oracle = Oracle::generate().unwrap();
    let a = statement("campaign-a");
    let b = statement("campaign-b");
    let r_bytes = oracle.precommit(&a).unwrap();
    let k = decode_scalar(&oracle.nonces.values().next().unwrap().secret).unwrap();
    let x = oracle.key().unwrap();
    let r = decode_point(&r_bytes).unwrap();
    let o = ProjectivePoint::GENERATOR * x;
    let (ea, eb) = (challenge(&r, &o, &a).unwrap(), challenge(&r, &o, &b).unwrap());
    let (sa, sb) = (k + ea * x, k + eb * x); // what a naive oracle would publish
    let recovered = (sa - sb) * Option::<Scalar>::from((ea - eb).invert()).unwrap();
    assert_eq!(recovered, x);
}

#[test]
fn bad_ciphertext_yields_publicly_verifiable_blame() {
    let f = fixture();
    let (_, bad) = adversary_bad_pledge(&f.terms).unwrap();
    let att = attest(&f);
    let proof = match f.creator.open(&bad, &att).unwrap() {
        OpenOutcome::Blame { proof } => proof,
        other => panic!("expected blame, got {other:?}"),
    };
    assert_eq!(verify_blame(&proof), Ok(true));
    // Round trip through JSON, as a third party would receive it.
    let json = serde_json::to_string(&proof).unwrap();
    assert_eq!(verify_blame(&serde_json::from_str(&json).unwrap()), Ok(true));
}

#[test]
fn creator_cannot_frame_an_honest_fan() {
    let f = fixture();
    let (_, honest) = fan_create_pledge(&f.terms).unwrap();
    let att = attest(&f);
    // Real layer key: the proof shows the fan was honest.
    let (_, key) = open_with_scalar(&f.creator.secret, &honest.outer, OUTER_LABEL, &honest.context.digest()).unwrap();
    let real = BlameProof { pledge: honest.clone(), attestation: att.clone(), outer_layer_key: key.to_vec() };
    assert_eq!(verify_blame(&real), Ok(false));
    // Any other key is caught by the fan-signed key commitment.
    let forged = BlameProof { outer_layer_key: vec![9; 32], ..real };
    assert_eq!(verify_blame(&forged), Err(HoldError::KeyCommitment));
}

#[test]
fn statement_encoding_is_unambiguous() {
    let a = Statement { campaign_id: "ab".into(), target: 1, deadline_ms: 2 };
    let b = Statement { campaign_id: "a".into(), target: 1, deadline_ms: 2 };
    assert_ne!(a.message(), b.message());
}

#[test]
fn creator_key_from_root_is_deterministic_distinct_and_opens_pledges() {
    let root = [7u8; 32];
    let a = CreatorKey::derive_from_root(&root).unwrap();
    let b = CreatorKey::derive_from_root(&root).unwrap();
    assert_eq!(a.public_key().unwrap(), b.public_key().unwrap(), "same root, same key");
    let other = CreatorKey::derive_from_root(&[8u8; 32]).unwrap();
    assert_ne!(a.public_key().unwrap(), other.public_key().unwrap(), "another root, another key");
    assert_ne!(&a.public_key().unwrap()[1..], &root[..], "the key is not the root itself");
}
