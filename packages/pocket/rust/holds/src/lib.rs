//! Provable-condition holds for Tsunagu (T-14 spike).
//!
//! A fan's secret `p` (with `h = sha256(p)`) is encrypted twice:
//! - inner layer to the oracle signature point `S = R + e*O`, with
//!   `e = H(R || O || m)`, so it opens only with the oracle's scalar `s`
//!   (`s*G = S`) for exactly this statement `m`;
//! - outer layer to the creator's public key `C`.
//!
//! Each layer is ECIES: ephemeral scalar `a`, shared point `a*P`,
//! HKDF-SHA256 key, ChaCha20-Poly1305, plus a published SHA-256 commitment to
//! the layer key. The commitment makes the AEAD key-committing, which allows
//! attributable blame: the creator can reveal one layer key so that anyone can
//! check that a fan's ciphertext was bad, and cannot forge such a proof.
//!
//! Idea credit: the signature point `R + H(R || O || id || outcome) * O` follows
//! quake/fiber-demo `fiber-game` (MIT). That demo masks the preimage with a hash of the
//! public point `S`, which anyone can compute, so it was not used. Here the secret is
//! sealed to `S` with ECDH, and opening it needs the oracle scalar `s`.

use std::collections::BTreeMap;

use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    ChaCha20Poly1305, Key, Nonce,
};
use hkdf::Hkdf;
use k256::{
    ecdsa::{
        signature::{Signer, Verifier},
        Signature, SigningKey, VerifyingKey,
    },
    elliptic_curve::{group::Group, ops::Reduce, sec1::ToEncodedPoint, PrimeField},
    FieldBytes, ProjectivePoint, PublicKey, Scalar, U256,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Domain separator for the oracle's statement.
pub const STATEMENT_DOMAIN: &[u8] = b"tsunagu/v1/filled";
const CHALLENGE_DOMAIN: &[u8] = b"tsunagu/v1/challenge";
const KEY_COMMIT_DOMAIN: &[u8] = b"tsunagu/v1/key-commit";
const PLEDGE_DOMAIN: &[u8] = b"tsunagu/v1/pledge";
const PLEDGE_SIG_DOMAIN: &[u8] = b"tsunagu/v1/pledge-signature";
const INNER_LABEL: &[u8] = b"tsunagu/v1/layer/inner-oracle";
const OUTER_LABEL: &[u8] = b"tsunagu/v1/layer/outer-creator";

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum HoldError {
    #[error("invalid encoding: {0}")]
    Encoding(String),
    #[error("random source failed")]
    Random,
    #[error("oracle attestation does not match the committed signature point")]
    InvalidAttestation,
    #[error("oracle nonce is already bound to a different statement; signing would leak the oracle key")]
    NonceReuse,
    #[error("no nonce was pre-committed for this statement")]
    UnknownNonce,
    #[error("layer key commitment mismatch")]
    KeyCommitment,
    #[error("authenticated decryption failed")]
    Decrypt,
    #[error("fan signature over the pledge is invalid")]
    FanSignature,
    #[error("could not derive a valid key")]
    InvalidKey,
}

type Result<T> = std::result::Result<T, HoldError>;

fn enc(e: impl std::fmt::Display) -> HoldError {
    HoldError::Encoding(e.to_string())
}

fn random_bytes<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| HoldError::Random)?;
    Ok(bytes)
}

/// Uniform non-zero scalar from the OS / browser CSPRNG (rejection sampling).
pub fn random_scalar() -> Result<Scalar> {
    loop {
        let bytes = random_bytes::<32>()?;
        if let Some(s) = Option::<Scalar>::from(Scalar::from_repr(FieldBytes::from(bytes))) {
            if !bool::from(s.is_zero()) {
                return Ok(s);
            }
        }
    }
}

fn hash_to_scalar(parts: &[&[u8]]) -> Scalar {
    let mut hasher = Sha256::new();
    for part in parts {
        hasher.update(part);
    }
    <Scalar as Reduce<U256>>::reduce_bytes(&hasher.finalize())
}

