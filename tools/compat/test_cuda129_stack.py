import json
import time

import torch
import torch.nn.functional as F

import comfy_kitchen as ck
import comfy_kitchen.backends.eager as eager


def cosine(a: torch.Tensor, b: torch.Tensor) -> float:
    a32 = a.float().reshape(-1)
    b32 = b.float().reshape(-1)
    return float(F.cosine_similarity(a32, b32, dim=0).item())


def main() -> None:
    torch.manual_seed(20260810)
    started = time.perf_counter()
    result: dict[str, object] = {
        "torch": torch.__version__,
        "cuda_runtime": torch.version.cuda,
        "cuda_available": torch.cuda.is_available(),
    }
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is not available")

    device = torch.device("cuda:0")
    result["gpu"] = torch.cuda.get_device_name(device)
    compute_capability = torch.cuda.get_device_capability(device)
    result["compute_capability"] = list(compute_capability)

    mat_a = torch.randn((1024, 1024), device=device, dtype=torch.float16)
    mat_b = mat_a @ mat_a
    torch.cuda.synchronize()
    result["fp16_matmul_finite"] = bool(torch.isfinite(mat_b).all().item())

    weight = torch.randn((512, 512), device=device, dtype=torch.bfloat16)
    activation = torch.randn((8, 512), device=device, dtype=torch.bfloat16)
    q_weight, weight_scale = eager.quantize_int8_convrot_weight(weight, 256)
    restored_weight = eager.dequantize_int8_convrot_weight(q_weight, weight_scale, 256)
    int8_output = ck.int8_linear(
        activation,
        q_weight,
        weight_scale,
        out_dtype=torch.bfloat16,
        convrot=True,
        convrot_groupsize=256,
    )
    reference_output = F.linear(activation, weight)
    result["int8_convrot"] = {
        "q_dtype": str(q_weight.dtype),
        "weight_roundtrip_cosine": cosine(restored_weight, weight),
        "linear_output_cosine": cosine(int8_output, reference_output),
        "finite": bool(torch.isfinite(int8_output).all().item()),
    }

    if compute_capability[0] >= 10:
        nv_input = torch.randn((128, 256), device=device, dtype=torch.bfloat16)
        per_tensor_scale = torch.tensor(1.0, device=device, dtype=torch.float32)
        q_nvfp4, block_scales = ck.quantize_nvfp4(nv_input, per_tensor_scale)
        restored_nvfp4 = ck.dequantize_nvfp4(
            q_nvfp4,
            per_tensor_scale,
            block_scales,
            output_type=torch.bfloat16,
        )
        result["nvfp4"] = {
            "status": "passed",
            "q_dtype": str(q_nvfp4.dtype),
            "roundtrip_cosine": cosine(restored_nvfp4, nv_input),
            "finite": bool(torch.isfinite(restored_nvfp4).all().item()),
        }
    else:
        result["nvfp4"] = {
            "status": "skipped_non_blackwell_gpu",
            "required_target_validation": "RTX 5090 / sm_120",
        }

    torch.cuda.synchronize()
    result["peak_allocated_mb"] = round(torch.cuda.max_memory_allocated() / 1048576, 2)
    result["elapsed_seconds"] = round(time.perf_counter() - started, 3)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
