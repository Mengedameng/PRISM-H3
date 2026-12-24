from __future__ import annotations

import argparse
from pathlib import Path

import huggingface_hub


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("audio", type=Path)
    args = parser.parse_args()

    local_files = {
        "htdemucs.yaml": args.model_dir / "htdemucs.yaml",
        "955717e8.safetensors": args.model_dir / "955717e8.safetensors",
    }

    def local_hf_hub_download(repo_id: str, filename: str, *unused_args, **unused_kwargs) -> str:
        try:
            path = local_files[filename]
        except KeyError as exc:
            raise RuntimeError(f"Unexpected Demucs model request: {repo_id}/{filename}") from exc
        if not path.is_file():
            raise FileNotFoundError(path)
        return str(path)

    huggingface_hub.hf_hub_download = local_hf_hub_download

    import demucs.separate

    demucs.separate.main(
        [
            "-n",
            "htdemucs",
            "--two-stems=vocals",
            "--float32",
            "-d",
            "cpu",
            "-o",
            str(args.output_dir),
            str(args.audio),
        ]
    )


if __name__ == "__main__":
    main()
