//! Spike: expose the hosted-LSP creator wallet flow of `fiber-lsp-sdk` to a browser.
//!
//! Scope (spike, not production):
//! - Signer state lives in `MemoryStore` (lost on reload). Production needs an
//!   IndexedDB `SignerStore` serialized with Web Locks.
//! - Networking stays in JavaScript. The page installs `globalThis.tsunaguHost`
//!   with three async functions that this module imports.
//! - Funding verification is done here in Rust against an independent CKB
//!   `get_live_cell` lookup supplied by the host (ported from
//!   `tests/fiber-lsp-sdk-agent`).

use std::{cell::RefCell, rc::Rc};

use ckb_types::prelude::*;
use fiber_json_types::{
    ChannelSigningStatus, OpenChannelWithExternalFundingParams,
    OpenChannelWithExternalFundingResult, RegisterLspTenantResult,
};
use fiber_lsp_sdk::{
    json::open_material_to_rpc, HostedSession, HostedSessionState, MemoryStore, OpeningNetwork,
    PendingRequest, ProcessOutcome, RootSigner, SessionError, SubmitParams,
};
use fiber_types::Hash256;
use serde_json::json;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::future_to_promise;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = openChannelWithExternalFunding, catch)]
    async fn host_open_channel(token: String, request_json: String) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = getLiveCell, catch)]
    async fn host_get_live_cell(out_point_json: String) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = saveSession, catch)]
    async fn host_save_session(state_json: String) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = storeGet, catch)]
    async fn host_store_get(key_hex: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = storeInsertIfAbsent, catch)]
    async fn host_store_insert_if_absent(key_hex: String, value_hex: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = storeCompareAndSwap, catch)]
    async fn host_store_cas(key_hex: String, expected_hex: JsValue, value_hex: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = storePut, catch)]
    async fn host_store_put(key_hex: String, value_hex: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = storeDelete, catch)]
    async fn host_store_delete(key_hex: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = storeDump, catch)]
    async fn host_store_dump() -> Result<JsValue, JsValue>;
    /// JSON-RPC to the wallet's own CKB source. Must never be routed through the LSP.
    #[wasm_bindgen(js_namespace = tsunaguHost, js_name = ckbCall, catch)]
    async fn host_ckb_call(method: String, params_json: String) -> Result<JsValue, JsValue>;
}


// ---- Independent on-chain verification for settlement (T-17) ----
// Ported from tests/fiber-lsp-sdk-agent/src/chain.rs. Trusted deps come from the genesis
// block, checked byte for byte against contract binaries the wallet ships with.

