"""Run all seven offline Chromium checks. No installed updater or business data required."""
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Start long checks first. Each owns its own browser and temporary fixtures.
SUITES = (
    "duplicate_notice", "sku_photo_recovery", "viewport_layout", "compact_layout",
    "offline_preview", "live_remarks", "extension_reload",
)


def run(name):
    start = time.monotonic()
    script = ROOT / "tests" / f"test_{name}.py"
    result = subprocess.run([sys.executable, str(script)], cwd=ROOT)
    print(f"{name}: exit {result.returncode}, {time.monotonic() - start:.2f}s", flush=True)
    return result.returncode


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=5) as pool:
        codes = list(pool.map(run, SUITES))
    sys.exit(int(any(codes)))
