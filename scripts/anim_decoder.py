from __future__ import annotations

import bisect
import math
import struct
import zlib
from typing import Any


def unity_to_gltf_vec3(v: tuple[float, float, float] | list[float]) -> list[float]:
    return [-float(v[0]), float(v[1]), float(v[2])]


def unity_to_gltf_quat(q: tuple[float, float, float, float] | list[float]) -> list[float]:
    x, y, z, w = float(q[0]), float(q[1]), float(q[2]), float(q[3])
    norm = math.sqrt(x * x + y * y + z * z + w * w)
    if norm > 1e-8:
        x, y, z, w = x / norm, y / norm, z / norm, w / norm
    else:
        x, y, z, w = 0.0, 0.0, 0.0, 1.0
    return [x, -y, -z, w]


def unity_euler_deg_to_quat(ex: float, ey: float, ez: float) -> tuple[float, float, float, float]:
    """Convert Unity Euler angles (degrees, intrinsic Z-X-Y -> q = qy * qx * qz) to Unity quaternion (x, y, z, w)."""
    rx = math.radians(ex) * 0.5
    ry = math.radians(ey) * 0.5
    rz = math.radians(ez) * 0.5
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    # q = qy * qx * qz
    x = cy * sx * cz + sy * cx * sz
    y = sy * cx * cz - cy * sx * sz
    z = cy * cx * sz - sy * sx * cz
    w = cy * cx * cz + sy * sx * sz
    return (x, y, z, w)


def build_bone_crc_map(bone_paths: dict[str, int]) -> dict[int, int]:
    """Build a Unity CRC32 -> glTF node index map from all suffixes of every bone's hierarchy path."""
    crc_map: dict[int, int] = {}
    # Sort shortest-first or longest-first: prefer longer/more-specific paths first, then fill suffixes if not colliding
    for full_path, node_idx in bone_paths.items():
        parts = [p for p in full_path.split("/") if p]
        for start in range(len(parts)):
            rel = "/".join(parts[start:])
            crc = zlib.crc32(rel.encode("utf-8")) & 0xFFFFFFFF
            if start == 0 or crc not in crc_map:
                crc_map[crc] = node_idx
    return crc_map


def _parse_streamed_clip(streamed_clip: Any) -> dict[int, tuple[list[float], list[tuple[float, float, float, float]]]]:
    """Parse Unity StreamedClip uint32 word array into per-curve (times, coeffs) lists."""
    words = list(getattr(streamed_clip, "data", []) or [])
    curves_times: dict[int, list[float]] = {}
    curves_coeffs: dict[int, list[tuple[float, float, float, float]]] = {}
    idx = 0
    total = len(words)
    while idx + 2 <= total:
        t = struct.unpack("<f", struct.pack("<I", words[idx] & 0xFFFFFFFF))[0]
        count = words[idx + 1]
        idx += 2
        valid_time = not (math.isnan(t) or math.isinf(t) or t < -1e10 or t > 1e10)
        for _ in range(count):
            if idx + 5 > total:
                break
            cidx = words[idx]
            if valid_time:
                c0, c1, c2, c3 = struct.unpack(
                    "<4f",
                    struct.pack(
                        "<4I",
                        words[idx + 1] & 0xFFFFFFFF,
                        words[idx + 2] & 0xFFFFFFFF,
                        words[idx + 3] & 0xFFFFFFFF,
                        words[idx + 4] & 0xFFFFFFFF,
                    ),
                )
                curves_times.setdefault(cidx, []).append(t)
                curves_coeffs.setdefault(cidx, []).append((c0, c1, c2, c3))
            idx += 5
    return {cidx: (curves_times[cidx], curves_coeffs[cidx]) for cidx in curves_times}


def _eval_streamed(curve_data: tuple[list[float], list[tuple[float, float, float, float]]], t: float) -> float:
    times, coeffs = curve_data
    pos = bisect.bisect_right(times, t) - 1
    if pos < 0:
        return coeffs[0][3]
    t0 = times[pos]
    c0, c1, c2, c3 = coeffs[pos]
    dt = t - t0
    return ((c0 * dt + c1) * dt + c2) * dt + c3


def _eval_dense(sample_array: list[float], frame_count: int, curve_count: int, begin_time: float, sample_rate: float, local_curve: int, t: float) -> float:
    if frame_count <= 0 or curve_count <= 0:
        return 0.0
    if frame_count == 1 or sample_rate <= 0:
        return float(sample_array[local_curve])
    f = (t - begin_time) * sample_rate
    if f <= 0.0:
        return float(sample_array[local_curve])
    if f >= frame_count - 1:
        return float(sample_array[(frame_count - 1) * curve_count + local_curve])
    i0 = int(f)
    frac = f - i0
    v0 = float(sample_array[i0 * curve_count + local_curve])
    v1 = float(sample_array[(i0 + 1) * curve_count + local_curve])
    return v0 + (v1 - v0) * frac


def _binding_dim(gb: Any) -> int:
    if getattr(gb, "typeID", 0) == 4:
        attr = getattr(gb, "attribute", 0)
        if attr in (1, 3, 4):
            return 3
        if attr == 2:
            return 4
    return 1


