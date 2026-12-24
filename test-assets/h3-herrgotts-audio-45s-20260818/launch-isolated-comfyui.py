import json
import runpy
import sys
from pathlib import Path


CORE = Path(r"E:\AI\ComfyUI-H3-herrgott-v121-lab\ComfyUI-core")
MAIN = CORE / "main.py"

# python_embeded/python313._pth pins the formal ComfyUI directory ahead of the
# current working directory. Insert the isolated core explicitly before any
# ComfyUI module is imported.
sys.path.insert(0, str(CORE))

if "--prism-import-probe" in sys.argv:
    import execution
    import comfy.model_base

    print(json.dumps({
        "execution": str(Path(execution.__file__).resolve()),
        "model_base": str(Path(comfy.model_base.__file__).resolve()),
        "sys_path_0": sys.path[0],
    }, ensure_ascii=False))
else:
    sys.argv[0] = str(MAIN)
    runpy.run_path(str(MAIN), run_name="__main__")