pub fn sha256(data: &[u8]) -> [u8; 32] {
    Sha256::digest(data).into()
}

/// Compressed SEC1 encoding; the identity is rejected.
pub fn encode_point(point: &ProjectivePoint) -> Result<Vec<u8>> {
    if bool::from(point.is_identity()) {
        return Err(enc("point at infinity"));
    }
    Ok(point.to_affine().to_encoded_point(true).as_bytes().to_vec())
}

pub fn decode_point(bytes: &[u8]) -> Result<ProjectivePoint> {
    Ok(PublicKey::from_sec1_bytes(bytes).map_err(enc)?.to_projective())
}

pub fn decode_scalar(bytes: &[u8]) -> Result<Scalar> {
    let array: [u8; 32] = bytes.try_into().map_err(|_| enc("scalar must be 32 bytes"))?;
    Option::<Scalar>::from(Scalar::from_repr(FieldBytes::from(array)))
        .ok_or_else(|| enc("scalar out of range"))
}

// ---------------------------------------------------------------- statement

/// The only statement the oracle ever signs for a campaign.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Statement {
    pub campaign_id: String,
    pub target: u64,
    pub deadline_ms: u64,
}

impl Statement {
    /// m = SHA256(domain || len(campaign_id) || campaign_id || target || deadline), big endian.
    pub fn message(&self) -> [u8; 32] {
        let mut h = Sha256::new();
        h.update(STATEMENT_DOMAIN);
        h.update((self.campaign_id.len() as u64).to_be_bytes());
        h.update(self.campaign_id.as_bytes());
        h.update(self.target.to_be_bytes());
        h.update(self.deadline_ms.to_be_bytes());
        h.finalize().into()
    }
}

fn challenge(nonce: &ProjectivePoint, oracle: &ProjectivePoint, statement: &Statement) -> Result<Scalar> {
    Ok(hash_to_scalar(&[
        CHALLENGE_DOMAIN,
        &encode_point(nonce)?,
        &encode_point(oracle)?,
        &statement.message(),
    ]))
}

/// S = R + H(R || O || m) * O. Computable by anyone before the oracle signs.
pub fn signature_point(
    oracle: &ProjectivePoint,
    nonce: &ProjectivePoint,
    statement: &Statement,
) -> Result<ProjectivePoint> {
    let point = *nonce + *oracle * challenge(nonce, oracle, statement)?;
    encode_point(&point)?;
    Ok(point)
}

/// Oracle output for a statement: (R, s) with s*G = S.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Attestation {
    #[serde(with = "hex::serde")]
    pub nonce: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub s: Vec<u8>,
}

/// Check (R, s) against O and the statement; returns s when valid.
pub fn verify_attestation(oracle_pubkey: &[u8], statement: &Statement, att: &Attestation) -> Result<Scalar> {
    let oracle = decode_point(oracle_pubkey)?;
    let nonce = decode_point(&att.nonce)?;
    let s = decode_scalar(&att.s)?;
    if ProjectivePoint::GENERATOR * s != signature_point(&oracle, &nonce, statement)? {
        return Err(HoldError::InvalidAttestation);
    }
    Ok(s)
}

// ---------------------------------------------------------------- oracle

#[derive(Clone, Debug, Serialize, Deserialize)]
struct NonceRecord {
    statement: Statement,
    #[serde(with = "hex::serde")]
    secret: Vec<u8>,
    #[serde(with = "hex::serde")]
    point: Vec<u8>,
}

/// Oracle key plus one nonce per statement. Each nonce is bound to its statement
/// at pre-commit time and can never sign anything else.
///
/// The serialized state contains secrets and must be stored durably. It must never be
/// rolled back: restoring an older state and pre-committing again is harmless, but losing
/// the binding between a nonce and its statement is what the API exists to prevent.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Oracle {
    #[serde(with = "hex::serde")]
    secret: Vec<u8>,
    nonces: BTreeMap<String, NonceRecord>,
}

