from __future__ import annotations

import runpy
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit("usage: comfy-extra-site-wrapper.py EXTRA_SITE COMFY_MAIN [COMFY_ARGS...]")
    extra_site = str(Path(sys.argv[1]).resolve())
    comfy_main = str(Path(sys.argv[2]).resolve())
    sys.path.insert(0, extra_site)
    sys.argv = [comfy_main, *sys.argv[3:]]
    runpy.run_path(comfy_main, run_name="__main__")


if __name__ == "__main__":
    main()
