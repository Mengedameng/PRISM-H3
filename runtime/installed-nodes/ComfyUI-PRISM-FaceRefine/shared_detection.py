"""One source-frame detection for all independently selected refinement subjects."""
import importlib
import os
import time


def source_key(path, detector, confidence, cut_detection, cut_threshold):
    stat = os.stat(path)
    return (os.path.realpath(path), stat.st_mtime_ns, stat.st_size, str(detector),
            float(confidence), str(cut_detection), float(cut_threshold))


def detect_source(N, images, audio, fps, video, detector, confidence,
                  cut_detection, cut_threshold, picker=None, interrupt=lambda: None):
    started = time.perf_counter()
    path = N._resolve_video(video)
    key = source_key(path, detector, confidence, cut_detection, cut_threshold)
    B, H, W, _ = images.shape
    cached = None
    expected_settings = (str(detector), float(confidence), str(cut_detection), float(cut_threshold), 0, 0, 1)
    if picker is not None:
        candidate = picker._CACHE.get('data')
        if (candidate and os.path.realpath(candidate['path']) == key[0] and
                candidate.get('source_stamp') == key[1:3] and candidate.get('detection_settings') == expected_settings and
                (candidate['B'], candidate['H'], candidate['W']) == (B, H, W)):
            cached = candidate
    if cached is not None:
        boxes, confs, segments = cached['all_boxes'], cached['all_confs'], cached['segs']
        note = 'Reused source detection from face preview'
    else:
        model = N._load_detector(detector)
        cut_det = cut_tc = None
        cuts, boxes, confs = [], [], []
        note = ''
        if cut_detection != 'none':
            try:
                cut_det, cut_tc = N._make_cut_detector(cut_threshold)
            except Exception as error:
                note = f'cut detection unavailable, treating the video as one shot: {error}'
        for i in range(B):
            interrupt()
            bgr = N._to_bgr_u8(images[i])
            if cut_det is not None:
                cuts.extend(int(t.get_frames()) for t in cut_det.process_frame(cut_tc(i, fps=24.0), bgr))
            result = model.predict(bgr, conf=confidence, verbose=False)[0]
            boxes.append([[float(v) for v in q] for q in result.boxes.xyxy.tolist()])
            scores = getattr(result.boxes, 'conf', None)
            confs.append([float(c) for c in scores.tolist()] if scores is not None else [1.0] * len(boxes[-1]))
        segments = N._segments(B, cuts)
    if not any(boxes):
        raise ValueError('No face detected in the source video')
    metrics = dict(frames=int(B), preview_cache=cached is not None, elapsed_s=time.perf_counter()-started)
    print(f'[PRISMFaceDetect] frames={B} preview_cache={cached is not None} elapsed_s={metrics["elapsed_s"]:.3f}', flush=True)
    return dict(images=images, audio=audio, fps=fps, boxes=boxes, confs=confs,
                segments=segments, source_key=key, note=note, metrics=metrics)


class PRISMFaceDetect:
    @classmethod
    def INPUT_TYPES(cls):
        import nodes
        N = importlib.import_module(nodes.NODE_CLASS_MAPPINGS['H3FaceSelect'].__module__)
        return {'required': {'video': ('STRING',), 'images': ('IMAGE',), 'fps': ('FLOAT',),
                'detector': (N._detector_list(),), 'confidence': ('FLOAT', {'default': .35}),
                'cut_detection': (N._CUT_MODES, {'default': 'none'}),
                'cut_threshold': ('FLOAT', {'default': 3.0})}, 'optional': {'audio': ('AUDIO',)}}
    RETURN_TYPES = ('H3FACEDETECTION',)
    FUNCTION = 'detect'
    OUTPUT_NODE = True
    CATEGORY = 'PRISM/Face Refine'

    @classmethod
    def IS_CHANGED(cls, video, detector, confidence, cut_detection, cut_threshold, **kwargs):
        import nodes
        N = importlib.import_module(nodes.NODE_CLASS_MAPPINGS['H3FaceSelect'].__module__)
        return str(source_key(N._resolve_video(video), detector, confidence, cut_detection, cut_threshold))

    def detect(self, images, fps, video, detector, confidence, cut_detection, cut_threshold, audio=None):
        import nodes
        import comfy.model_management as mm
        N = importlib.import_module(nodes.NODE_CLASS_MAPPINGS['H3FaceSelect'].__module__)
        picker = importlib.import_module(N.__package__ + '.picker_api')
        result = detect_source(N, images, audio, fps, video, detector, confidence,
                               cut_detection, cut_threshold, picker, mm.throw_exception_if_processing_interrupted)
        return {'ui': {'face_detection': [result['metrics']]}, 'result': (result,)}
