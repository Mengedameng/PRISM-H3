from __future__ import annotations

import argparse
from pathlib import Path

from huggingface_hub import snapshot_download


REPO_ID = "Abiray/MiniMax-H3-GGUF"
REVISION = "8da9bb6ba9d55b4c908a86b743fca92998ce5fb2"
FILES = [
    "unet/MiniMax-H3-FL2VA-Q3_K_M.gguf",
    "text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf",
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    destination = args.destination.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    resolved = snapshot_download(
        repo_id=REPO_ID,
        revision=REVISION,
        local_dir=destination,
        allow_patterns=FILES,
        max_workers=2,
    )
    print(resolved)


if __name__ == "__main__":
    main()
