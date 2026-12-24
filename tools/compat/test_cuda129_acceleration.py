import json
import inspect
import time

import torch
import triton
from sageattention import sageattn
import sageattention.core as sage_core


def main() -> None:
    started = time.perf_counter()
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is not available")
    if torch.__version__ != "2.8.0+cu129":
        raise RuntimeError(f"Unexpected torch version: {torch.__version__}")
    if torch.version.cuda != "12.9":
        raise RuntimeError(f"Unexpected CUDA runtime: {torch.version.cuda}")
    if triton.__version__ != "3.4.0":
        raise RuntimeError(f"Unexpected Triton version: {triton.__version__}")

    device = torch.device("cuda:0")
    torch.manual_seed(20260810)
    q = torch.randn((1, 128, 4, 64), device=device, dtype=torch.float16)
    k = torch.randn((1, 128, 4, 64), device=device, dtype=torch.float16)
    v = torch.randn((1, 128, 4, 64), device=device, dtype=torch.float16)
    output = sageattn(q, k, v, tensor_layout="NHD", is_causal=False)
    torch.cuda.synchronize()
    if output.shape != q.shape:
        raise RuntimeError(f"Unexpected SageAttention output shape: {tuple(output.shape)}")
    if not torch.isfinite(output).all().item():
        raise RuntimeError("SageAttention output contains non-finite values")

    sage_dispatch_source = inspect.getsource(sage_core.sageattn)
    sm120_route_declared = 'arch == "sm120"' in sage_dispatch_source
    if not sm120_route_declared:
        raise RuntimeError("Installed SageAttention package does not declare an sm_120 dispatch route")

    result = {
        "passed": True,
        "torch": torch.__version__,
        "cuda_runtime": torch.version.cuda,
        "triton": triton.__version__,
        "gpu": torch.cuda.get_device_name(device),
        "compute_capability": list(torch.cuda.get_device_capability(device)),
        "local_detected_arches": sage_core.get_cuda_arch_versions(),
        "sm120_route_declared": sm120_route_declared,
        "output_shape": list(output.shape),
        "output_finite": True,
        "elapsed_seconds": round(time.perf_counter() - started, 3),
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