impl Oracle {
    pub fn generate() -> Result<Self> {
        Ok(Self {
            secret: random_scalar()?.to_repr().to_vec(),
            nonces: BTreeMap::new(),
        })
    }

    fn key(&self) -> Result<Scalar> {
        decode_scalar(&self.secret)
    }

    pub fn public_key(&self) -> Result<Vec<u8>> {
        encode_point(&(ProjectivePoint::GENERATOR * self.key()?))
    }

    /// Pre-commit the nonce R for a statement. Idempotent for the same statement.
    pub fn precommit(&mut self, statement: &Statement) -> Result<Vec<u8>> {
        let id = hex::encode(statement.message());
        if let Some(record) = self.nonces.get(&id) {
            return Ok(record.point.clone());
        }
        let k = random_scalar()?;
        let point = encode_point(&(ProjectivePoint::GENERATOR * k))?;
        self.nonces.insert(
            id,
            NonceRecord {
                statement: statement.clone(),
                secret: k.to_repr().to_vec(),
                point: point.clone(),
            },
        );
        Ok(point)
    }

    /// Sign `statement` with its pre-committed nonce `nonce_point`.
    /// Refuses any nonce bound to a different statement.
    pub fn sign(&self, statement: &Statement, nonce_point: &[u8]) -> Result<Attestation> {
        let record = self
            .nonces
            .values()
            .find(|r| r.point == nonce_point)
            .ok_or(HoldError::UnknownNonce)?;
        if record.statement != *statement {
            return Err(HoldError::NonceReuse);
        }
        let k = decode_scalar(&record.secret)?;
        let x = self.key()?;
        let r = ProjectivePoint::GENERATOR * k;
        let o = ProjectivePoint::GENERATOR * x;
        let s = k + challenge(&r, &o, statement)? * x;
        Ok(Attestation {
            nonce: record.point.clone(),
            s: s.to_repr().to_vec(),
        })
    }
}

// ---------------------------------------------------------------- ECIES layer

/// One encryption layer. `key_commitment = SHA256(domain || layer_key)`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Layer {
    #[serde(with = "hex::serde")]
    pub ephemeral: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub key_commitment: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub nonce: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub ciphertext: Vec<u8>,
}

impl Layer {
    fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::new();
        for field in [&self.ephemeral, &self.key_commitment, &self.nonce, &self.ciphertext] {
            out.extend((field.len() as u32).to_be_bytes());
            out.extend(field);
        }
        out
    }

    fn from_bytes(mut bytes: &[u8]) -> Result<Self> {
        let mut fields = Vec::new();
        for _ in 0..4 {
            if bytes.len() < 4 {
                return Err(enc("truncated layer"));
            }
            let len = u32::from_be_bytes(bytes[..4].try_into().unwrap()) as usize;
            bytes = &bytes[4..];
            if bytes.len() < len {
                return Err(enc("truncated layer"));
            }
            fields.push(bytes[..len].to_vec());
            bytes = &bytes[len..];
        }
        if !bytes.is_empty() {
            return Err(enc("trailing bytes in layer"));
        }
        let ciphertext = fields.pop().unwrap();
        let nonce = fields.pop().unwrap();
        let key_commitment = fields.pop().unwrap();
        let ephemeral = fields.pop().unwrap();
        Ok(Self { ephemeral, key_commitment, nonce, ciphertext })
    }
}

fn layer_key(shared: &ProjectivePoint, ephemeral: &[u8], recipient: &[u8], label: &[u8]) -> Result<[u8; 32]> {
    let ikm = encode_point(shared)?;
    let salt = [ephemeral, recipient].concat();
    let mut okm = [0u8; 32];
    Hkdf::<Sha256>::new(Some(&salt), &ikm)
        .expand(label, &mut okm)
        .map_err(enc)?;
    Ok(okm)
}

fn key_commitment(key: &[u8; 32]) -> Vec<u8> {
    sha256(&[KEY_COMMIT_DOMAIN, key].concat()).to_vec()
}