thread_local! {
    static TRUSTED_DEPS: std::cell::RefCell<Option<(Vec<ckb_types::packed::CellDep>, Vec<ckb_types::packed::CellDep>)>> =
        const { std::cell::RefCell::new(None) };
    /// Token assets this pocket trusts, each with the cell deps its type script needs (verified
    /// live on the wallet's own chain source by `configureAssets`).
    static TRUSTED_ASSETS: std::cell::RefCell<Vec<(ckb_types::packed::Script, Vec<ckb_types::packed::CellDep>)>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

fn funding_deps() -> Option<Vec<ckb_types::packed::CellDep>> {
    TRUSTED_DEPS.with(|d| d.borrow().as_ref().map(|(f, _)| f.clone()))
}

fn settlement_deps() -> Option<Vec<ckb_types::packed::CellDep>> {
    TRUSTED_DEPS.with(|d| d.borrow().as_ref().map(|(_, s)| s.clone()))
}

/// The trusted deps of a token's type script; an unknown token has none and is refused.
fn asset_deps(asset: &ckb_types::packed::Script) -> Result<Vec<ckb_types::packed::CellDep>, String> {
    TRUSTED_ASSETS.with(|a| {
        a.borrow()
            .iter()
            .find(|(script, _)| script == asset)
            .map(|(_, deps)| deps.clone())
            .ok_or_else(|| "this token is not one the pocket trusts (call configureAssets)".to_string())
    })
}

/// The deps a commitment transaction spending the funding cell carries: the funding lock's, then
/// the token's for a token channel (fiber-lib `get_cell_deps(vec![FundingLock], udt)`).
fn commitment_deps(asset: Option<&ckb_types::packed::Script>) -> Result<Option<Vec<ckb_types::packed::CellDep>>, String> {
    let Some(mut deps) = funding_deps() else { return Ok(None) };
    if let Some(asset) = asset {
        deps.extend(asset_deps(asset)?);
    }
    Ok(Some(deps))
}

async fn committed_tx(hash: &ckb_types::packed::Byte32)
    -> Result<(ckb_jsonrpc_types::TransactionView, ckb_jsonrpc_types::HeaderView), String> {
    let h: ckb_types::H256 = hash.unpack();
    let result: serde_json::Value = ckb_call("get_transaction", json!([h])).await.map_err(|e| format!("{e:?}"))?;
    if result["tx_status"]["status"] != "committed" {
        return Err("transaction is not committed".into());
    }
    let tx: ckb_jsonrpc_types::TransactionView =
        serde_json::from_value(result["transaction"].clone()).map_err(|e| e.to_string())?;
    let header: ckb_jsonrpc_types::HeaderView =
        ckb_call("get_header", json!([result["tx_status"]["block_hash"]])).await.map_err(|e| format!("{e:?}"))?;
    let canonical: ckb_jsonrpc_types::HeaderView =
        ckb_call("get_header_by_number", json!([header.inner.number])).await.map_err(|e| format!("{e:?}"))?;
    if canonical.hash != header.hash {
        return Err("transaction was reorganized out".into());
    }
    let packed: ckb_types::packed::Transaction = tx.inner.clone().into();
    if packed.calc_tx_hash() != h.pack() || tx.hash != h {
        return Err("transaction hash mismatch".into());
    }
    Ok((tx, header))
}

fn matches_commitment(source: Hash256, tx: &ckb_types::packed::Transaction,
                      deps: Option<&[ckb_types::packed::CellDep]>) -> bool {
    if tx.calc_tx_hash() == ckb_types::packed::Byte32::from(source) {
        return true;
    }
    Hash256::from(fiber_types::compute_tx_message(tx)) == source
        && deps.is_some_and(|d| tx.raw().cell_deps().into_iter().collect::<Vec<_>>() == d)
}

/// Output zero of a committed transaction, with its data.
fn output_zero(tx: &ckb_types::packed::Transaction) -> Result<(ckb_types::packed::CellOutput, Vec<u8>), String> {
    let raw = tx.raw();
    let output = raw.outputs().get(0).ok_or("missing commitment output")?;
    let data = raw.outputs_data().get(0).ok_or("missing commitment data")?.raw_data().to_vec();
    Ok((output, data))
}

/// Walk from the cell at `outpoint` back to the commitment `source` the pocket signed: every link
/// must be a valid successor of its parent (same contract and channel, same asset, never more
/// tokens), and the signed commitment must hold exactly the channel's `asset` (None = plain CKB).
async fn chain_lineage(
    source: Hash256,
    outpoint: &ckb_types::packed::OutPoint,
    asset: Option<&ckb_types::packed::Script>,
) -> Result<(), String> {
    use tsunagu_pocket_chain::lineage::{check_descendant, check_source};
    if outpoint.index() != 0u32.pack() {
        return Err("commitment must be output zero".into());
    }
    let deps = commitment_deps(asset)?;
    let mut current = outpoint.clone();
    for _ in 0..128 {
        let (tx, _) = committed_tx(&current.tx_hash()).await?;
        let packed: ckb_types::packed::Transaction = tx.inner.clone().into();
        let (output, data) = output_zero(&packed)?;
        if matches_commitment(source, &packed, deps.as_deref()) {
            return check_source(&output, &data, asset);
        }
        let parent = packed.raw().inputs().get(0).ok_or("missing ancestor")?.previous_output();
        if parent.index() != 0u32.pack() {
            return Err("ancestor must be output zero".into());
        }
        let (previous, _) = committed_tx(&parent.tx_hash()).await?;
        let previous: ckb_types::packed::Transaction = previous.inner.into();
        let (previous_output, previous_data) = output_zero(&previous)?;
        check_descendant(&output, &data, &previous_output, &previous_data)?;
        current = parent;
    }
    Err("commitment ancestry exceeds limit".into())
}

fn epoch_mature(tip: u64, origin: Option<u64>, delay: u64) -> Result<bool, String> {
    let fraction = |value: u64| -> Result<(u128, u128), String> {
        let e = ckb_types::core::EpochNumberWithFraction::from_full_value(value);
        if !(e.length() > 0 && e.index() < e.length()) {
            return Err("invalid epoch fraction".into());
        }
        let den = u128::from(e.length());
        Ok((u128::from(e.number()) * den + u128::from(e.index()), den))
    };
    let (t, td) = fraction(tip)?;
    let (d, dd) = fraction(delay)?;
    let (o, od) = origin.map(fraction).transpose()?.unwrap_or((0, 1));
    Ok(t * dd * od >= (d * od + o * dd) * td)
}

async fn chain_maturity(inputs: &[ckb_types::packed::CellInput]) -> Result<(), String> {
    let tip: ckb_jsonrpc_types::HeaderView = ckb_call("get_tip_header", json!([])).await.map_err(|e| format!("{e:?}"))?;
    let median: ckb_jsonrpc_types::Uint64 =
        ckb_call("get_block_median_time", json!([tip.hash])).await.map_err(|e| format!("{e:?}"))?;
    for input in inputs {
        let since: u64 = input.since().unpack();
        if since == 0 {
            continue;
        }
        if since & 0x1f00_0000_0000_0000 != 0 {
            return Err("invalid since flags".into());
        }
        let relative = since >> 63 != 0;
        let value = since & 0x00ff_ffff_ffff_ffff;
        let origin = if relative { Some(committed_tx(&input.previous_output().tx_hash()).await?.1) } else { None };
        let mature = match (since >> 61) & 3 {
            0 => origin.as_ref().map_or(Some(value), |h| h.inner.number.value().checked_add(value))
                .is_some_and(|required| tip.inner.number.value() >= required),
            1 => epoch_mature(tip.inner.epoch.value(), origin.as_ref().map(|h| h.inner.epoch.value()), value)?,
            2 => {
                if relative {
                    return Err("relative timestamp since is not supported".into());
                }
                value.checked_mul(1000).is_some_and(|required| median.value() >= required)
            }
            _ => return Err("invalid since metric".into()),
        };
        if !mature {
            return Err("input since is not mature".into());
        }
    }
    Ok(())
}

/// Verify the genesis contracts against the wallet's own copies and record trusted deps.
#[wasm_bindgen(js_name = configureChain)]
pub fn configure_chain(auth: Vec<u8>, funding_lock: Vec<u8>, commitment_lock: Vec<u8>) -> js_sys::Promise {
    future_to_promise(async move {
        let genesis: ckb_jsonrpc_types::BlockView =
            ckb_call("get_block_by_number", json!(["0x0"])).await.map_err(|e| JsValue::from_str(&format!("{e:?}")))?;
        let cells = genesis.transactions.first().ok_or_else(|| JsValue::from_str("missing genesis cells"))?;
        for (index, name, bytes) in [(5usize, "auth", &auth), (6, "funding-lock", &funding_lock), (7, "commitment-lock", &commitment_lock)] {
            let on_chain = cells.inner.outputs_data.get(index).ok_or_else(|| JsValue::from_str("missing contract"))?;
            if on_chain.as_bytes() != bytes.as_slice() {
                return Err(JsValue::from_str(&format!("genesis contract differs from the wallet's {name}")));
            }
        }
        let dep = |hash: ckb_types::H256, index: u32, kind: u8| {
            ckb_types::packed::CellDep::new_builder()
                .out_point(ckb_types::packed::OutPoint::new_builder().tx_hash(hash.pack()).index(index).build())
                .dep_type(kind)
                .build()
        };
        let group = genesis.transactions.get(1).ok_or_else(|| JsValue::from_str("missing genesis dep group"))?.hash.clone();
        let funding = vec![dep(cells.hash.clone(), 6, 0), dep(cells.hash.clone(), 5, 0)];
        let settlement = vec![dep(cells.hash.clone(), 7, 0), dep(cells.hash.clone(), 5, 0), dep(group, 0, 1)];
        TRUSTED_DEPS.with(|d| *d.borrow_mut() = Some((funding, settlement)));
        Ok(JsValue::TRUE)
    })
}

/// One deployed contract cell to trust, and what it must prove on chain: the hash of its type
/// script (a type-id contract) or of its data (a code cell referenced by out point).
#[derive(serde::Deserialize)]
struct DeployedDep {
    tx_hash: ckb_types::H256,
    index: u32,
    /// 0 = code, 1 = dep group.
    dep_type: u8,
    type_hash: Option<ckb_types::H256>,
    data_hash: Option<ckb_types::H256>,
}

/// Fetch each listed contract cell through the wallet's own chain source; it must be live and
/// match its expected type hash or data hash before it is trusted as a dep.
async fn verify_deps(specs: Vec<DeployedDep>) -> Result<Vec<ckb_types::packed::CellDep>, JsValue> {
    let mut deps = Vec::new();
    for d in specs {
        let cell: serde_json::Value = ckb_call("get_live_cell", json!([{ "tx_hash": d.tx_hash, "index": format!("{:#x}", d.index) }, true]))
            .await
            .map_err(|e| JsValue::from_str(&format!("{e:?}")))?;
        if cell["status"] != "live" {
            return Err(JsValue::from_str("a contract cell is not live"));
        }
        if let Some(expected) = d.type_hash {
            let script: ckb_jsonrpc_types::Script = serde_json::from_value(cell["cell"]["output"]["type"].clone())
                .map_err(|_| JsValue::from_str("contract cell has no type script"))?;
            let packed: ckb_types::packed::Script = script.into();
            let actual: ckb_types::H256 = packed.calc_script_hash().unpack();
            if actual != expected {
                return Err(JsValue::from_str("contract cell's type hash differs from the expected contract"));
            }
        }
        if let Some(expected) = d.data_hash {
            let content = cell["cell"]["data"]["content"].as_str().ok_or_else(|| JsValue::from_str("contract cell has no data"))?;
            let bytes = hex::decode(content.trim_start_matches("0x")).map_err(|_| JsValue::from_str("bad contract data"))?;
            let actual: ckb_types::H256 = ckb_types::packed::CellOutput::calc_data_hash(&bytes).unpack();
            if actual != expected {
                return Err(JsValue::from_str("contract cell's code differs from the expected contract"));
            }
        }
        deps.push(
            ckb_types::packed::CellDep::new_builder()
                .out_point(ckb_types::packed::OutPoint::new_builder().tx_hash(d.tx_hash.pack()).index(d.index).build())
                .dep_type(d.dep_type)
                .build(),
        );
    }
    Ok(deps)
}

/// Testnet and mainnet (ADR-14 recovery): the channel contracts live in deployed cells, not in
/// genesis. Each listed cell is fetched through the wallet's own chain source and must be live and
/// match its expected hash before it is trusted; the lists are funding deps and settlement deps.
/// The settlement list may carry, third, the sighash dep group the fee reserve's lock needs.
#[wasm_bindgen(js_name = configureDeployed)]
pub fn configure_deployed(funding_json: String, settlement_json: String) -> js_sys::Promise {
    future_to_promise(async move {
        let parse = |raw: &str| -> Result<Vec<DeployedDep>, JsValue> {
            serde_json::from_str(raw).map_err(|e| JsValue::from_str(&format!("bad dep list: {e}")))
        };
        let funding = verify_deps(parse(&funding_json)?).await?;
        let settlement = verify_deps(parse(&settlement_json)?).await?;
        TRUSTED_DEPS.with(|d| *d.borrow_mut() = Some((funding, settlement)));
        Ok(JsValue::TRUE)
    })
}

/// One token the pocket may hold a channel in: its exact type script and the contract cells its
/// type script needs, each verified like `configureDeployed`'s.
#[derive(serde::Deserialize)]
struct TrustedAsset {
    script: ckb_jsonrpc_types::Script,
    cell_deps: Vec<DeployedDep>,
}

/// Trust these tokens (replacing any earlier list). A token whose code cell is not live or not
/// the expected code is refused, so the pocket never builds on an unverified token contract.
#[wasm_bindgen(js_name = configureAssets)]
pub fn configure_assets(assets_json: String) -> js_sys::Promise {
    future_to_promise(async move {
        let assets: Vec<TrustedAsset> =
            serde_json::from_str(&assets_json).map_err(|e| JsValue::from_str(&format!("bad asset list: {e}")))?;
        let mut trusted = Vec::new();
        for asset in assets {
            if asset.cell_deps.is_empty() {
                return Err(JsValue::from_str("a token needs at least one verified cell dep"));
            }
            let deps = verify_deps(asset.cell_deps).await?;
            trusted.push((asset.script.into(), deps));
        }
        TRUSTED_ASSETS.with(|a| *a.borrow_mut() = trusted);
        Ok(JsValue::TRUE)
    })
}

// ---- Independent chain source (T-2) ----

fn chain_err(error: impl std::fmt::Debug) -> fiber_lsp_sdk::SignerError {
    fiber_lsp_sdk::SignerError::InvalidContent(format!("independent chain verification: {error:?}"))
}

async fn ckb_call<T: serde::de::DeserializeOwned>(
    method: &str,
    params: serde_json::Value,
) -> Result<T, fiber_lsp_sdk::SignerError> {
    let raw = host_ckb_call(method.to_string(), params.to_string())
        .await
        .map_err(chain_err)?;
    let text = raw.as_string().ok_or_else(|| chain_err("host returned a non-string"))?;
    serde_json::from_str(&text).map_err(chain_err)
}

/// Reads live cells and median time from the wallet's chosen CKB RPC (or light client), and
/// walks commitment lineage for on-chain settlement. `asset` is the channel's approved asset
/// (None for plain CKB): lineage fails unless the signed commitment holds exactly that asset.
#[derive(Default)]
struct HostChain {
    asset: Option<ckb_types::packed::Script>,
}

#[async_trait::async_trait(?Send)]
impl fiber_lsp_sdk::ChainVerifier for HostChain {
    async fn live_cell(
        &self,
        outpoint: &ckb_types::packed::OutPoint,
    ) -> Result<fiber_lsp_sdk::VerifiedCell, fiber_lsp_sdk::SignerError> {
        let point: ckb_jsonrpc_types::OutPoint = outpoint.clone().into();
        let result: ckb_jsonrpc_types::CellWithStatus =
            ckb_call("get_live_cell", json!([point, true])).await?;
        if result.status != "live" {
            return Err(chain_err(format!("funding cell status is {}", result.status)));
        }
        let cell = result.cell.ok_or_else(|| chain_err("missing live cell"))?;
        Ok(fiber_lsp_sdk::VerifiedCell {
            output: cell.output.into(),
            data: cell
                .data
                .ok_or_else(|| chain_err("missing cell data"))?
                .content
                .into_bytes()
                .to_vec(),
        })
    }

    async fn verify_commitment_lineage(
        &self,
        source: Hash256,
        outpoint: &ckb_types::packed::OutPoint,
    ) -> Result<(), fiber_lsp_sdk::SignerError> {
        chain_lineage(source, outpoint, self.asset.as_ref()).await.map_err(chain_err)
    }

    async fn verify_maturity(
        &self,
        inputs: &[ckb_types::packed::CellInput],
    ) -> Result<(), fiber_lsp_sdk::SignerError> {
        chain_maturity(inputs).await.map_err(chain_err)
    }

    async fn median_time_ms(&self) -> Result<u64, fiber_lsp_sdk::SignerError> {
        let tip: ckb_jsonrpc_types::HeaderView = ckb_call("get_tip_header", json!([])).await?;
        let time: ckb_jsonrpc_types::Uint64 =
            ckb_call("get_block_median_time", json!([tip.hash])).await?;
        Ok(time.value())
    }
}

// ---- Provable-condition holds (T-14) ----

/// Anyone can check a filled order's proof: the oracle's signature (R, s) on the statement
/// "campaign X reached its target by its deadline", under the oracle key O. The same check the
/// pocket runs before opening pledges (tsunagu_holds::verify_attestation).
#[wasm_bindgen(js_name = verifyAttestation)]
pub fn verify_attestation(oracle_pubkey_hex: &str, statement_json: &str, attestation_json: &str) -> Result<bool, JsValue> {
    let oracle = hex::decode(oracle_pubkey_hex.trim_start_matches("0x")).map_err(js_err)?;
    let statement: tsunagu_holds::Statement = serde_json::from_str(statement_json).map_err(js_err)?;
    let attestation: tsunagu_holds::Attestation = serde_json::from_str(attestation_json).map_err(js_err)?;
    Ok(tsunagu_holds::verify_attestation(&oracle, &statement, &attestation).is_ok())
}

#[wasm_bindgen(js_name = fanCreatePledge)]
pub fn fan_create_pledge(terms_json: &str) -> Result<String, JsValue> {
    let terms: tsunagu_holds::CampaignTerms = serde_json::from_str(terms_json).map_err(js_err)?;
    let (preimage, pledge) = tsunagu_holds::fan_create_pledge(&terms).map_err(js_err)?;
    Ok(json!({
        "preimage": hex::encode(preimage),
        "payment_hash": hex::encode(&pledge.context.payment_hash),
        "pledge": pledge,
    })
    .to_string())
}

/// Adversary simulation for the wrong-ciphertext scenario (spike only).
#[wasm_bindgen(js_name = fanCreateBadPledge)]
pub fn fan_create_bad_pledge(terms_json: &str) -> Result<String, JsValue> {
    let terms: tsunagu_holds::CampaignTerms = serde_json::from_str(terms_json).map_err(js_err)?;
    let (preimage, pledge) = tsunagu_holds::adversary_bad_pledge(&terms).map_err(js_err)?;
    Ok(json!({
        "preimage": hex::encode(preimage),
        "payment_hash": hex::encode(&pledge.context.payment_hash),
        "pledge": pledge,
    })
    .to_string())
}

#[wasm_bindgen(js_name = verifyBlame)]
pub fn verify_blame(proof_json: &str) -> Result<bool, JsValue> {
    let proof: tsunagu_holds::BlameProof = serde_json::from_str(proof_json).map_err(js_err)?;
    tsunagu_holds::verify_blame(&proof).map_err(js_err)
}

/// S for a pledge context, computable before any oracle signature exists.
#[wasm_bindgen(js_name = signaturePoint)]
pub fn signature_point(terms_json: &str) -> Result<String, JsValue> {
    let t: tsunagu_holds::CampaignTerms = serde_json::from_str(terms_json).map_err(js_err)?;
    let point = tsunagu_holds::signature_point(
        &tsunagu_holds::decode_point(&t.oracle_pubkey).map_err(js_err)?,
        &tsunagu_holds::decode_point(&t.oracle_nonce).map_err(js_err)?,
        &t.statement,
    )
    .map_err(js_err)?;
    Ok(hex::encode(tsunagu_holds::encode_point(&point).map_err(js_err)?))
}

/// Creator's pledge key; the secret never leaves WASM memory.
#[wasm_bindgen]
pub struct CreatorPledgeKey {
    key: tsunagu_holds::CreatorKey,
}

#[wasm_bindgen]
impl CreatorPledgeKey {
    pub fn generate() -> Result<CreatorPledgeKey, JsValue> {
        Ok(CreatorPledgeKey { key: tsunagu_holds::CreatorKey::generate().map_err(js_err)? })
    }

    /// The creator's pledge key derived from her pocket's root secret (hex). It is never stored:
    /// the root already is, and the recovery kit carries the root.
    #[wasm_bindgen(js_name = fromRoot)]
    pub fn from_root(root_hex: &str) -> Result<CreatorPledgeKey, JsValue> {
        let root = hex::decode(root_hex).map_err(js_err)?;
        Ok(CreatorPledgeKey { key: tsunagu_holds::CreatorKey::derive_from_root(&root).map_err(js_err)? })
    }

    #[wasm_bindgen(js_name = publicKey)]
    pub fn public_key(&self) -> Result<String, JsValue> {
        Ok(hex::encode(self.key.public_key().map_err(js_err)?))
    }

    /// Returns `{"outcome":"preimage",...}` or `{"outcome":"blame",...}`; throws when it
    /// cannot open (no valid attestation, wrong key, tampered or unsigned pledge).
    pub fn open(&self, pledge_json: &str, attestation_json: &str) -> Result<String, JsValue> {
        let pledge: tsunagu_holds::Pledge = serde_json::from_str(pledge_json).map_err(js_err)?;
        let att: tsunagu_holds::Attestation =
            serde_json::from_str(attestation_json).map_err(js_err)?;
        let outcome = self.key.open(&pledge, &att).map_err(js_err)?;
        serde_json::to_string(&outcome).map_err(js_err)
    }
}

fn js_err(error: impl std::fmt::Display) -> JsValue {
    JsError::new(&error.to_string()).into()
}

fn session_err(error: impl std::fmt::Debug) -> SessionError {
    SessionError::Invalid(format!("{error:?}"))
}

fn js_string(value: JsValue) -> Result<String, SessionError> {
    value
        .as_string()
        .ok_or_else(|| SessionError::Invalid("host returned a non-string value".into()))
}

fn parse_hash(hex_str: &str) -> Result<Hash256, JsValue> {
    let bytes = hex::decode(hex_str.trim_start_matches("0x")).map_err(js_err)?;
    let array: [u8; 32] = bytes
        .try_into()
        .map_err(|_| js_err("expected a 32-byte hex hash"))?;
    Ok(Hash256::from(array))
}

fn parse_pubkey(hex_str: &str) -> Result<fiber_types::Pubkey, JsValue> {
    let bytes = hex::decode(hex_str.trim_start_matches("0x")).map_err(js_err)?;
    let key = secp256k1::PublicKey::from_slice(&bytes).map_err(js_err)?;
    Ok(key.into())
}

// ---- Host-backed adapters (zero-sized, so they satisfy the SDK's `Sync` bound) ----

struct HostOpening;

#[async_trait::async_trait(?Send)]
impl fiber_lsp_sdk::TenantOpeningRpc for HostOpening {
    async fn open_channel_with_external_funding(
        &self,
        token: &str,
        request: OpenChannelWithExternalFundingParams,
    ) -> Result<OpenChannelWithExternalFundingResult, SessionError> {
        let body = serde_json::to_string(&request).map_err(session_err)?;
        let raw = host_open_channel(token.to_string(), body)
            .await
            .map_err(session_err)?;
        serde_json::from_str(&js_string(raw)?).map_err(session_err)
    }
}

struct HostPersistence;

#[async_trait::async_trait(?Send)]
impl fiber_lsp_sdk::OpeningPersistence for HostPersistence {
    async fn save_session(&self, state: &HostedSessionState) -> Result<(), SessionError> {
        let body = serde_json::to_string(state).map_err(session_err)?;
        host_save_session(body).await.map_err(session_err)?;
        Ok(())
    }
}

/// Wallet-side funding check: resolves every input through an independent CKB
/// source and bounds the wallet debit to the approved contribution plus fee.
struct HostFundingVerifier;

#[async_trait::async_trait(?Send)]
impl fiber_lsp_sdk::FundingVerifier for HostFundingVerifier {
    async fn verify_funding(
        &self,
        request: &OpenChannelWithExternalFundingParams,
        result: &OpenChannelWithExternalFundingResult,
    ) -> Result<Vec<ckb_types::packed::OutPoint>, SessionError> {
        let invalid = |m: &str| SessionError::Invalid(m.to_string());
        let token_amount = |data: &[u8]| -> Result<u128, SessionError> {
            Ok(u128::from_le_bytes(data.try_into().map_err(|_| {
                invalid("funding token data must contain 16 bytes")
            })?))
        };
        let mut inputs = Vec::new();
        let mut wallet_capacity = 0u128;
        let mut wallet_tokens = 0u128;
        for input in &result.unsigned_funding_tx.inputs {
            let out_point = serde_json::to_string(&input.previous_output).map_err(session_err)?;
            let raw = host_get_live_cell(out_point).await.map_err(session_err)?;
            let body: serde_json::Value =
                serde_json::from_str(&js_string(raw)?).map_err(session_err)?;
            if body["status"] != "live" {
                return Err(invalid("funding input is not independently live"));
            }
            let output: ckb_jsonrpc_types::CellOutput =
                serde_json::from_value(body["cell"]["output"].clone()).map_err(session_err)?;
            if output.lock == request.funding_lock_script {
                wallet_capacity += u128::from(output.capacity.value());
                if output.type_.is_some() {
                    if output.type_ != request.funding_udt_type_script {
                        return Err(invalid("funding spends an unapproved wallet asset"));
                    }
                    let data: ckb_jsonrpc_types::JsonBytes =
                        serde_json::from_value(body["cell"]["data"]["content"].clone())
                            .map_err(session_err)?;
                    wallet_tokens = wallet_tokens
                        .checked_add(token_amount(data.as_bytes())?)
                        .ok_or_else(|| invalid("funding token input overflow"))?;
                }
            }
            inputs.push(input.previous_output.clone().into());
        }
        let tx = &result.unsigned_funding_tx;
        let change: u128 = tx
            .outputs
            .iter()
            .skip(1)
            .filter(|output| output.lock == request.funding_lock_script)
            .map(|output| u128::from(output.capacity.value()))
            .sum();
        if request.funding_udt_type_script.is_some() {
            let mut token_change = 0u128;
            for (output, data) in tx.outputs.iter().zip(&tx.outputs_data).skip(1) {
                if output.lock == request.funding_lock_script
                    && output.type_ == request.funding_udt_type_script
                {
                    token_change = token_change
                        .checked_add(token_amount(data.as_bytes())?)
                        .ok_or_else(|| invalid("funding token change overflow"))?;
                }
            }
            if wallet_tokens.checked_sub(token_change) != Some(request.funding_amount) {
                return Err(invalid("funding token debit differs from approved amount"));
            }
        }
        let contribution = if request.funding_udt_type_script.is_some() {
            tsunagu_pocket_chain::opening::token_channel_reserve(
                result
                    .opening_context
                    .as_ref()
                    .ok_or_else(|| invalid("opening response is missing opening_context"))?
                    .local_reserved_ckb_amount,
            )
            .map_err(|m| invalid(m))?
        } else {
            request.funding_amount
        };
        let packed: ckb_types::packed::Transaction = tx.clone().into();
        let max_fee = u128::from(request.funding_fee_rate.unwrap_or(1000))
            * (packed.serialized_size_in_block() as u128 + 1024)
            / 1000;
        let debit = wallet_capacity
            .checked_sub(change)
            .ok_or_else(|| invalid("invalid wallet change"))?;
        if debit < contribution || debit > contribution + max_fee {
            return Err(invalid(
                "funding wallet debit exceeds approved contribution and fee",
            ));
        }
        Ok(inputs)
    }
}


// ---- Durable signer store (T-3) ----


#[derive(Debug)]
pub struct PocketStoreError(String);
impl std::fmt::Display for PocketStoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
fn store_err(e: impl std::fmt::Debug) -> PocketStoreError {
    PocketStoreError(format!("{e:?}"))
}

/// Memory for tests and recovery restores; Idb for a real pocket (delegates to IndexedDB).
#[derive(Clone)]
pub enum PocketStore {
    Memory(MemoryStore),
    Idb,
}

fn js_bool(v: JsValue) -> Result<bool, PocketStoreError> {
    v.as_bool().ok_or_else(|| PocketStoreError("store host returned a non-boolean".into()))
}

#[async_trait::async_trait(?Send)]
impl fiber_lsp_sdk::SignerStore for PocketStore {
    type Error = PocketStoreError;

    async fn get(&self, key: &[u8]) -> Result<Option<Vec<u8>>, Self::Error> {
        match self {
            PocketStore::Memory(m) => m.get(key).await.map_err(store_err),
            PocketStore::Idb => {
                let v = host_store_get(hex::encode(key)).await.map_err(store_err)?;
                if v.is_null() || v.is_undefined() {
                    return Ok(None);
                }
                let h = v.as_string().ok_or_else(|| PocketStoreError("store host returned a non-string".into()))?;
                hex::decode(h).map(Some).map_err(store_err)
            }
        }
    }

    async fn insert_if_absent(&self, key: &[u8], value: &[u8]) -> Result<bool, Self::Error> {
        match self {
            PocketStore::Memory(m) => m.insert_if_absent(key, value).await.map_err(store_err),
            PocketStore::Idb => js_bool(host_store_insert_if_absent(hex::encode(key), hex::encode(value)).await.map_err(store_err)?),
        }
    }

    async fn compare_and_swap(&self, key: &[u8], expected: Option<&[u8]>, replacement: &[u8]) -> Result<bool, Self::Error> {
        match self {
            PocketStore::Memory(m) => m.compare_and_swap(key, expected, replacement).await.map_err(store_err),
            PocketStore::Idb => {
                let exp = expected.map(|e| JsValue::from_str(&hex::encode(e))).unwrap_or(JsValue::NULL);
                js_bool(host_store_cas(hex::encode(key), exp, hex::encode(replacement)).await.map_err(store_err)?)
            }
        }
    }

    async fn put(&self, key: &[u8], value: &[u8]) -> Result<(), Self::Error> {
        match self {
            PocketStore::Memory(m) => m.put(key, value).await.map_err(store_err),
            PocketStore::Idb => host_store_put(hex::encode(key), hex::encode(value)).await.map(|_| ()).map_err(store_err),
        }
    }

    async fn delete(&self, key: &[u8]) -> Result<(), Self::Error> {
        match self {
            PocketStore::Memory(m) => m.delete(key).await.map_err(store_err),
            PocketStore::Idb => host_store_delete(hex::encode(key)).await.map(|_| ()).map_err(store_err),
        }
    }
}

impl PocketStore {
    /// All entries, serialized the way MemoryStore snapshots are (for the recovery kit).
    async fn snapshot(&self) -> Result<Vec<u8>, PocketStoreError> {
        match self {
            PocketStore::Memory(m) => m.snapshot().map_err(store_err),
            PocketStore::Idb => {
                let dump = host_store_dump().await.map_err(store_err)?;
                let text = dump.as_string().ok_or_else(|| PocketStoreError("store dump is not a string".into()))?;
                let pairs: Vec<(String, String)> = serde_json::from_str(&text).map_err(store_err)?;
                let mut map = std::collections::BTreeMap::new();
                for (k, v) in pairs {
                    map.insert(hex::decode(k).map_err(store_err)?, hex::decode(v).map_err(store_err)?);
                }
                bincode::serialize(&map).map_err(store_err)
            }
        }
    }
}

async fn futures_snapshot(store: &PocketStore) -> Result<Vec<u8>, JsValue> {
    store.snapshot().await.map_err(js_err)
}

// ---- Fee reserve ----

/** What one watchtower request came to. */
enum Signed {
    Idle,
    /** The request spends a cell that is no longer live; the watchtower will offer a fresh one. */
    Stale,
    /** The settlement needs the fee reserve, which is missing or too small (the reason says which). */
    NeedsFeeInput(String),
    Submit(fiber_json_types::SubmitWatchtowerSignatureParams, u64, bool),
}

fn reserve_key(root_hex: &str) -> Result<tsunagu_pocket_chain::reserve::ReserveKey, JsValue> {
    let root = hex::decode(root_hex).map_err(js_err)?;
    tsunagu_pocket_chain::reserve::ReserveKey::derive(&root).map_err(js_err)
}

/// Live plain-CKB cells under the reserve lock, found with the wallet's own indexer and each
/// confirmed live, unencumbered and correctly locked through the independent chain source.
async fn reserve_cells(
    lock: &ckb_types::packed::Script,
    chain: &HostChain,
) -> Result<Vec<(ckb_types::packed::OutPoint, u64)>, SessionError> {
    let script: ckb_jsonrpc_types::Script = lock.clone().into();
    let found: serde_json::Value = ckb_call("get_cells", json!([{
        "script": script, "script_type": "lock",
        "filter": { "script_len_range": ["0x0", "0x1"], "output_data_len_range": ["0x0", "0x1"] },
    }, "asc", "0x3c"]))
    .await
    .map_err(|e| SessionError::Invalid(format!("{e:?}")))?;
    let objects = found["objects"].as_array().cloned().unwrap_or_default();
    let mut cells = Vec::new();
    for object in objects {
        let point: ckb_jsonrpc_types::OutPoint = serde_json::from_value(object["out_point"].clone()).map_err(session_err)?;
        let point: ckb_types::packed::OutPoint = point.into();
        let live = fiber_lsp_sdk::ChainVerifier::live_cell(chain, &point).await?;
        if live.output.lock() != *lock || live.output.type_().to_opt().is_some() || !live.data.is_empty() {
            continue;
        }
        cells.push((point, live.output.capacity().unpack()));
    }
    Ok(cells)
}

// ---- Wallet object ----

struct Inner {
    session: HostedSession<PocketStore>,
    pending: Option<(Hash256, PendingRequest)>,
}

type Cell = Rc<RefCell<Option<Inner>>>;

/// The session is moved out for the duration of each async call so no RefCell
/// borrow is held across an await. A concurrent call gets a "busy" error.
fn take(cell: &Cell) -> Result<Inner, JsValue> {
    cell.borrow_mut()
        .take()
        .ok_or_else(|| js_err("wallet busy: another call is in flight"))
}

fn with<T>(cell: &Cell, f: impl FnOnce(&mut Inner) -> Result<T, JsValue>) -> Result<T, JsValue> {
    let mut guard = cell.borrow_mut();
    let inner = guard
        .as_mut()
        .ok_or_else(|| js_err("wallet busy: another call is in flight"))?;
    f(inner)
}

fn submit_json(params: SubmitParams) -> Result<String, SessionError> {
    match params {
        SubmitParams::Channel(p) => Ok(json!({ "outcome": "submit", "method": "submit_channel_signature", "params": p }).to_string()),
        SubmitParams::Watchtower(p) => Ok(json!({ "outcome": "submit", "method": "submit_watchtower_signature", "params": p }).to_string()),
    }
}

#[wasm_bindgen]
pub struct TsunaguWallet {
    cell: Cell,
    backup_hex: String,
    store: PocketStore,
    recovery_only: bool,
}

#[wasm_bindgen]
impl TsunaguWallet {
    /// Generate a fresh RootSigner in an in-memory store.
    pub async fn create() -> Result<TsunaguWallet, JsValue> {
        console_error_panic_hook::set_once();
        let store = PocketStore::Memory(MemoryStore::default());
        let created = RootSigner::create_random(store.clone())
            .await
            .map_err(js_err)?;
        let backup_hex = hex::encode(created.root_key_backup.expose_secret());
        let session = HostedSession::new(created.root_signer);
        Ok(TsunaguWallet {
            cell: Rc::new(RefCell::new(Some(Inner { session, pending: None }))),
            backup_hex,
            store,
            recovery_only: false,
        })
    }

    /// T-17: the recovery kit. JSON holding the root secret, the signer store entries and
    /// the session map. The caller encrypts it (passkey PRF key, AES-GCM) before it leaves
    /// the device, and must re-export after every channel update.
    #[wasm_bindgen(js_name = exportRecoveryKit)]
    pub async fn export_recovery_kit(&self) -> Result<String, JsValue> {
        if self.recovery_only {
            return Err(js_err("a recovery-only wallet cannot export a kit"));
        }
        let snapshot = futures_snapshot(&self.store).await?;
        let state = with(&self.cell, |i| serde_json::to_value(i.session.state()).map_err(js_err))?;
        Ok(json!({ "v": 1, "root": self.backup_hex, "store": hex::encode(snapshot), "state": state }).to_string())
    }

    /// T-17: restore a kit on a new device in recovery-only mode. Channel signing
    /// (commitments, revocations, closes, openings) is refused; only on-chain settlement
    /// through `signWatchtower` and tenant re-registration are possible.
    #[wasm_bindgen(js_name = restoreForRecovery)]
    pub async fn restore_for_recovery(kit_json: String) -> Result<TsunaguWallet, JsValue> {
        console_error_panic_hook::set_once();
        let kit: serde_json::Value = serde_json::from_str(&kit_json).map_err(js_err)?;
        if kit["v"] != 1 {
            return Err(js_err("unsupported recovery kit version"));
        }
        let root_hex = kit["root"].as_str().ok_or_else(|| js_err("kit has no root"))?;
        let mut secret = [0u8; 32];
        hex::decode_to_slice(root_hex, &mut secret).map_err(js_err)?;
        let store_bytes = hex::decode(kit["store"].as_str().ok_or_else(|| js_err("kit has no store"))?).map_err(js_err)?;
        let store = PocketStore::Memory(MemoryStore::from_snapshot(&store_bytes).map_err(js_err)?);
        let state: HostedSessionState = serde_json::from_value(kit["state"].clone()).map_err(js_err)?;
        let root_key = fiber_lsp_sdk::RootKey::import(secret).map_err(js_err)?;
        let root = RootSigner::open(root_key, store.clone()).await.map_err(js_err)?;
        let session = HostedSession::new(root).with_state(state);
        Ok(TsunaguWallet {
            cell: Rc::new(RefCell::new(Some(Inner { session, pending: None }))),
            backup_hex: root_hex.to_string(),
            store,
            recovery_only: true,
        })
    }


    /// T-3: create a pocket whose signer store is the page's IndexedDB. Resolves to the
    /// wallet; the caller persists `rootSecretHex()` and `sessionStateJson()` itself.
    #[wasm_bindgen(js_name = createDurable)]
    pub async fn create_durable() -> Result<TsunaguWallet, JsValue> {
        console_error_panic_hook::set_once();
        let store = PocketStore::Idb;
        let created = RootSigner::create_random(store.clone()).await.map_err(js_err)?;
        let backup_hex = hex::encode(created.root_key_backup.expose_secret());
        let session = HostedSession::new(created.root_signer);
        Ok(TsunaguWallet {
            cell: Rc::new(RefCell::new(Some(Inner { session, pending: None }))),
            backup_hex,
            store,
            recovery_only: false,
        })
    }

    /// T-3: reopen a durable pocket after a reload or a browser restart.
    #[wasm_bindgen(js_name = openDurable)]
    pub async fn open_durable(root_hex: String, session_state_json: String) -> Result<TsunaguWallet, JsValue> {
        console_error_panic_hook::set_once();
        let mut secret = [0u8; 32];
        hex::decode_to_slice(&root_hex, &mut secret).map_err(js_err)?;
        let state: HostedSessionState = serde_json::from_str(&session_state_json).map_err(js_err)?;
        let store = PocketStore::Idb;
        let root = RootSigner::open(fiber_lsp_sdk::RootKey::import(secret).map_err(js_err)?, store.clone())
            .await
            .map_err(js_err)?;
        let session = HostedSession::new(root).with_state(state);
        Ok(TsunaguWallet {
            cell: Rc::new(RefCell::new(Some(Inner { session, pending: None }))),
            backup_hex: root_hex,
            store,
            recovery_only: false,
        })
    }

    /// T-3 only: the root secret, so the test page can persist it next to the store. The
    /// product keeps it inside the same IndexedDB database, never in plain localStorage.
    #[wasm_bindgen(js_name = rootSecretHex)]
    pub fn root_secret_hex(&self) -> String {
        self.backup_hex.clone()
    }

    #[wasm_bindgen(js_name = isRecoveryOnly)]
    pub fn is_recovery_only(&self) -> bool {
        self.recovery_only
    }

    /// Spike only: shows the backup is reachable from JS. Production keeps it in a
    /// separate encrypted backup flow and never logs it.
    #[wasm_bindgen(js_name = rootKeyBackupLength)]
    pub fn root_key_backup_length(&self) -> usize {
        self.backup_hex.len() / 2
    }

    #[wasm_bindgen(js_name = tenantId)]
    pub fn tenant_id(&self) -> Result<String, JsValue> {
        with(&self.cell, |i| Ok(i.session.tenant_id().as_str().to_string()))
    }

    #[wasm_bindgen(js_name = identityPubkey)]
    pub fn identity_pubkey(&self) -> Result<String, JsValue> {
        with(&self.cell, |i| {
            Ok(hex::encode(i.session.identity_public_key().serialize()))
        })
    }

    /// Build the `lsp_register_tenant` params for the trusted LSP node id.
    #[wasm_bindgen(js_name = beginRegistration)]
    pub fn begin_registration(&self, lsp_node_id: &str, now_ms: f64) -> Result<String, JsValue> {
        let node = parse_pubkey(lsp_node_id)?;
        let mut request_id = [0u8; 32];
        getrandom::fill(&mut request_id).map_err(js_err)?;
        with(&self.cell, |i| {
            let params = i
                .session
                .begin_registration(node, Hash256::from(request_id), now_ms as u64)
                .map_err(js_err)?;
            serde_json::to_string(&params).map_err(js_err)
        })
    }

    /// Store the hosting provider's `lsp_register_tenant` result.
    #[wasm_bindgen(js_name = finishRegistration)]
    pub fn finish_registration(&self, result_json: &str) -> Result<(), JsValue> {
        let result: RegisterLspTenantResult = serde_json::from_str(result_json).map_err(js_err)?;
        with(&self.cell, |i| i.session.finish_registration(result).map_err(js_err))
    }

    #[wasm_bindgen(js_name = tenantToken)]
    pub fn tenant_token(&self) -> Result<Option<String>, JsValue> {
        with(&self.cell, |i| Ok(i.session.tenant_token().map(str::to_string)))
    }

    #[wasm_bindgen(js_name = isTokenNearExpiry)]
    pub fn is_token_near_expiry(&self, now_ms: f64, advance_ms: f64) -> Result<bool, JsValue> {
        with(&self.cell, |i| {
            Ok(i.session.is_token_near_expiry(now_ms as u64, advance_ms as u64))
        })
    }

    #[wasm_bindgen(js_name = sessionStateJson)]
    pub fn session_state_json(&self) -> Result<String, JsValue> {
        with(&self.cell, |i| serde_json::to_string(i.session.state()).map_err(js_err))
    }

    /// Trusted network parameters derived from contract binaries the wallet ships.
    #[wasm_bindgen(js_name = openingNetworkJson)]
    pub fn opening_network_json(
        funding_lock: &[u8],
        commitment_lock: &[u8],
        udt: bool,
        epoch_duration_ms: f64,
        minimum_shutdown_fee: f64,
    ) -> Result<String, JsValue> {
        let script = |bytes: &[u8]| {
            ckb_types::packed::Script::new_builder()
                .code_hash(fiber_types::blake2b_hash_with_salt(bytes, &[]).pack())
                .hash_type(ckb_types::core::ScriptHashType::Data2)
                .build()
        };
        let network = OpeningNetwork {
            funding_lock: script(funding_lock),
            commitment_lock: script(commitment_lock),
            commitment_cell_deps: if udt { 3 } else { 2 },
            epoch_duration_ms: epoch_duration_ms as u64,
            minimum_shutdown_fee: minimum_shutdown_fee as u64,
        };
        serde_json::to_string(&network).map_err(js_err)
    }

    /// Allocate (or reopen) the pending channel signer; returns RPC open material JSON.
    #[wasm_bindgen(js_name = allocatePendingChannel)]
    pub fn allocate_pending_channel(&self) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let mut inner = take(&cell)?;
            let result = inner.session.allocate_pending_channel().await;
            *cell.borrow_mut() = Some(inner);
            let material = result.map_err(js_err)?;
            let json = serde_json::to_string(&open_material_to_rpc(&material)).map_err(js_err)?;
            Ok(JsValue::from_str(&json))
        })
    }

    /// Run the SDK's verified tenant opening; returns the frozen proposal JSON.
    #[wasm_bindgen(js_name = openTenantChannel)]
    pub fn open_tenant_channel(&self, request_json: String, network_json: String) -> js_sys::Promise {
        if self.recovery_only {
            return js_sys::Promise::reject(&js_err("recovery-only wallet: channel signing is disabled"));
        }
        let cell = self.cell.clone();
        future_to_promise(async move {
            let request: OpenChannelWithExternalFundingParams =
                serde_json::from_str(&request_json).map_err(js_err)?;
            let network: OpeningNetwork = serde_json::from_str(&network_json).map_err(js_err)?;
            let mut inner = take(&cell)?;
            let result = inner
                .session
                .open_tenant_channel(
                    request,
                    &network,
                    &HostOpening,
                    &HostFundingVerifier,
                    &HostPersistence,
                )
                .await;
            *cell.borrow_mut() = Some(inner);
            let result = result.map_err(js_err)?;
            Ok(JsValue::from_str(&serde_json::to_string(&result).map_err(js_err)?))
        })
    }

    /// Feed one `get_channel_signing_status` status. With `auto_confirm`, requests that
    /// the policy routes to confirmation are signed immediately (spike only).
    #[wasm_bindgen(js_name = handleChannelStatus)]
    pub fn handle_channel_status(
        &self,
        channel_id: String,
        status_json: String,
        now_ms: f64,
        auto_confirm: bool,
    ) -> js_sys::Promise {
        if self.recovery_only {
            return js_sys::Promise::reject(&js_err("recovery-only wallet: channel signing is disabled"));
        }
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let status: ChannelSigningStatus = serde_json::from_str(&status_json).map_err(js_err)?;
            let mut inner = take(&cell)?;
            let result = async {
                match inner
                    .session
                    .handle_channel_status(channel_id, status, now_ms as u64)
                    .await?
                {
                    ProcessOutcome::Idle => Ok(json!({ "outcome": "idle" }).to_string()),
                    ProcessOutcome::Denied => Ok(json!({ "outcome": "denied" }).to_string()),
                    ProcessOutcome::ReadyToSubmit(params) => submit_json(params),
                    ProcessOutcome::NeedConfirmation(pending) => {
                        if auto_confirm {
                            let params = inner.session.confirm(pending, now_ms as u64).await?;
                            submit_json(params)
                        } else {
                            let summary = format!("{:?}", pending.prepared);
                            inner.pending = Some((channel_id, pending));
                            Ok(json!({ "outcome": "need_confirmation", "summary": summary })
                                .to_string())
                        }
                    }
                }
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            Ok(JsValue::from_str(&result.map_err(js_err)?))
        })
    }

    /// ckb_hash payment hash of a 32-byte preimage (hex in, 0x-hex out).
    #[wasm_bindgen(js_name = paymentHash)]
    pub fn payment_hash(preimage: &str) -> Result<String, JsValue> {
        let preimage = parse_hash(preimage)?;
        Ok(format!(
            "0x{}",
            hex::encode(fiber_types::HashAlgorithm::CkbHash.hash(preimage.as_ref()))
        ))
    }

    /// Register a locally created hold invoice on a bound channel. Proves possession of
    /// the preimage to the SDK; the preimage is not stored and not sent anywhere.
    #[wasm_bindgen(js_name = authorizeInvoice)]
    pub fn authorize_invoice(
        &self,
        channel_id: String,
        terms_json: String,
        preimage: String,
    ) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let preimage = parse_hash(&preimage)?;
            let terms: fiber_lsp_sdk::PaymentAuthorization =
                serde_json::from_str(&terms_json).map_err(js_err)?;
            let inner = take(&cell)?;
            let result = async {
                let signer = inner.session.channel_signer(channel_id).await?;
                signer.authorize_invoice(terms, preimage).await?;
                Ok::<_, SessionError>(())
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            result.map_err(js_err)?;
            Ok(JsValue::TRUE)
        })
    }

    /// Which SDK build this is ("upstream" or "hold").
    #[wasm_bindgen(js_name = sdkFlavor)]
    pub fn sdk_flavor() -> String {
        if cfg!(feature = "hold") { "hold".into() } else { "upstream".into() }
    }

    /// T-2: ask the SDK for permission to release a preimage, after checking live funding and
    /// median time against the independent chain source. Resolves to the protecting commitment.
    /// The caller may call `settle_invoice` only after this resolves.
    #[wasm_bindgen(js_name = authorizePreimageRelease)]
    pub fn authorize_preimage_release(
        &self,
        channel_id: String,
        payment_hash: String,
        preimage: String,
        now_ms: f64,
    ) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let hash = parse_hash(&payment_hash)?;
            let preimage = parse_hash(&preimage)?;
            let inner = take(&cell)?;
            let result = async {
                let signer = inner.session.channel_signer(channel_id).await?;
                let reference = signer
                    .authorize_preimage_release(hash, preimage, now_ms as u64, &HostChain::default())
                    .await?;
                Ok::<_, SessionError>(reference)
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            let reference = result.map_err(js_err)?;
            Ok(JsValue::from_str(&serde_json::to_string(&reference).map_err(js_err)?))
        })
    }

    /// T-1: approve an outgoing payment for the exact first-hop amount (invoice amount plus fee).
    #[wasm_bindgen(js_name = authorizePayment)]
    pub fn authorize_payment(&self, channel_id: String, terms_json: String) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let terms: fiber_lsp_sdk::PaymentAuthorization =
                serde_json::from_str(&terms_json).map_err(js_err)?;
            let inner = take(&cell)?;
            let result = async {
                let signer = inner.session.channel_signer(channel_id).await?;
                signer.authorize_payment(terms).await?;
                Ok::<_, SessionError>(())
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            result.map_err(js_err)?;
            Ok(JsValue::TRUE)
        })
    }

    /// T-1: approve settling an outgoing TLC once the payee's preimage is known.
    #[wasm_bindgen(js_name = authorizeFulfillment)]
    pub fn authorize_fulfillment(&self, channel_id: String, payment_hash: String, preimage: String) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let hash = parse_hash(&payment_hash)?;
            let preimage = parse_hash(&preimage)?;
            let inner = take(&cell)?;
            let result = async {
                let signer = inner.session.channel_signer(channel_id).await?;
                signer.authorize_fulfillment(hash, preimage).await?;
                Ok::<_, SessionError>(())
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            result.map_err(js_err)?;
            Ok(JsValue::TRUE)
        })
    }

    /// T-11: approve both fee shares of a plain-CKB cooperative close. The close fee is
    /// `rate * size / 1000` per party, where size is that of a two-output close
    /// transaction paying `local_script` and `remote_script` (same estimate as the SDK agent).
    #[wasm_bindgen(js_name = authorizeClose)]
    pub fn authorize_close(&self, channel_id: String, local_script_json: String, remote_script_json: String,
                           local_fee_rate: u32, remote_fee_rate: u32) -> js_sys::Promise {
        self.authorize_close_asset(channel_id, local_script_json, remote_script_json, String::new(), 2, local_fee_rate, remote_fee_rate)
    }

    /// Approve both fee shares of a cooperative close of a channel in any asset. `udt_json` is the
    /// token's type script for a token channel, or empty for plain CKB; `cell_deps` counts the
    /// funding lock's deps plus the token's, as the hub prices it (fiber-lib `shutdown_tx_size`).
    #[wasm_bindgen(js_name = authorizeCloseAsset)]
    #[allow(clippy::too_many_arguments)]
    pub fn authorize_close_asset(&self, channel_id: String, local_script_json: String, remote_script_json: String,
                                 udt_json: String, cell_deps: u32, local_fee_rate: u32, remote_fee_rate: u32) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            use tsunagu_pocket_chain::close::{close_tx_size, fee_share};
            let channel_id = parse_hash(&channel_id)?;
            let local: ckb_jsonrpc_types::Script = serde_json::from_str(&local_script_json).map_err(js_err)?;
            let remote: ckb_jsonrpc_types::Script = serde_json::from_str(&remote_script_json).map_err(js_err)?;
            let udt: Option<ckb_types::packed::Script> = if udt_json.is_empty() {
                None
            } else {
                Some(serde_json::from_str::<ckb_jsonrpc_types::Script>(&udt_json).map_err(js_err)?.into())
            };
            let size = close_tx_size(&local.into(), &remote.into(), udt.as_ref(), cell_deps as usize);
            let local_fee_share = fee_share(size, u64::from(local_fee_rate));
            let remote_fee_share = fee_share(size, u64::from(remote_fee_rate));
            let inner = take(&cell)?;
            let result = async {
                inner.session.channel_signer(channel_id).await?
                    .authorize_close(fiber_lsp_sdk::CloseAuthorization {
                        fee: local_fee_share + remote_fee_share,
                        local_fee_share,
                        remote_fee_share,
                    })
                    .await?;
                Ok::<_, SessionError>(())
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            result.map_err(js_err)?;
            Ok(JsValue::from_str(&serde_json::json!({
                "size": size, "local_fee_share": local_fee_share, "remote_fee_share": remote_fee_share
            }).to_string()))
        })
    }

    /// T-17: sign a watchtower settlement after a force-close, paying this pocket's share to
    /// `destination` (the user's own CKB address) with a fee of at most `max_fee` shannons.
    /// Works for plain-CKB and token channels. The fee comes out of the payout when it can;
    /// otherwise (a timed-out outgoing payment, or a token payout short of its own cell) the
    /// pocket's fee reserve pays, signed here with the reserve key derived from the root.
    /// Resolves to `{"outcome":"idle"}`, `{"outcome":"needs_fee_input","reason":..}` (the reserve
    /// is missing or too small; nothing was signed), or `{"outcome":"submit","fee":..,
    /// "reserve_used":..,"params":...}` for `submit_watchtower_signature`.
    #[wasm_bindgen(js_name = signWatchtower)]
    pub fn sign_watchtower(&self, channel_id: String, status_result_json: String,
                           destination_json: String, max_fee: u32) -> js_sys::Promise {
        let cell = self.cell.clone();
        let root_hex = self.backup_hex.clone();
        future_to_promise(async move {
            use tsunagu_pocket_chain::settle::{fund, paid_fee, FundError, Funding, Reserve, Template};
            let channel_id = parse_hash(&channel_id)?;
            let result: fiber_json_types::GetWatchtowerSigningStatusResult =
                serde_json::from_str(&status_result_json).map_err(js_err)?;
            let destination_rpc: ckb_jsonrpc_types::Script = serde_json::from_str(&destination_json).map_err(js_err)?;
            let destination: ckb_types::packed::Script = destination_rpc.into();
            let status = result.status;
            let fiber_json_types::WatchtowerSigningStatus::ExternalFundingRequired { content, required_expiry_since, .. } = &status else {
                return Ok(JsValue::from_str(r#"{"outcome":"idle"}"#));
            };
            let required_expiry_since = *required_expiry_since;
            let template: ckb_types::packed::Transaction = content.transaction.clone().into();
            let settlement = settlement_deps().ok_or_else(|| js_err("call configureChain first"))?;
            if settlement.len() < 2 {
                return Err(js_err("the settlement contract deps are incomplete"));
            }
            let first = template.raw().inputs().get(0).ok_or_else(|| js_err("missing commitment input"))?.previous_output();
            let reserve_key = reserve_key(&root_hex)?;
            let inner = take(&cell)?;
            let outcome = async {
                let invalid = |m: String| SessionError::Invalid(m);
                // The watchtower may still be offering a template whose commitment cell the other
                // side has just spent with its own settlement; it then offers one for the
                // successor cell. Signing a spent input achieves nothing, so wait for that one.
                let point: ckb_jsonrpc_types::OutPoint = first.clone().into();
                let input0: serde_json::Value = ckb_call("get_live_cell", json!([point, false])).await?;
                if input0["status"] != "live" {
                    return Ok(Signed::Stale);
                }
                let signer = inner.session.channel_signer(channel_id).await?;
                // The commitment this spend descends from, and the channel's asset, both taken
                // from what this pocket signed, never from the template.
                let mut found = None;
                let mut errors = Vec::new();
                for record in signer.recovery_records().await? {
                    let asset = record.transaction.raw().outputs().get(0).and_then(|o| o.type_().to_opt());
                    let chain = HostChain { asset };
                    match fiber_lsp_sdk::ChainVerifier::verify_commitment_lineage(&chain, record.reference.tx_hash, &first).await {
                        Ok(()) => { found = Some((record.reference, chain)); break; }
                        Err(e) => errors.push(format!("{e:?}")),
                    }
                }
                let (source, chain) = found.ok_or_else(|| invalid(format!("no verified commitment ancestor: {}", errors.join("; "))))?;
                let commitment = fiber_lsp_sdk::ChainVerifier::live_cell(&chain, &first).await?;
                let commitment_capacity: u64 = commitment.output.capacity().unpack();
                let mut deps: Vec<ckb_types::packed::CellDep> = settlement[..2].to_vec();
                if let Some(asset) = &chain.asset {
                    deps.extend(asset_deps(asset).map_err(invalid)?);
                }
                let tpl = Template { tx: &template, commitment_capacity, required_expiry_since };
                let funding = |deps: &[ckb_types::packed::CellDep], reserve: Option<&Reserve>| {
                    fund(&tpl, &Funding { destination: &destination, cell_deps: deps, reserve, fee_rate: 1000, max_fee: u64::from(max_fee) })
                };
                // A settlement the pocket cannot fund yet is not an error: the watchtower asks again,
                // and the caller can top the reserve up meanwhile.
                let (plan, sponsor) = match funding(&deps, None) {
                    Ok(plan) => (plan, None),
                    Err(FundError::NeedsReserve { .. }) => {
                        let Some(sighash) = settlement.get(2) else {
                            return Ok(Signed::NeedsFeeInput("the fee reserve's lock dep is not configured".into()));
                        };
                        deps.push(sighash.clone());
                        let lock = reserve_key.lock();
                        let reserve = Reserve { cells: reserve_cells(&lock, &chain).await?, lock: lock.clone() };
                        match funding(&deps, Some(&reserve)) {
                            Ok(plan) => (plan, Some(lock)),
                            Err(e @ (FundError::NeedsReserve { .. } | FundError::ReserveTooSmall { .. })) => {
                                return Ok(Signed::NeedsFeeInput(e.to_string()));
                            }
                            Err(e) => return Err(invalid(e.to_string())),
                        }
                    }
                    Err(e) => return Err(invalid(e.to_string())),
                };
                let funded = if plan.reserve_indices.is_empty() {
                    plan.tx.clone()
                } else {
                    reserve_key.sign_inputs(&plan.tx, &plan.reserve_indices).map_err(invalid)?
                };
                // Cross-check the fee against the live inputs, independently of the plan.
                let mut capacities = vec![commitment_capacity];
                for point in &plan.reserve_inputs {
                    capacities.push(fiber_lsp_sdk::ChainVerifier::live_cell(&chain, point).await?.output.capacity().unpack());
                }
                if paid_fee(&funded, &capacities).map_err(invalid)? != plan.fee {
                    return Err(invalid("funded settlement fee does not match its plan".into()));
                }
                let auth = fiber_lsp_sdk::OnchainSpendAuthorization {
                    source, destination: destination.clone(), fee_sponsor_lock: sponsor, fee: plan.fee,
                    additional_inputs: plan.reserve_inputs.clone(), cell_deps: deps,
                };
                let now = js_sys::Date::now() as u64;
                let funded_json: ckb_jsonrpc_types::Transaction = funded.into();
                let out = inner.session.handle_external_funding_watchtower_status(channel_id, status.clone(), funded_json, auth, &chain, now).await?;
                match out {
                    ProcessOutcome::NeedConfirmation(pending) => {
                        match inner.session.confirm_external_funding_onchain(pending, &chain, now).await? {
                            SubmitParams::Watchtower(params) => Ok(Signed::Submit(params, plan.fee, !plan.reserve_inputs.is_empty())),
                            _ => Err(SessionError::Invalid("expected a watchtower signature".into())),
                        }
                    }
                    ProcessOutcome::Idle => Ok(Signed::Idle),
                    _ => Err(SessionError::Invalid("watchtower signing must require explicit confirmation".into())),
                }
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            match outcome.map_err(js_err)? {
                Signed::Idle => Ok(JsValue::from_str(r#"{"outcome":"idle"}"#)),
                Signed::Stale => Ok(JsValue::from_str(r#"{"outcome":"idle","reason":"the request's commitment cell is already spent"}"#)),
                Signed::NeedsFeeInput(reason) => Ok(JsValue::from_str(&json!({ "outcome": "needs_fee_input", "reason": reason }).to_string())),
                Signed::Submit(params, fee, reserve_used) => Ok(JsValue::from_str(&json!({
                    "outcome": "submit", "fee": fee, "reserve_used": reserve_used, "params": params
                }).to_string())),
            }
        })
    }

    /// The lock of this pocket's plain-CKB fee reserve (JSON script). Fund it with plain CKB
    /// before opening a token channel; the recovery kit can spend it, since it holds the root.
    #[wasm_bindgen(js_name = reserveLockJson)]
    pub fn reserve_lock_json(&self) -> Result<String, JsValue> {
        let lock: ckb_jsonrpc_types::Script = reserve_key(&self.backup_hex)?.lock().into();
        serde_json::to_string(&lock).map_err(js_err)
    }

    /// Move the whole fee reserve to `destination` (the user's own address), paying `fee_rate`
    /// shannons per 1,000 bytes. `sighash_dep_json` is the secp256k1 dep group of the chain the
    /// pocket runs on. Resolves to `{"outcome":"empty"}` or `{"outcome":"signed","transaction":
    /// ..,"amount":..,"fee":..}`; the caller sends the transaction.
    #[wasm_bindgen(js_name = sweepReserve)]
    pub fn sweep_reserve(&self, destination_json: String, sighash_dep_json: String, fee_rate: u32) -> js_sys::Promise {
        let root_hex = self.backup_hex.clone();
        future_to_promise(async move {
            let destination: ckb_jsonrpc_types::Script = serde_json::from_str(&destination_json).map_err(js_err)?;
            let destination: ckb_types::packed::Script = destination.into();
            let dep: ckb_jsonrpc_types::CellDep = serde_json::from_str(&sighash_dep_json).map_err(js_err)?;
            let key = reserve_key(&root_hex)?;
            let lock = key.lock();
            if destination == lock {
                return Err(js_err("the reserve cannot be swept to itself"));
            }
            let cells = reserve_cells(&lock, &HostChain::default()).await.map_err(js_err)?;
            if cells.is_empty() {
                return Ok(JsValue::from_str(r#"{"outcome":"empty"}"#));
            }
            let (unsigned, fee) = tsunagu_pocket_chain::reserve::sweep_tx(&cells, &destination, &dep.into(), u64::from(fee_rate)).map_err(js_err)?;
            let indices: Vec<usize> = (0..cells.len()).collect();
            let signed = key.sign_inputs(&unsigned, &indices).map_err(js_err)?;
            let amount: u64 = signed.raw().outputs().get(0).map(|o| o.capacity().unpack()).unwrap_or(0);
            let tx: ckb_jsonrpc_types::Transaction = signed.into();
            Ok(JsValue::from_str(&json!({ "outcome": "signed", "transaction": tx, "amount": amount, "fee": fee }).to_string()))
        })
    }

    /// Measurement only: size breakdown of a channel's signer state (fork build only).
    #[cfg(feature = "hold")]
    #[wasm_bindgen(js_name = stateStats)]
    pub fn state_stats(&self, channel_id: String) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let inner = take(&cell)?;
            let r = async { Ok::<_, SessionError>(inner.session.channel_signer(channel_id).await?.state_stats().await?) }.await;
            *cell.borrow_mut() = Some(inner);
            Ok(JsValue::from_str(&r.map_err(js_err)?))
        })
    }

    /// Approve refunding an unresolved hold (before `cancel_invoice`).
    #[wasm_bindgen(js_name = authorizeCancellation)]
    pub fn authorize_cancellation(&self, channel_id: String, payment_hash: String) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let hash = parse_hash(&payment_hash)?;
            let inner = take(&cell)?;
            let result = async {
                inner.session.channel_signer(channel_id).await?.authorize_cancellation(hash).await?;
                Ok::<_, SessionError>(())
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            result.map_err(js_err)?;
            Ok(JsValue::TRUE)
        })
    }

    /// T-14 (fork only): register an inbound hold invoice by hash, without the preimage.
    #[cfg(feature = "hold")]
    #[wasm_bindgen(js_name = authorizeHoldInvoice)]
    pub fn authorize_hold_invoice(&self, channel_id: String, terms_json: String) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let terms: fiber_lsp_sdk::PaymentAuthorization =
                serde_json::from_str(&terms_json).map_err(js_err)?;
            let inner = take(&cell)?;
            let result = async {
                inner.session.channel_signer(channel_id).await?.authorize_hold_invoice(terms).await?;
                Ok::<_, SessionError>(())
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            result.map_err(js_err)?;
            Ok(JsValue::TRUE)
        })
    }

    /// True once the wallet holds a verified local exit for this channel, i.e. the
    /// funding signature may be released.
    #[wasm_bindgen(js_name = openingExitVerified)]
    pub fn opening_exit_verified(&self, channel_id: String) -> js_sys::Promise {
        let cell = self.cell.clone();
        future_to_promise(async move {
            let channel_id = parse_hash(&channel_id)?;
            let inner = take(&cell)?;
            let result = async {
                let signer = inner.session.channel_signer(channel_id).await?;
                let exit = signer.has_verified_opening_exit().await?;
                let records = signer.recovery_records().await?;
                let local = records
                    .iter()
                    .any(|r| !r.reference.for_remote && r.complete_signature.is_some());
                let remote = records.iter().any(|r| r.reference.for_remote);
                Ok::<_, SessionError>(json!({
                    "has_verified_opening_exit": exit,
                    "local_complete": local,
                    "remote_record": remote,
                    "recovery_records": records.len(),
                }))
            }
            .await;
            *cell.borrow_mut() = Some(inner);
            Ok(JsValue::from_str(&result.map_err(js_err)?.to_string()))
        })
    }
}
