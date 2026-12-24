"""Audio-reference conditioning for the Herrgotts H3 continuation chain.

These nodes deliberately leave the upstream v1.2.1 continuation nodes intact.
They add one time-bounded Ref2VA audio reference to every generated clip, while
preserving the original direct AV-latent handover in ``minimax_refs``.
"""

import logging

import torch
import torchaudio

import node_helpers

from .latent_math import FPS, temporal_shape
from .release_utils import duration_to_requested_frames
from .nodes import (
    H3ContinuousStartV11,
    H3ContinuousContinueV11,
    _empty_av_latent,
    _resize,
    _streams_from_latent,
    _prepare_qwen_reference_image,
)


_LOG = logging.getLogger("h3_continuous.audio_reference")


def _slice_and_encode_audio(audio_vae, audio, start_frame, frame_count):
    """Encode exactly this clip's song window as a standalone H3 audio ref."""
    if not isinstance(audio, dict) or "waveform" not in audio or "sample_rate" not in audio:
        raise ValueError("h3_continuous: reference_audio must be a ComfyUI AUDIO value")
    waveform = audio["waveform"]
    sample_rate = int(audio["sample_rate"])
    if waveform.ndim != 3 or sample_rate <= 0:
        raise ValueError("h3_continuous: reference_audio has an invalid waveform or sample rate")

    start_frame = max(0, int(start_frame))
    start_sample = round(start_frame / float(FPS) * sample_rate)
    sample_count = round(frame_count / float(FPS) * sample_rate)
    window = waveform[:1, :, start_sample:start_sample + sample_count]
    if int(window.shape[-1]) < sample_count:
        window = torch.nn.functional.pad(window, (0, sample_count - int(window.shape[-1])))
    if int(window.shape[-1]) == 0:
        raise ValueError("h3_continuous: reference_audio window is empty")

    vae_sample_rate = int(getattr(audio_vae, "audio_sample_rate", 32000))
    if sample_rate != vae_sample_rate:
        window = torchaudio.functional.resample(window, sample_rate, vae_sample_rate)
    latent = audio_vae.encode(window.movedim(1, -1))
    return {
        "kind": "audio",
        "ref_audio_t": int(latent.shape[-1]),
        "audio_latent": latent,
    }


def _base_options(conditioning):
    if not isinstance(conditioning, list) or not conditioning or not isinstance(conditioning[0], (list, tuple)):
        raise RuntimeError("h3_continuous: unexpected H3 conditioning payload")
    options = conditioning[0][1]
    if not isinstance(options, dict):
        raise RuntimeError("h3_continuous: H3 conditioning is missing its options")
    return options


def _with_audio_reference(clip, prompt, base_conditioning, audio_block):
    """Re-tokenize the prompt with an actual <Audio 1> presentation block.

    Keyframes remain native Herrgotts anchors in ``minimax_keyframes``.  They
    must not be added to ``minimax_ref_items`` unless matching persistent
    image-latent ref blocks are also created; doing only one of those two
    operations makes the H3 packed reference sequence internally inconsistent.
    """
    tokens = clip.tokenize(prompt, minimax_ref_items=[{"type": "audio"}])
    conditioning = clip.encode_from_tokens_scheduled(tokens)
    options = _base_options(base_conditioning)
    refs = list(options.get("minimax_refs") or [])
    refs.append(audio_block)
    values = {
        "minimax_refs": refs,
    }
    for key in ("minimax_keyframes", "minimax_frame_count"):
        if key in options:
            values[key] = options[key]
    return node_helpers.conditioning_set_values(conditioning, values)


def _encode_image_reference(vae, image, width, height, ref_image_size):
    resized = _prepare_qwen_reference_image(image, width, height, ref_image_size)
    latent = vae.encode(resized)
    return (
        {"type": "image", "data": resized},
        {
            "kind": "image",
            "latent_h": int(resized.shape[1]) // 16,
            "latent_w": int(resized.shape[2]) // 16,
            "latent": latent,
        },
    )