fn layer_aad(label: &[u8], layer_ephemeral: &[u8], recipient: &[u8], commitment: &[u8], context: &[u8; 32]) -> Vec<u8> {
    [label, layer_ephemeral, recipient, commitment, context].concat()
}

fn seal(recipient: &ProjectivePoint, label: &[u8], context: &[u8; 32], plaintext: &[u8]) -> Result<Layer> {
    let a = random_scalar()?;
    let ephemeral = encode_point(&(ProjectivePoint::GENERATOR * a))?;
    let recipient_bytes = encode_point(recipient)?;
    let key = layer_key(&(*recipient * a), &ephemeral, &recipient_bytes, label)?;
    let commitment = key_commitment(&key);
    let nonce = random_bytes::<12>()?;
    let aad = layer_aad(label, &ephemeral, &recipient_bytes, &commitment, context);
    let ciphertext = ChaCha20Poly1305::new(Key::from_slice(&key))
        .encrypt(Nonce::from_slice(&nonce), Payload { msg: plaintext, aad: &aad })
        .map_err(|_| HoldError::Decrypt)?;
    Ok(Layer { ephemeral, key_commitment: commitment, nonce: nonce.to_vec(), ciphertext })
}

fn open_with_key(key: &[u8; 32], layer: &Layer, recipient: &[u8], label: &[u8], context: &[u8; 32]) -> Result<Vec<u8>> {
    if key_commitment(key) != layer.key_commitment {
        return Err(HoldError::KeyCommitment);
    }
    if layer.nonce.len() != 12 {
        return Err(enc("nonce must be 12 bytes"));
    }
    let aad = layer_aad(label, &layer.ephemeral, recipient, &layer.key_commitment, context);
    ChaCha20Poly1305::new(Key::from_slice(key))
        .decrypt(Nonce::from_slice(&layer.nonce), Payload { msg: &layer.ciphertext, aad: &aad })
        .map_err(|_| HoldError::Decrypt)
}

/// Open with the recipient scalar; returns plaintext and the per-layer key.
fn open_with_scalar(secret: &Scalar, layer: &Layer, label: &[u8], context: &[u8; 32]) -> Result<(Vec<u8>, [u8; 32])> {
    let recipient = encode_point(&(ProjectivePoint::GENERATOR * *secret))?;
    let ephemeral = decode_point(&layer.ephemeral)?;
    let key = layer_key(&(ephemeral * *secret), &layer.ephemeral, &recipient, label)?;
    Ok((open_with_key(&key, layer, &recipient, label, context)?, key))
}

// ---------------------------------------------------------------- pledges

/// Everything a pledge is bound to. Published by Tsunagu before fans join.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PledgeContext {
    pub statement: Statement,
    #[serde(with = "hex::serde")]
    pub oracle_pubkey: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub oracle_nonce: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub creator_pubkey: Vec<u8>,
    /// h = sha256(p); the creator's hosted hold invoice uses exactly this hash.
    #[serde(with = "hex::serde")]
    pub payment_hash: Vec<u8>,
}

impl PledgeContext {
    fn digest(&self) -> [u8; 32] {
        sha256(
            &[
                PLEDGE_DOMAIN,
                &self.statement.message(),
                &self.oracle_pubkey,
                &self.oracle_nonce,
                &self.creator_pubkey,
                &self.payment_hash,
            ]
            .concat(),
        )
    }

    pub fn signature_point(&self) -> Result<ProjectivePoint> {
        signature_point(
            &decode_point(&self.oracle_pubkey)?,
            &decode_point(&self.oracle_nonce)?,
            &self.statement,
        )
    }
}

/// The only thing that leaves the fan's device.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pledge {
    pub context: PledgeContext,
    pub outer: Layer,
    /// Fan's pledge key (SEC1 compressed). Identifies the fan for blame.
    #[serde(with = "hex::serde")]
    pub fan_pubkey: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub fan_signature: Vec<u8>,
}

impl Pledge {
    fn signed_message(context: &PledgeContext, outer: &Layer) -> Vec<u8> {
        [PLEDGE_SIG_DOMAIN, &context.digest(), &outer.to_bytes()].concat()
    }

