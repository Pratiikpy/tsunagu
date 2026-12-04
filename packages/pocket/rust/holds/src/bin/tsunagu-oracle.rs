//! Tsunagu's oracle (ADR-5). It pre-commits one nonce per group-order statement and, once the
//! order has filled, signs that statement. The signature, together with the creator's own key, is
//! what opens each fan's held secret. Neither the creator alone nor Tsunagu alone can open one.
//!
//! The oracle key never leaves this process. Its state (the key and every nonce binding) is a
//! file encrypted with ChaCha20-Poly1305 under `TSUNAGU_ORACLE_SECRET` (32 bytes, hex). Every
//! command takes an exclusive lock on `<state>.lock` for its whole read-modify-write, and writes
//! through a synced temporary file and an atomic rename. Two signatures under one nonce would
//! reveal the key, so losing a nonce binding to a race or a torn write must be impossible.
//!
//! Usage: tsunagu-oracle <init|pubkey|precommit|sign|verify-blame> <state> [args]
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    process::ExitCode,
};

use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    ChaCha20Poly1305, Key, Nonce,
};
use tsunagu_holds::{verify_blame, BlameProof, Oracle, Statement};

const AAD: &[u8] = b"tsunagu/oracle-state/v1";
const SECRET_ENV: &str = "TSUNAGU_ORACLE_SECRET";

fn cipher() -> Result<ChaCha20Poly1305, String> {
    let hex_key = std::env::var(SECRET_ENV).map_err(|_| format!("{SECRET_ENV} is not set"))?;
    let key = hex::decode(hex_key.trim()).map_err(|_| format!("{SECRET_ENV} must be hex"))?;
    if key.len() != 32 {
        return Err(format!("{SECRET_ENV} must be 32 bytes"));
    }
    Ok(ChaCha20Poly1305::new(Key::from_slice(&key)))
}

fn load(path: &str) -> Result<Oracle, String> {
    let sealed = fs::read(path).map_err(|e| format!("read state: {e}"))?;
    if sealed.len() < 12 {
        return Err("state file is corrupt".into());
    }
    let (nonce, body) = sealed.split_at(12);
    let plain = cipher()?
        .decrypt(Nonce::from_slice(nonce), Payload { msg: body, aad: AAD })
        .map_err(|_| "state cannot be decrypted with this secret".to_string())?;
    serde_json::from_slice(&plain).map_err(|e| format!("state is malformed: {e}"))
}

fn save(path: &str, oracle: &Oracle) -> Result<(), String> {
    let plain = serde_json::to_vec(oracle).map_err(|e| e.to_string())?;
    let mut nonce = [0u8; 12];
    getrandom::fill(&mut nonce).map_err(|e| e.to_string())?;
    let body = cipher()?
        .encrypt(Nonce::from_slice(&nonce), Payload { msg: &plain, aad: AAD })
        .map_err(|_| "encryption failed".to_string())?;
    let tmp = format!("{path}.tmp");
    let mut f = File::create(&tmp).map_err(|e| format!("write state: {e}"))?;
    f.write_all(&nonce).and_then(|_| f.write_all(&body)).and_then(|_| f.sync_all()).map_err(|e| format!("write state: {e}"))?;
    drop(f);
    fs::rename(&tmp, path).map_err(|e| format!("replace state: {e}"))
}

fn statement(args: &[String], i: usize) -> Result<Statement, String> {
    serde_json::from_str(args.get(i).ok_or("missing statement JSON")?).map_err(|e| e.to_string())
}

fn run(args: &[String]) -> Result<String, String> {
    let path = args.get(1).ok_or("usage: tsunagu-oracle <cmd> <state> [...]")?;
    // One command at a time across processes, for the whole read-modify-write.
    let lock = OpenOptions::new().create(true).truncate(false).write(true).open(format!("{path}.lock")).map_err(|e| format!("lock: {e}"))?;
    lock.lock().map_err(|e| format!("lock: {e}"))?;
    match args[0].as_str() {
        "init" => {
            if fs::metadata(path).is_ok() {
                return Err("state exists; refusing to overwrite the oracle key".into());
            }
            let o = Oracle::generate().map_err(|e| e.to_string())?;
            save(path, &o)?;
            Ok(hex::encode(o.public_key().map_err(|e| e.to_string())?))
        }
        "pubkey" => Ok(hex::encode(load(path)?.public_key().map_err(|e| e.to_string())?)),
        "precommit" => {
            let mut o = load(path)?;
            let r = o.precommit(&statement(args, 2)?).map_err(|e| e.to_string())?;
            save(path, &o)?;
            Ok(hex::encode(r))
        }
        "sign" => {
            let nonce = hex::decode(args.get(3).ok_or("missing nonce")?).map_err(|e| e.to_string())?;
            let att = load(path)?.sign(&statement(args, 2)?, &nonce).map_err(|e| e.to_string())?;
            serde_json::to_string(&att).map_err(|e| e.to_string())
        }
        "verify-blame" => {
            let proof: BlameProof = serde_json::from_str(args.get(2).ok_or("missing proof")?).map_err(|e| e.to_string())?;
            Ok(format!("{}", verify_blame(&proof).unwrap_or(false)))
        }
        other => Err(format!("unknown command {other}")),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        eprintln!("usage: tsunagu-oracle <init|pubkey|precommit|sign|verify-blame> <state> [...]");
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
