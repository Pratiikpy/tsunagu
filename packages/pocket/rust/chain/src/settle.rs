//! Funding a watchtower settlement template.
//!
//! Fiber's watchtower sends an externally signed channel an unfunded template: `inputs[0]` the
//! commitment cell, an optional residual commitment cell at `outputs[0]`, and the payout as the
//! last output under a placeholder lock (`Script::default()`), with `witness[0]` for the
//! commitment. The wallet must point the payout at its own address, pay the fee, cover any CKB the
//! payout cell needs beyond what the template gives it, and, for a timed-out outgoing payment,
//! add an input carrying the absolute `since` the contract checks (fiber-types
//! `validate_and_normalize_external_funding_watchtower_tx`).
//!
//! The fee comes out of the payout when it can. Otherwise the pocket's reserve pays: its cells
//! are spent together, the payout is topped up to its occupied capacity if needed, and what is
//! left returns to the reserve as change, or joins the payout when too little is left for a cell.

use ckb_types::{
    bytes::Bytes,
    core::Capacity,
    packed::{CellDep, CellInput, CellOutput, OutPoint, Script, Transaction, WitnessArgs},
    prelude::*,
};

use crate::reserve::SIGNATURE_LEN;

/// The fee floor the pocket has always paid, in shannons.
pub const MIN_FEE: u64 = 1_000;
/// Fiber accepts at most this many inputs, outputs or witnesses in a funded template.
pub const MAX_ITEMS: usize = 64;

/// Plain-CKB cells under the pocket's reserve lock, as read from the wallet's own chain source.
#[derive(Clone, Debug)]
pub struct Reserve {
    pub lock: Script,
    pub cells: Vec<(OutPoint, u64)>,
}

/// What to sign: the funded transaction (reserve witnesses still unsigned), its exact fee, and
/// the reserve inputs it spends (empty when the payout paid the fee).
#[derive(Clone, Debug)]
pub struct Plan {
    pub tx: Transaction,
    pub fee: u64,
    pub reserve_inputs: Vec<OutPoint>,
    /// Indices of the reserve inputs in `tx`, for signing.
    pub reserve_indices: Vec<usize>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FundError {
    /// The settlement cannot pay for itself and the pocket has no usable reserve.
    NeedsReserve {
        reason: &'static str,
    },
    /// The reserve exists but holds too little for this settlement.
    ReserveTooSmall {
        missing: u64,
    },
    FeeAboveMaximum {
        fee: u64,
        max_fee: u64,
    },
    Invalid(String),
}

impl std::fmt::Display for FundError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NeedsReserve { reason } => {
                write!(f, "settlement needs the pocket's CKB reserve: {reason}")
            }
            Self::ReserveTooSmall { missing } => {
                write!(f, "the pocket's CKB reserve is {missing} shannons short")
            }
            Self::FeeAboveMaximum { fee, max_fee } => write!(
                f,
                "required fee {fee} exceeds the approved maximum {max_fee}"
            ),
            Self::Invalid(m) => f.write_str(m),
        }
    }
}

pub struct Template<'a> {
    pub tx: &'a Transaction,
    /// Capacity of the live commitment cell `inputs[0]` spends.
    pub commitment_capacity: u64,
    /// Present for a timeout claim: the first reserve input carries this absolute `since`.
    pub required_expiry_since: Option<u64>,
}

pub struct Funding<'a> {
    /// Where the payout goes: the user's own address.
    pub destination: &'a Script,
    /// The complete trusted dependency list for the funded transaction. It must contain every
    /// template dependency (the commitment lock's, and the token's for a token channel) and,
    /// when the reserve is used, the sighash dependency group.
    pub cell_deps: &'a [CellDep],
    pub reserve: Option<&'a Reserve>,
    /// Shannons per 1,000 bytes.
    pub fee_rate: u64,
    pub max_fee: u64,
}

fn occupied(output: &CellOutput, data_len: usize) -> Result<u64, FundError> {
    let bytes = Capacity::bytes(data_len)
        .map_err(|_| FundError::Invalid("data capacity overflow".into()))?;
    output
        .occupied_capacity(bytes)
        .map(|c| c.as_u64())
        .map_err(|_| FundError::Invalid("occupied capacity overflow".into()))
}

fn fee_for(tx: &Transaction, rate: u64) -> u64 {
    (tx.serialized_size_in_block() as u64 * rate / 1000).max(MIN_FEE)
}