    pub fn verify_fan_signature(&self) -> Result<()> {
        let key = VerifyingKey::from_sec1_bytes(&self.fan_pubkey).map_err(|_| HoldError::FanSignature)?;
        let sig = Signature::from_slice(&self.fan_signature).map_err(|_| HoldError::FanSignature)?;
        key.verify(&Self::signed_message(&self.context, &self.outer), &sig)
            .map_err(|_| HoldError::FanSignature)
    }
}

/// Public inputs a fan needs to pledge (from Tsunagu's campaign record).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CampaignTerms {
    pub statement: Statement,
    #[serde(with = "hex::serde")]
    pub oracle_pubkey: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub oracle_nonce: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub creator_pubkey: Vec<u8>,
}

fn build_pledge(terms: &CampaignTerms, payment_hash: [u8; 32], sealed_secret: &[u8; 32], fan_key: &SigningKey) -> Result<Pledge> {
    decode_point(&terms.creator_pubkey)?;
    let context = PledgeContext {
        statement: terms.statement.clone(),
        oracle_pubkey: terms.oracle_pubkey.clone(),
        oracle_nonce: terms.oracle_nonce.clone(),
        creator_pubkey: terms.creator_pubkey.clone(),
        payment_hash: payment_hash.to_vec(),
    };
    let digest = context.digest();
    let inner = seal(&context.signature_point()?, INNER_LABEL, &digest, sealed_secret)?;
    let outer = seal(&decode_point(&context.creator_pubkey)?, OUTER_LABEL, &digest, &inner.to_bytes())?;
    let signature: Signature = fan_key.sign(&Pledge::signed_message(&context, &outer));
    Ok(Pledge {
        context,
        outer,
        fan_pubkey: fan_key.verifying_key().to_encoded_point(true).as_bytes().to_vec(),
        fan_signature: signature.to_bytes().to_vec(),
    })
}

fn fresh_fan_key() -> Result<SigningKey> {
    SigningKey::from_bytes(&random_scalar()?.to_repr()).map_err(enc)
}

/// Fan side: generate p, h = sha256(p), and the doubly encrypted pledge.
/// Returns p so the fan's device can keep it; only the pledge is sent anywhere.
pub fn fan_create_pledge(terms: &CampaignTerms) -> Result<([u8; 32], Pledge)> {
    let preimage = random_bytes::<32>()?;
    let pledge = build_pledge(terms, sha256(&preimage), &preimage, &fresh_fan_key()?)?;
    Ok((preimage, pledge))
}

/// Adversary simulation: a pledge whose ciphertext does not contain the preimage of
/// its payment hash. Returns the real preimage (which the cheating fan withholds).
#[cfg(any(test, feature = "adversary-sim"))]
pub fn adversary_bad_pledge(terms: &CampaignTerms) -> Result<([u8; 32], Pledge)> {
    let preimage = random_bytes::<32>()?;
    let decoy = random_bytes::<32>()?;
    let pledge = build_pledge(terms, sha256(&preimage), &decoy, &fresh_fan_key()?)?;
    Ok((preimage, pledge))
}

/// Proof that a fan's correctly signed pledge does not contain the secret for its hash.
/// Reveals only one per-ciphertext layer key, never the creator's private key.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlameProof {
    pub pledge: Pledge,
    pub attestation: Attestation,
    #[serde(with = "hex::serde")]
    pub outer_layer_key: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum OpenOutcome {
    Preimage {
        #[serde(with = "hex::serde")]
        preimage: Vec<u8>,
    },
    Blame { proof: BlameProof },
}

