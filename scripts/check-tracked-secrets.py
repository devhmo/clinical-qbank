"""Check reachable Git blobs for common credential formats without printing credentials."""
import base64
import gzip
import json
import re
import subprocess

patterns = {
    "private key": rb"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----",
    "GitHub token": rb"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b",
    "Supabase secret key": rb"\bsb_secret_[A-Za-z0-9_-]{20,}\b",
    "database password URL": rb"postgres(?:ql)?://[^/\s:@]+:[A-Za-z0-9%_!~.-]{12,}@[^/\s]+",
    "AWS access key ID": rb"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b",
}
compiled = {name: re.compile(pattern) for name, pattern in patterns.items()}
jwt = re.compile(rb"\beyJ[\w-]{6,}\.([\w-]{10,})\.[\w-]{12,}\b")
objects = subprocess.check_output(["git","rev-list","--objects","--all"]).splitlines()
proc = subprocess.Popen(["git","cat-file","--batch"],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
count = findings = 0
for item in objects:
    sha, _, path = item.partition(b" ")
    proc.stdin.write(sha+b"\n")
    proc.stdin.flush()
    header = proc.stdout.readline().split()
    if len(header) != 3:
        raise RuntimeError("Unreadable Git object")
    data = proc.stdout.read(int(header[2]))
    proc.stdout.read(1)
    if header[1] != b"blob":
        continue
    count += 1
    if data.startswith(b"\x1f\x8b"):
        data = gzip.decompress(data)
    kinds = [name for name, pattern in compiled.items() if pattern.search(data)]
    for match in jwt.finditer(data):
        try:
            payload = json.loads(base64.urlsafe_b64decode(match[1] + b"==="))
        except (ValueError, UnicodeDecodeError):
            continue
        if isinstance(payload,dict) and payload.get("role") == "service_role":
            kinds.append("Supabase service-role JWT")
            break
    if kinds:
        findings += 1
        print("Review:", path.decode(errors="replace"), ", ".join(kinds))
proc.stdin.close()
if proc.wait() != 0:
    raise RuntimeError("Git object scan failed")
print(f"Checked {count} Git blobs; {findings} require review.")
raise SystemExit(bool(findings))