class H3ContinuousDigitalHumanStartV14:
    """Flexible digital-human start: optional first frame, visual refs and audio."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP",),
                "vae": ("VAE",),
                "prompt": ("STRING", {"multiline": True, "dynamicPrompts": True}),
                "width": ("INT", {"default": 864, "min": 32, "max": 16384, "step": 32}),
                "height": ("INT", {"default": 480, "min": 32, "max": 16384, "step": 32}),
                "duration": ("FLOAT", {"default": 5.0, "min": 0.25, "max": 150.0, "step": 0.1}),
                "audio_start_frame": ("INT", {"default": 0, "min": 0, "max": 10_000_000, "step": 1}),
                "ref_image_size": (["match", "max"], {"default": "match"}),
            },
            "optional": {
                "audio_vae": ("VAE",),
                "reference_audio": ("AUDIO",),
                "first_frame": ("IMAGE",),
                "character_image": ("IMAGE",),
                "scene_image": ("IMAGE",),
            },
        }

    CATEGORY = "Herrgotts H3 Infinite Continuation Suite"
    DESCRIPTION = "Digital-human Clip 1: optional native first-frame anchor, optional character/scene Ref2VA images, and optional bounded audio reference."
    RETURN_TYPES = ("CONDITIONING", "LATENT", "INT")
    RETURN_NAMES = ("positive", "latent", "audio_source_start_frame")
    FUNCTION = "build"

    def build(self, clip, vae, prompt, width, height, duration, audio_start_frame=0,
              ref_image_size="match", audio_vae=None, reference_audio=None,
              first_frame=None, character_image=None, scene_image=None):
        requested = duration_to_requested_frames(duration)
        latent, frame_count = _empty_av_latent(width, height, requested)
        ref_items = []
        ref_blocks = []
        for image in (character_image, scene_image):
            if image is None:
                continue
            item, block = _encode_image_reference(
                vae, image, width, height, ref_image_size
            )
            ref_items.append(item)
            ref_blocks.append(block)

        if (audio_vae is None) != (reference_audio is None):
            raise ValueError("h3_continuous: audio_vae and reference_audio must be provided together")
        if reference_audio is not None:
            ref_items.append({"type": "audio"})
            ref_blocks.append(_slice_and_encode_audio(
                audio_vae, reference_audio, audio_start_frame, frame_count
            ))

        tokenize_kwargs = {"minimax_ref_items": ref_items}
        first = None
        if first_frame is not None:
            first = _resize(first_frame[:1], width, height, "disabled")
            tokenize_kwargs["images"] = [first]
        tokens = clip.tokenize(prompt, **tokenize_kwargs)
        conditioning = clip.encode_from_tokens_scheduled(tokens)
        values = {"minimax_frame_count": frame_count}
        if first is not None:
            values["minimax_keyframes"] = [{
                "resolved_frame_index": 0,
                "latent": vae.encode(first),
            }]
        if ref_blocks:
            values["minimax_refs"] = ref_blocks
        conditioning = node_helpers.conditioning_set_values(conditioning, values)
        _LOG.info(
            "h3_continuous: flexible digital-human start | first=%s character=%s scene=%s audio=%s | %s H3 frames",
            first is not None, character_image is not None, scene_image is not None,
            reference_audio is not None, frame_count,
        )
        return (conditioning, latent, int(audio_start_frame))


class H3ContinuousAudioStartV12(H3ContinuousStartV11):
    """Clip 1: upstream native anchors plus a bounded <Audio 1> reference."""

    @classmethod
    def INPUT_TYPES(cls):
        base = super().INPUT_TYPES()
        required = dict(base["required"])
        required["audio_vae"] = ("VAE",)
        required["reference_audio"] = ("AUDIO",)
        required["audio_start_frame"] = ("INT", {"default": 0, "min": 0, "max": 10_000_000, "step": 1})
        return {"required": required, "optional": dict(base.get("optional", {}))}

    CATEGORY = "Herrgotts H3 Infinite Continuation Suite"
    DESCRIPTION = "v1.2 audio-reference Clip 1: native FL2VA anchors plus a time-bounded <Audio 1> song condition."
    RETURN_TYPES = ("CONDITIONING", "LATENT", "INT")
    RETURN_NAMES = ("positive", "latent", "audio_source_start_frame")

    def build(self, clip, vae, prompt, width, height, duration, first_frame, last_frame,
              audio_vae, reference_audio, audio_start_frame=0, ref_image_size="match",
              reference_image=None):
        base_conditioning, latent = super().build(
            clip, vae, prompt, width, height, duration, first_frame, last_frame,
            ref_image_size=ref_image_size, reference_image=reference_image,
        )
        requested = duration_to_requested_frames(duration)
        frame_count, _, _ = temporal_shape(requested)
        audio_block = _slice_and_encode_audio(audio_vae, reference_audio, audio_start_frame, frame_count)
        conditioning = _with_audio_reference(clip, prompt, base_conditioning, audio_block)
        _LOG.info(
            "h3_continuous: audio-reference start | source frames %s..%s | %s H3 frames",
            int(audio_start_frame), int(audio_start_frame) + frame_count - 1, frame_count,
        )
        return (conditioning, latent, int(audio_start_frame))


class H3ContinuousAudioStartI2VV13:
    """Clip 1 diagnostic: native first-frame I2VA plus bounded audio, no end anchor."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP",),
                "vae": ("VAE",),
                "audio_vae": ("VAE",),
                "reference_audio": ("AUDIO",),
                "audio_start_frame": ("INT", {"default": 0, "min": 0, "max": 10_000_000, "step": 1}),
                "prompt": ("STRING", {"multiline": True, "dynamicPrompts": True}),
                "width": ("INT", {"default": 864, "min": 32, "max": 16384, "step": 32}),
                "height": ("INT", {"default": 480, "min": 32, "max": 16384, "step": 32}),
                "duration": ("FLOAT", {"default": 5.0, "min": 0.25, "max": 150.0, "step": 0.1}),
                "first_frame": ("IMAGE",),
            }
        }

    CATEGORY = "Herrgotts H3 Infinite Continuation Suite"
    DESCRIPTION = "Diagnostic Clip 1: native I2VA first-frame anchor plus a bounded <Audio 1> reference; deliberately no Last Frame anchor."
    RETURN_TYPES = ("CONDITIONING", "LATENT", "INT")
    RETURN_NAMES = ("positive", "latent", "audio_source_start_frame")
    FUNCTION = "build"

    def build(self, clip, vae, audio_vae, reference_audio, audio_start_frame,
              prompt, width, height, duration, first_frame):
        requested = duration_to_requested_frames(duration)
        latent, frame_count = _empty_av_latent(width, height, requested)
        first = _resize(first_frame[:1], width, height, "disabled")
        tokens = clip.tokenize(prompt, images=[first])
        base_conditioning = clip.encode_from_tokens_scheduled(tokens)
        base_conditioning = node_helpers.conditioning_set_values(base_conditioning, {
            "minimax_keyframes": [{"resolved_frame_index": 0, "latent": vae.encode(first)}],
            "minimax_frame_count": frame_count,
        })
        audio_block = _slice_and_encode_audio(
            audio_vae, reference_audio, audio_start_frame, frame_count
        )
        conditioning = _with_audio_reference(
            clip, prompt, base_conditioning, audio_block
        )
        _LOG.info(
            "h3_continuous: audio-reference I2VA start without end anchor | source frames %s..%s | %s H3 frames",
            int(audio_start_frame), int(audio_start_frame) + frame_count - 1, frame_count,
        )
        return (conditioning, latent, int(audio_start_frame))