struct Parts {
    input0: CellInput,
    witness0: Bytes,
    residual: Vec<(CellOutput, Bytes)>,
    payout: CellOutput,
    payout_data: Bytes,
}

fn parts(template: &Template, destination: &Script) -> Result<Parts, FundError> {
    let raw = template.tx.raw();
    let outputs: Vec<_> = raw.outputs().into_iter().collect();
    let data: Vec<_> = raw
        .outputs_data()
        .into_iter()
        .map(|d| d.raw_data())
        .collect();
    if raw.inputs().len() != 1 || !(1..=2).contains(&outputs.len()) || outputs.len() != data.len() {
        return Err(FundError::Invalid(
            "unexpected watchtower template shape".into(),
        ));
    }
    let last = outputs.len() - 1;
    if outputs[last].lock() != Script::default() {
        return Err(FundError::Invalid(
            "template payout does not carry the placeholder lock".into(),
        ));
    }
    Ok(Parts {
        input0: raw
            .inputs()
            .get(0)
            .ok_or_else(|| FundError::Invalid("missing commitment input".into()))?,
        witness0: template
            .tx
            .witnesses()
            .get(0)
            .map(|w| w.raw_data())
            .unwrap_or_default(),
        residual: outputs[..last]
            .iter()
            .cloned()
            .zip(data[..last].iter().cloned())
            .collect(),
        payout: outputs[last]
            .clone()
            .as_builder()
            .lock(destination.clone())
            .build(),
        payout_data: data[last].clone(),
    })
}