/// Creator side. Needs both the creator's secret key and a valid oracle attestation.
pub fn creator_open(pledge: &Pledge, creator_secret: &Scalar, attestation: &Attestation) -> Result<OpenOutcome> {
    pledge.verify_fan_signature()?;
    let ctx = &pledge.context;
    if attestation.nonce != ctx.oracle_nonce {
        return Err(HoldError::InvalidAttestation);
    }
    let s = verify_attestation(&ctx.oracle_pubkey, &ctx.statement, attestation)?;
    let digest = ctx.digest();
    let (inner_bytes, outer_key) = open_with_scalar(creator_secret, &pledge.outer, OUTER_LABEL, &digest)?;
    match inner_secret(&inner_bytes, &s, &digest, &ctx.payment_hash) {
        Some(preimage) => Ok(OpenOutcome::Preimage { preimage: preimage.to_vec() }),
        None => Ok(OpenOutcome::Blame {
            proof: BlameProof {
                pledge: pledge.clone(),
                attestation: attestation.clone(),
                outer_layer_key: outer_key.to_vec(),
            },
        }),
    }
}

fn inner_secret(inner_bytes: &[u8], s: &Scalar, digest: &[u8; 32], payment_hash: &[u8]) -> Option<[u8; 32]> {
    let inner = Layer::from_bytes(inner_bytes).ok()?;
    let (secret, _) = open_with_scalar(s, &inner, INNER_LABEL, digest).ok()?;
    let secret: [u8; 32] = secret.try_into().ok()?;
    (sha256(&secret).as_slice() == payment_hash).then_some(secret)
}

/// Anyone can check a blame proof. Ok(true) means the fan's own signed ciphertext,
/// opened with the committed layer key and the public oracle scalar, does not yield p.
pub fn verify_blame(proof: &BlameProof) -> Result<bool> {
    let pledge = &proof.pledge;
    pledge.verify_fan_signature()?;
    let ctx = &pledge.context;
    if proof.attestation.nonce != ctx.oracle_nonce {
        return Err(HoldError::InvalidAttestation);
    }
    let s = verify_attestation(&ctx.oracle_pubkey, &ctx.statement, &proof.attestation)?;
    let key: [u8; 32] = proof.outer_layer_key.as_slice().try_into().map_err(|_| enc("layer key must be 32 bytes"))?;
    let digest = ctx.digest();
    let inner_bytes = open_with_key(&key, &pledge.outer, &ctx.creator_pubkey, OUTER_LABEL, &digest)?;
    Ok(inner_secret(&inner_bytes, &s, &digest, &ctx.payment_hash).is_none())
}

/// Creator pledge key (secret stays in the caller; this is a plain value type).
const CREATOR_KEY_SALT: &[u8] = b"tsunagu/creator-pledge-key";
const CREATOR_KEY_INFO: &[u8] = b"v1";

pub struct CreatorKey {
    secret: Scalar,
}

impl CreatorKey {
    pub fn generate() -> Result<Self> {
        Ok(Self { secret: random_scalar()? })
    }
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        Ok(Self { secret: decode_scalar(bytes)? })
    }
    /// The creator's pledge key, derived from her pocket's root secret, so that it survives
    /// reloads and is restored by the recovery kit without being stored anywhere itself.
    /// HKDF-SHA256 with a fixed label; a counter is mixed in on the (negligible) chance the
    /// output is not a valid non-zero scalar.
    pub fn derive_from_root(root_secret: &[u8]) -> Result<Self> {
        let hk = Hkdf::<Sha256>::new(Some(CREATOR_KEY_SALT), root_secret);
        for counter in 0u8..=255 {
            let mut okm = [0u8; 32];
            hk.expand(&[CREATOR_KEY_INFO, &[counter]].concat(), &mut okm).map_err(|_| HoldError::InvalidKey)?;
            if let Some(s) = Option::<Scalar>::from(Scalar::from_repr(FieldBytes::from(okm))) {
                if !bool::from(s.is_zero()) {
                    return Ok(Self { secret: s });
                }
            }
        }
        Err(HoldError::InvalidKey)
    }
    pub fn public_key(&self) -> Result<Vec<u8>> {
        encode_point(&(ProjectivePoint::GENERATOR * self.secret))
    }
    pub fn open(&self, pledge: &Pledge, attestation: &Attestation) -> Result<OpenOutcome> {
        creator_open(pledge, &self.secret, attestation)
    }
}

#[cfg(test)]
mod tests;
