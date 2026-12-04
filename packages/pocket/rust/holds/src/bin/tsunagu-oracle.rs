//! Native oracle CLI used by the spike server (stands in for Tsunagu's oracle service).
//! State is a JSON file holding the oracle key and nonce bindings (spike: plaintext).
use std::{fs, process::ExitCode};

use tsunagu_holds::{verify_blame, BlameProof, Oracle, Statement};

fn run(args: &[String]) -> Result<String, String> {
    let state_path = args.get(1).ok_or("usage: tsunagu-oracle <cmd> <state.json> [...]")?;
    let load = || -> Result<Oracle, String> {
        serde_json::from_slice(&fs::read(state_path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    };
    let save = |o: &Oracle| -> Result<(), String> {
        let tmp = format!("{state_path}.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(o).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        fs::rename(&tmp, state_path).map_err(|e| e.to_string())
    };
    let statement = |i: usize| -> Result<Statement, String> {
        serde_json::from_str(args.get(i).ok_or("missing statement JSON")?).map_err(|e| e.to_string())
    };
    match args[0].as_str() {
        "init" => {
            if fs::metadata(state_path).is_ok() {
                return Err("state exists; refusing to overwrite oracle key".into());
            }
            let o = Oracle::generate().map_err(|e| e.to_string())?;
            save(&o)?;
            Ok(hex::encode(o.public_key().map_err(|e| e.to_string())?))
        }
        "pubkey" => Ok(hex::encode(load()?.public_key().map_err(|e| e.to_string())?)),
        "precommit" => {
            let mut o = load()?;
            let r = o.precommit(&statement(2)?).map_err(|e| e.to_string())?;
            save(&o)?;
            Ok(hex::encode(r))
        }
        "sign" => {
            let nonce = hex::decode(args.get(3).ok_or("missing nonce")?).map_err(|e| e.to_string())?;
            let att = load()?.sign(&statement(2)?, &nonce).map_err(|e| e.to_string())?;
            serde_json::to_string(&att).map_err(|e| e.to_string())
        }
        "verify-blame" => {
            let proof: BlameProof = serde_json::from_str(args.get(2).ok_or("missing proof")?).map_err(|e| e.to_string())?;
            Ok(format!("{:?}", verify_blame(&proof)))
        }
        other => Err(format!("unknown command {other}")),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        eprintln!("usage: tsunagu-oracle <init|pubkey|precommit|sign|verify-blame> <state.json> [...]");
        return ExitCode::from(2);
    }
    match run(&args) {
        Ok(out) => {
            println!("{out}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::from(1)
        }
    }
}
