"""Refuse to commit secrets (docs/SECURITY.md §4).

Scans the files git would commit (staged, or with --all every tracked file) for private keys,
credential assignments and known token shapes. Exits 1 with each finding; never prints the value.
Install once: git config core.hooksPath .githooks
"""
import re, subprocess, sys

PATTERNS = [
    ("private key block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("credential assignment", re.compile(r"(?i)\b[A-Z0-9_]*(SECRET|TOKEN|PRIVATE_KEY|PASSWORD|API_KEY|FUNDING_KEY)[A-Z0-9_]*\s*[:=]\s*['\"]?(?!\$|<|process\.env|required\(|env\.)[A-Za-z0-9+/=_\-]{24,}")),
    ("32-byte hex key", re.compile(r"(?i)(key|secret|seed)[^\n]{0,40}['\"=:\s]0x[0-9a-f]{64}\b")),
    ("JWT or biscuit token", re.compile(r"\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
]
SKIP = (".lock", "pnpm-lock.yaml", ".woff2", ".png", ".svg", ".wasm", ".ttf")
ALLOW = re.compile(r"secret-scan: allow")


def files(all_tracked: bool) -> list:
    cmd = ["git", "ls-files"] if all_tracked else ["git", "diff", "--cached", "--name-only", "--diff-filter=ACM"]
    return [f for f in subprocess.run(cmd, capture_output=True, text=True, check=True).stdout.splitlines() if f and not f.endswith(SKIP)]


def main() -> int:
    findings = []
    for path in files("--all" in sys.argv):
        if (path.endswith((".env", ".env.local")) or "/.env." in path or path.startswith(".env")) and not path.endswith(".env.example"):
            findings.append((path, 0, "an .env file"))
            continue
        try:
            text = open(path, encoding="utf-8", errors="ignore").read()
        except OSError:
            continue
        for n, line in enumerate(text.splitlines(), 1):
            if ALLOW.search(line):
                continue
            for name, rx in PATTERNS:
                if rx.search(line):
                    findings.append((path, n, name))
    for path, n, name in findings:
        print(f"secret-scan: {path}:{n}: looks like {name}")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
