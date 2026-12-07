//! Chain-side logic of the Tsunagu pocket that needs no network and no browser: the per-asset
//! commitment lineage checks, the watchtower settlement funding, the plain-CKB fee reserve and
//! the cooperative close fee. The WASM bindings feed it data read from the wallet's own CKB
//! source; everything here is deterministic and tested natively.

pub mod close;
pub mod lineage;
pub mod opening;
pub mod reserve;
pub mod settle;