class H3ContinuousAudioContinueV12(H3ContinuousContinueV11):
    """Clip 2+: direct AV handover plus this clip's bounded song condition."""

    @classmethod
    def INPUT_TYPES(cls):
        base = super().INPUT_TYPES()
        required = dict(base["required"])
        required["audio_vae"] = ("VAE",)
        required["reference_audio"] = ("AUDIO",)
        required["previous_audio_source_start_frame"] = ("INT", {"default": 0, "min": 0, "max": 10_000_000, "step": 1, "forceInput": True})
        return {"required": required, "optional": dict(base.get("optional", {}))}

    CATEGORY = "Herrgotts H3 Infinite Continuation Suite"
    DESCRIPTION = "v1.2 audio-reference Clip 2+: direct AV-latent handover plus a time-bounded <Audio 1> song condition."
    RETURN_TYPES = ("CONDITIONING", "LATENT", "INT", "INT", "STRING", "INT")
    RETURN_NAMES = ("positive", "latent", "actual_head_context_frames", "ignored_tail_frames", "handover_info", "audio_source_start_frame")

    def build(self, clip, vae, previous_latent, prompt, width, height, duration,
              context_frames="22", handover_mode="auto", alignment_mode="phase_aligned_extended",
              manual_landing_tail_frames=34, audio_vae=None, reference_audio=None,
              previous_audio_source_start_frame=0, ref_image_size="match", handover=None, last_frame=None,
              reference_image=None):
        base = super().build(
            clip, vae, previous_latent, prompt, width, height, duration,
            context_frames=context_frames, handover_mode=handover_mode,
            alignment_mode=alignment_mode, manual_landing_tail_frames=manual_landing_tail_frames,
            ref_image_size=ref_image_size, handover=handover, last_frame=last_frame,
            reference_image=reference_image,
        )
        base_conditioning, latent, actual_context_frames, ignored_tail, info = base
        previous_video, _ = _streams_from_latent(previous_latent)
        previous_frame_count = int((previous_video.shape[2] - 2) // 5 * 17 + 5)
        audio_start_frame = max(
            0,
            int(previous_audio_source_start_frame) + previous_frame_count - int(ignored_tail) - int(actual_context_frames),
        )
        requested = duration_to_requested_frames(duration)
        frame_count, _, _ = temporal_shape(requested)
        audio_block = _slice_and_encode_audio(audio_vae, reference_audio, audio_start_frame, frame_count)
        conditioning = _with_audio_reference(clip, prompt, base_conditioning, audio_block)
        audio_info = (
            f"{info} | audio-reference source frames {int(audio_start_frame)}.."
            f"{int(audio_start_frame) + frame_count - 1}"
        )
        _LOG.info("h3_continuous: %s", audio_info)
        return (conditioning, latent, actual_context_frames, ignored_tail, audio_info, audio_start_frame)


NODE_CLASS_MAPPINGS = {
    "H3ContinuousDigitalHumanStartV14": H3ContinuousDigitalHumanStartV14,
    "H3ContinuousAudioStartV12": H3ContinuousAudioStartV12,
    "H3ContinuousAudioStartI2VV13": H3ContinuousAudioStartI2VV13,
    "H3ContinuousAudioContinueV12": H3ContinuousAudioContinueV12,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "H3ContinuousDigitalHumanStartV14": "H3 Infinite - Flexible Digital Human Start v1.4",
    "H3ContinuousAudioStartV12": "H3 Infinite - Start with Audio Reference v1.2",
    "H3ContinuousAudioStartI2VV13": "H3 Infinite - I2VA Start with Audio Reference (No End Anchor) v1.3 Diagnostic",
    "H3ContinuousAudioContinueV12": "H3 Infinite - Continue with Audio Reference v1.2",
}
