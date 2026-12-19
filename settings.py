"""Windows local runtime. No public bind, auto-login or shared account service."""
import os
import hashlib
from pathlib import Path

N = 18
REVISION = 9
ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = int(os.environ.get("PORT", "8618"))
if not 1 <= PORT <= 65535:
    raise SystemExit("PORT 必须在 1 到 65535 之间。")
STORE = (ROOT / os.environ.get("SAIG_DATA", "runtime")).resolve()
DB = STORE / "store.sqlite"
OFFLINE = os.environ.get("SAIG_OFFLINE") == "1"
CHECK = os.environ.get("SAIG_CHECK") == "1" and STORE.parent == (ROOT / "tests").resolve() and STORE.name.startswith(".tmp-")

# Local launch compatibility only. Do not return paths, account data or credentials.
def launch_id():
    parts = [os.path.normcase(str(p)) for p in (ROOT, STORE)]
    parts += [str(OFFLINE), str(CHECK)]
    return hashlib.sha256("\0".join(parts).encode("utf-8")).hexdigest()