def decode_animation_clip(
    clip: Any,
    bone_crc_map: dict[int, int],
    *,
    sample_rate: float = 30.0,
    max_duration: float = 30.0,
) -> dict[str, Any] | None:
    """
    Decode a Unity Generic Transform AnimationClip into glTF-ready channel tracks.
    Returns:
      {
        "name": str,
        "duration": float,
        "times": list[float],
        "tracks": [
          {"node": int, "path": "translation"|"rotation"|"scale", "values": list[list[float]], "constant": bool}
        ]
      }
    """
    clip_name = (getattr(clip, "m_Name", "") or "").strip()
    mc = getattr(clip, "m_MuscleClip", None)
    if mc is None:
        return None
    duration = float(getattr(mc, "m_StopTime", 0.0) or 0.0)
    if duration <= 1e-4 or math.isnan(duration) or math.isinf(duration):
        return None
    duration = min(duration, max_duration)

    clip_ptr = getattr(mc, "m_Clip", None)
    cdata = getattr(clip_ptr, "data", clip_ptr) if clip_ptr is not None else None
    if cdata is None:
        return None

    binding = getattr(clip, "m_ClipBindingConstant", None)
    gbs = list(getattr(binding, "genericBindings", []) or []) if binding is not None else []
    if not gbs:
        return None

    sc = getattr(cdata, "m_StreamedClip", None)
    dc = getattr(cdata, "m_DenseClip", None)
    cc = getattr(cdata, "m_ConstantClip", None)

    streamed_count = int(getattr(sc, "curveCount", 0) or 0) if sc is not None else 0
    dense_count = int(getattr(dc, "m_CurveCount", 0) or 0) if dc is not None else 0
    dense_frames = int(getattr(dc, "m_FrameCount", 0) or 0) if dc is not None else 0
    dense_sr = float(getattr(dc, "m_SampleRate", 30.0) or 30.0) if dc is not None else 30.0
    dense_begin = float(getattr(dc, "m_BeginTime", 0.0) or 0.0) if dc is not None else 0.0
    dense_samples = list(getattr(dc, "m_SampleArray", []) or []) if dc is not None else []
    const_data = list(getattr(cc, "data", []) or []) if cc is not None else []

    streamed_curves = _parse_streamed_clip(sc) if sc is not None and streamed_count > 0 else {}

    def eval_curve(cidx: int, t: float) -> float:
        if cidx < streamed_count:
            cd = streamed_curves.get(cidx)
            return _eval_streamed(cd, t) if cd is not None else 0.0
        if cidx < streamed_count + dense_count:
            return _eval_dense(dense_samples, dense_frames, dense_count, dense_begin, dense_sr, cidx - streamed_count, t)
        const_idx = cidx - streamed_count - dense_count
        if 0 <= const_idx < len(const_data):
            return float(const_data[const_idx])
        return 0.0

    # Uniform sample times from 0..duration
    num_steps = max(2, int(round(duration * sample_rate)) + 1)
    times = [duration * (i / (num_steps - 1)) for i in range(num_steps)]

    tracks: list[dict[str, Any]] = []
    seen_targets: set[tuple[int, str]] = set()
    cptr = 0
    for gb in gbs:
        dim = _binding_dim(gb)
        base_cidx = cptr
        cptr += dim
        if getattr(gb, "typeID", 0) != 4:
            continue
        attr = getattr(gb, "attribute", 0)
        if attr not in (1, 2, 3, 4):
            continue
        node_idx = bone_crc_map.get(int(gb.path) & 0xFFFFFFFF)
        if node_idx is None:
            continue

        if attr == 1:
            gltf_path = "translation"
        elif attr in (2, 4):
            gltf_path = "rotation"
        else:
            gltf_path = "scale"

        if (node_idx, gltf_path) in seen_targets:
            continue
        seen_targets.add((node_idx, gltf_path))

        # Check if all constituent curves are constant-only
        all_const = all(base_cidx + k >= streamed_count + dense_count for k in range(dim))
        sample_times = [0.0, duration] if all_const else times

        values: list[list[float]] = []
        prev_q: list[float] | None = None
        for t in sample_times:
            raw = [eval_curve(base_cidx + k, t) for k in range(dim)]
            if attr == 1:
                values.append(unity_to_gltf_vec3(raw))
            elif attr == 2:
                q = unity_to_gltf_quat(raw)
                if prev_q is not None and sum(a * b for a, b in zip(prev_q, q)) < 0.0:
                    q = [-c for c in q]
                prev_q = q
                values.append(q)
            elif attr == 4:
                q = unity_to_gltf_quat(unity_euler_deg_to_quat(raw[0], raw[1], raw[2]))
                if prev_q is not None and sum(a * b for a, b in zip(prev_q, q)) < 0.0:
                    q = [-c for c in q]
                prev_q = q
                values.append(q)
            else:
                values.append([float(raw[0]), float(raw[1]), float(raw[2])])

        # Detect practically constant tracks to save space
        is_constant = all_const
        if not is_constant and len(values) > 2:
            first = values[0]
            if all(max(abs(a - b) for a, b in zip(v, first)) < 1e-5 for v in values[1:]):
                values = [first, first]
                is_constant = True

        tracks.append(
            {
                "node": node_idx,
                "path": gltf_path,
                "values": values,
                "constant": is_constant,
            }
        )

    if not tracks:
        return None
    return {
        "name": clip_name or "clip",
        "duration": duration,
        "times": times,
        "tracks": tracks,
    }
