# FaceRefine 运行适配组件

配合 Studio 的多人精修接口使用，将本目录放入目标 ComfyUI 的 custom_nodes 后重启该实例。

提供：
- GET /prism_face_refine/capabilities：检查 Python 依赖和本地身份权重，不自动下载模型。
- PRISMFaceAudio：为采样阶段补齐无音轨输入；成片仍使用原视频的音轨与帧率。

依赖原版 ComfyUI-H3-FaceRefine（本轮固定 d8521d14fe0d721d80cd9417fff5a559cbc21aba）、ComfyUI-H3-NativeAudioLock，以及带 VIDEO 输出的 SaveVideo 核心节点。Python 依赖包括 ultralytics、scipy、insightface、onnxruntime、scenedetect；身份模型位于 models/insightface/models/buffalo_l/det_10g.onnx 和 w600k_r50.onnx。

本轮在 D:/AI/h3-facerefine-trial-20260928 独立 deps 目录验证 InsightFace 2.0、ONNX Runtime 1.30.0（CPU）、PySceneDetect 0.7.1。依赖通过 --target / --no-deps 补齐，没有覆盖正式 Python 环境。模型来自 InsightFace 官方 model-zoo 发布。

完整验收记录见 ../../.ai-pm/sessions/2026-09-29-studio-multiface.md。正式客户端发布需一并部署原版节点、本组件、依赖、权重和桥接；仅更新网页不能补齐后端。