fn build(
    p: &Parts,
    deps: &[CellDep],
    extra_inputs: &[CellInput],
    payout_capacity: u64,
    change: Option<(&Script, u64)>,
) -> Transaction {
    let mut outputs: Vec<CellOutput> = p.residual.iter().map(|(o, _)| o.clone()).collect();
    let mut data: Vec<Bytes> = p.residual.iter().map(|(_, d)| d.clone()).collect();
    outputs.push(
        p.payout
            .clone()
            .as_builder()
            .capacity(payout_capacity)
            .build(),
    );
    data.push(p.payout_data.clone());
    if let Some((lock, capacity)) = change {
        outputs.push(
            CellOutput::new_builder()
                .lock(lock.clone())
                .capacity(capacity)
                .build(),
        );
        data.push(Bytes::new());
    }
    let mut witnesses = vec![p.witness0.clone()];
    if !extra_inputs.is_empty() {
        witnesses.push(
            WitnessArgs::new_builder()
                .lock(Some(Bytes::from(vec![0u8; SIGNATURE_LEN])).pack())
                .build()
                .as_bytes(),
        );
        witnesses.extend(std::iter::repeat_n(Bytes::new(), extra_inputs.len() - 1));
    }
    Transaction::new_builder()
        .raw(
            ckb_types::packed::RawTransaction::new_builder()
                .cell_deps(deps.to_vec().pack())
                .inputs(
                    std::iter::once(p.input0.clone())
                        .chain(extra_inputs.iter().cloned())
                        .collect::<Vec<_>>()
                        .pack(),
                )
                .outputs(outputs.pack())
                .outputs_data(
                    data.into_iter()
                        .map(|d| d.pack())
                        .collect::<Vec<_>>()
                        .pack(),
                )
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
}

fn plan(
    tx: Transaction,
    fee: u64,
    max_fee: u64,
    reserve_inputs: Vec<OutPoint>,
) -> Result<Plan, FundError> {
    if fee > max_fee {
        return Err(FundError::FeeAboveMaximum { fee, max_fee });
    }
    let reserve_indices = (1..=reserve_inputs.len()).collect();
    Ok(Plan {
        tx,
        fee,
        reserve_inputs,
        reserve_indices,
    })
}

/// Fund `template` to pay `destination`; see the module comment for the rules.
pub fn fund(template: &Template, funding: &Funding) -> Result<Plan, FundError> {
    let p = parts(template, funding.destination)?;
    let residual: u64 = p
        .residual
        .iter()
        .map(|(o, _)| Unpack::<u64>::unpack(&o.capacity()))
        .sum();
    // What the commitment cell leaves for the payout; negative when the template is short.
    let available = i128::from(template.commitment_capacity) - i128::from(residual);
    let payout_floor = occupied(&p.payout, p.payout_data.len())?;

    if template.required_expiry_since.is_none() {
        let probe = build(&p, funding.cell_deps, &[], 0, None);
        let fee = fee_for(&probe, funding.fee_rate);
        if available - i128::from(fee) >= i128::from(payout_floor) {
            let payout = u64::try_from(available - i128::from(fee))
                .map_err(|_| FundError::Invalid("payout overflow".into()))?;
            return plan(
                build(&p, funding.cell_deps, &[], payout, None),
                fee,
                funding.max_fee,
                vec![],
            );
        }
    }

    let reason = if template.required_expiry_since.is_some() {
        "a timed-out payment can only be claimed with a second input"
    } else {
        "the payout cannot cover its own cell and the fee"
    };
    let reserve = funding
        .reserve
        .filter(|r| !r.cells.is_empty())
        .ok_or(FundError::NeedsReserve { reason })?;
    let mut cells = reserve.cells.clone();
    cells.sort_by(|a, b| a.0.as_slice().cmp(b.0.as_slice()));
    cells.dedup_by(|a, b| a.0 == b.0);
    cells.truncate(MAX_ITEMS - 2);
    let reserve_total: u64 = cells.iter().map(|(_, c)| *c).sum();
    let inputs: Vec<CellInput> = cells
        .iter()
        .enumerate()
        .map(|(i, (op, _))| {
            let since = if i == 0 {
                template.required_expiry_since.unwrap_or(0)
            } else {
                0
            };
            CellInput::new_builder()
                .previous_output(op.clone())
                .since(since)
                .build()
        })
        .collect();
    let reserve_points: Vec<OutPoint> = cells.iter().map(|(op, _)| op.clone()).collect();
    // The payout keeps everything the template gave it, topped up to its own cell if short.
    let payout = available.max(i128::from(payout_floor));
    let from_reserve = payout - available;
    let payout = u64::try_from(payout).map_err(|_| FundError::Invalid("payout overflow".into()))?;

    // Prefer change back to the reserve, so it can pay for the next claim too.
    let change_floor = occupied(
        &CellOutput::new_builder().lock(reserve.lock.clone()).build(),
        0,
    )?;
    let with_change = build(
        &p,
        funding.cell_deps,
        &inputs,
        payout,
        Some((&reserve.lock, 0)),
    );
    let fee = fee_for(&with_change, funding.fee_rate);
    let change = i128::from(reserve_total) - from_reserve - i128::from(fee);
    if change >= i128::from(change_floor) {
        let change =
            u64::try_from(change).map_err(|_| FundError::Invalid("change overflow".into()))?;
        let tx = build(
            &p,
            funding.cell_deps,
            &inputs,
            payout,
            Some((&reserve.lock, change)),
        );
        return plan(tx, fee, funding.max_fee, reserve_points);
    }
    // Too little for a change cell: what is left goes to the user's payout.
    let without_change = build(&p, funding.cell_deps, &inputs, payout, None);
    let fee = fee_for(&without_change, funding.fee_rate);
    let left = i128::from(reserve_total) - from_reserve - i128::from(fee);
    if left < 0 {
        let missing = u64::try_from(-left).unwrap_or(u64::MAX);
        return Err(FundError::ReserveTooSmall { missing });
    }
    let payout = payout
        .checked_add(u64::try_from(left).map_err(|_| FundError::Invalid("payout overflow".into()))?)
        .ok_or_else(|| FundError::Invalid("payout overflow".into()))?;
    plan(
        build(&p, funding.cell_deps, &inputs, payout, None),
        fee,
        funding.max_fee,
        reserve_points,
    )
}

/// Capacity in minus capacity out, given every input's capacity: the fee the transaction pays.
pub fn paid_fee(tx: &Transaction, input_capacities: &[u64]) -> Result<u64, String> {
    let inputs: u128 = input_capacities.iter().map(|c| u128::from(*c)).sum();
    let outputs: u128 = tx
        .raw()
        .outputs()
        .into_iter()
        .map(|o| u128::from(Unpack::<u64>::unpack(&o.capacity())))
        .sum();
    inputs
        .checked_sub(outputs)
        .and_then(|f| u64::try_from(f).ok())
        .ok_or_else(|| "outputs exceed inputs".to_string())
}

#[cfg(test)]
mod tests;
