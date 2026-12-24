import importlib
import importlib.metadata as metadata

import torch


assert torch.__version__ == "2.8.0+cu129", torch.__version__
assert torch.version.cuda == "12.9", torch.version.cuda
assert torch.cuda.is_available()
assert torch.cuda.get_device_capability() == (8, 9), torch.cuda.get_device_capability()
assert metadata.version("triton-windows") == "3.7.1.post27", metadata.version("triton-windows")
sage_version = metadata.version("sageattention")
assert sage_version.startswith("2.2.0"), sage_version

import sageattention
from sageattention.core import get_cuda_arch_versions


architectures = get_cuda_arch_versions()
assert "sm89" in architectures, architectures
importlib.import_module("sageattention._fused")
importlib.import_module("sageattention._qattn_sm89")

query = torch.randn((1, 2, 64, 64), device="cuda", dtype=torch.float16)
key = torch.randn_like(query)
value = torch.randn_like(query)
output = sageattention.sageattn(query, key, value, tensor_layout="HND", is_causal=False)
torch.cuda.synchronize()

assert output.shape == query.shape, (output.shape, query.shape)
assert bool(torch.isfinite(output).all().item())

print("torch=" + torch.__version__)
print("cuda_runtime=" + str(torch.version.cuda))
print("gpu=" + torch.cuda.get_device_name())
print("cuda_capability=sm89")
print("triton=" + metadata.version("triton-windows"))
print("sageattention=" + sage_version)
print("sage_archs=" + "|".join(architectures))
print("sage_cuda_op=finite")
print("PRISM_H3_SAGE_SM89_TRITON371_ISOLATED_OK")
