from __future__ import annotations

import argparse
import io
import json as json_mod
import math
import re
import shutil
import struct
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from anim_decoder import build_bone_crc_map, decode_animation_clip, unity_to_gltf_quat, unity_to_gltf_vec3
from character_catalog import CHARACTER_CATALOG, STYLE_RIGS, resolve_catalog_key
from common import (
    BUNDLES_ROOT,
    EXTRACTED,
    REPORTS,
    BundleResolver,
    load_unitypy,
    pptr_file_id,
    pptr_path_id,
    safe_name,
    write_json,
)

TEXTURE_PROPERTY_PRIORITY = [
    "_BaseMap",
    "_MainTex",
    "_BaseColorMap",
    "_BaseColorTex",
    "_Diffuse",
]
GENERIC_MATERIAL_NAMES = {"Lit", "EmoteMesh_FacePlate", "Default-Material"}
EMOTE_RE = re.compile(r"_Emote([A-Za-z0-9]+)$")


def pack_glb(gltf_json: dict[str, Any], bin_data: bytes) -> bytes:
    json_bytes = json_mod.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    json_padded = json_bytes + b" " * (-len(json_bytes) % 4)
    bin_padded = bin_data + b"\x00" * (-len(bin_data) % 4)
    total = 12 + 8 + len(json_padded) + (8 + len(bin_padded) if bin_data else 0)
    out = struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_padded), 0x4E4F534A) + json_padded
    if bin_data:
        out += struct.pack("<II", len(bin_padded), 0x004E4942) + bin_padded
    return out


def vec3_from_obj(value: Any, default: tuple[float, float, float]) -> list[float]:
    if value is None:
        return [float(default[0]), float(default[1]), float(default[2])]
    return [
        float(getattr(value, "x", default[0])),
        float(getattr(value, "y", default[1])),
        float(getattr(value, "z", default[2])),
    ]


def quat_from_obj(value: Any) -> list[float]:
    if value is None:
        return [0.0, 0.0, 0.0, 1.0]
    return [
        float(getattr(value, "x", 0.0)),
        float(getattr(value, "y", 0.0)),
        float(getattr(value, "z", 0.0)),
        float(getattr(value, "w", 1.0)),
    ]


def matrix_to_gltf_columns(matrix: Any) -> list[float]:
    rows = [
        [float(getattr(matrix, "e00", 1.0)), float(getattr(matrix, "e01", 0.0)), float(getattr(matrix, "e02", 0.0)), float(getattr(matrix, "e03", 0.0))],
        [float(getattr(matrix, "e10", 0.0)), float(getattr(matrix, "e11", 1.0)), float(getattr(matrix, "e12", 0.0)), float(getattr(matrix, "e13", 0.0))],
        [float(getattr(matrix, "e20", 0.0)), float(getattr(matrix, "e21", 0.0)), float(getattr(matrix, "e22", 1.0)), float(getattr(matrix, "e23", 0.0))],
        [float(getattr(matrix, "e30", 0.0)), float(getattr(matrix, "e31", 0.0)), float(getattr(matrix, "e32", 0.0)), float(getattr(matrix, "e33", 1.0))],
    ]
    signs = [-1.0, 1.0, 1.0, 1.0]
    converted = [[rows[r][c] * signs[r] * signs[c] for c in range(4)] for r in range(4)]
    return [converted[r][c] for c in range(4) for r in range(4)]


def _quat_to_rot_rows(q: list[float]) -> list[list[float]]:
    x, y, z, w = q
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    return [
        [1.0 - 2.0 * (yy + zz), 2.0 * (xy - wz), 2.0 * (xz + wy)],
        [2.0 * (xy + wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz - wx)],
        [2.0 * (xz - wy), 2.0 * (yz + wx), 1.0 - 2.0 * (xx + yy)],
    ]


def _trs_to_rows(t: list[float], r: list[float], s: list[float]) -> list[list[float]]:
    rot = _quat_to_rot_rows(r)
    return [
        [rot[0][0] * s[0], rot[0][1] * s[1], rot[0][2] * s[2], t[0]],
        [rot[1][0] * s[0], rot[1][1] * s[1], rot[1][2] * s[2], t[1]],
        [rot[2][0] * s[0], rot[2][1] * s[1], rot[2][2] * s[2], t[2]],
        [0.0, 0.0, 0.0, 1.0],
    ]


def _mul_rows(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
    return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def _cols_to_rows(cols: list[float]) -> list[list[float]]:
    return [[cols[c * 4 + r] for c in range(4)] for r in range(4)]


def _max_identity_err(rows: list[list[float]]) -> float:
    return max(abs(rows[r][c] - (1.0 if r == c else 0.0)) for r in range(4) for c in range(4))


def _invert_rows4(matrix: list[list[float]]) -> list[list[float]]:
    aug = [row[:] + [1.0 if r == c else 0.0 for c in range(4)] for r, row in enumerate(matrix)]
    for col in range(4):
        pivot = max(range(col, 4), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-12:
            return [[1.0 if r == c else 0.0 for c in range(4)] for r in range(4)]
        if pivot != col:
            aug[col], aug[pivot] = aug[pivot], aug[col]
        scale = aug[col][col]
        aug[col] = [v / scale for v in aug[col]]
        for row in range(4):
            if row == col:
                continue
            factor = aug[row][col]
            if factor:
                aug[row] = [v - factor * aug[col][i] for i, v in enumerate(aug[row])]
    return [row[4:] for row in aug]


def _rows_to_cols(rows: list[list[float]]) -> list[float]:
    return [rows[r][c] for c in range(4) for r in range(4)]


def object_name(data: Any, fallback: str = "", resolver: BundleResolver | None = None) -> str:
    for attr in ("m_Name", "name"):
        value = getattr(data, attr, "")
        if isinstance(value, str) and value.strip():
            return value.strip()
    if resolver is not None:
        go = resolver.read_pptr(getattr(data, "m_GameObject", None), {"GameObject"})
        if go is not None:
            name = getattr(go, "m_Name", "")
            if isinstance(name, str) and name.strip():
                return name.strip()
    return fallback


def iter_named_entries(value: Any):
    if value is None:
        return
    if isinstance(value, dict):
        yield from value.items()
        return
    if isinstance(value, list):
        for item in value:
            if isinstance(item, dict):
                if "first" in item and "second" in item:
                    yield item["first"], item["second"]
                elif len(item) == 1:
                    yield next(iter(item.items()))
            elif isinstance(item, (tuple, list)) and len(item) == 2:
                yield item[0], item[1]
            elif hasattr(item, "first") and hasattr(item, "second"):
                yield item.first, item.second


def extract_texture_pptr(value: Any) -> Any | None:
    if value is None:
        return None
    for cand in (getattr(value, "m_Texture", None), getattr(value, "texture", None), value):
        if pptr_path_id(cand):
            return cand
    if isinstance(value, dict):
        for key in ("m_Texture", "texture"):
            cand = value.get(key)
            if pptr_path_id(cand):
                return cand
    return None


def material_base_texture(material: Any, resolver: BundleResolver) -> tuple[Any | None, int]:
    """Return (Texture2D data, path_id) for the preferred diffuse/baseColor slot on a Unity Material."""
    if material is None:
        return None, 0
    saved = getattr(material, "m_SavedProperties", None)
    tex_envs = getattr(saved, "m_TexEnvs", None)
    entries = list(iter_named_entries(tex_envs) or [])
    by_prop: dict[str, Any] = {}
    for prop, payload in entries:
        tpptr = extract_texture_pptr(payload)
        if tpptr is not None and pptr_path_id(tpptr):
            by_prop[str(prop)] = tpptr

    for prop in TEXTURE_PROPERTY_PRIORITY:
        tpptr = by_prop.get(prop)
        if tpptr is not None:
            tex = resolver.read_pptr(tpptr, {"Texture2D"})
            if tex is not None:
                return tex, pptr_path_id(tpptr)
    for prop, tpptr in by_prop.items():
        if any(skip in prop for skip in ("Bump", "Normal", "Combo", "Pattern", "Mask")):
            continue
        tex = resolver.read_pptr(tpptr, {"Texture2D"})
        if tex is not None:
            return tex, pptr_path_id(tpptr)
    return None, 0


def find_first_color_texture_in_bundle(env: Any) -> tuple[Any | None, int]:
    """Find the primary _C (or any non-_N/_X) Texture2D in a texture bundle."""
    fallback = (None, 0)
    for obj in env.objects:
        if obj.type.name != "Texture2D":
            continue
        try:
            tex = obj.read()
        except Exception:
            continue
        name = getattr(tex, "m_Name", "") or ""
        if name.endswith("_C"):
            return tex, obj.path_id
        if not name.endswith(("_N", "_X")) and fallback[0] is None:
            fallback = (tex, obj.path_id)
    return fallback


def parse_head_definition_mounts(env: Any, head_def_name: str | None = None) -> dict[str, dict[str, Any]]:
    """
    Parse EyeDefault/MouthDefault/HeadDefault local mount offsets from a Unity HeadDefinition MonoBehaviour.
    Returns e.g. {"eye": {"pos": [x,y,z], "rot": [x,y,z,w], "scale": [1,1,1]}, "mouth": ...} in Unity coordinates under jnt_head.
    """
    eye_labels = (b"EyeDefault", b"EyesDefault", b"EyeMeshSetDefault")
    mouth_labels = (b"MouthDefault", b"MouthMeshSetDefault")

    def extract_from_raw(raw: bytes) -> dict[str, dict[str, Any]]:
        result: dict[str, dict[str, Any]] = {}
        for kind, labels, expected_bid in (("eye", eye_labels, 19), ("mouth", mouth_labels, 20)):
            for label in labels:
                idx = raw.find(label)
                if idx < 4:
                    continue
                if struct.unpack_from("<I", raw, idx - 4)[0] != len(label):
                    continue
                aligned = (idx + len(label) + 3) & ~3
                if aligned + 48 > len(raw):
                    continue
                bid, flg, _ = struct.unpack_from("<III", raw, aligned)
                if bid != expected_bid:
                    continue
                px, py, pz, rx, ry, rz, sx, sy, sz = struct.unpack_from("<9f", raw, aligned + 12)
                if any(math.isnan(v) or math.isinf(v) or abs(v) > 1000.0 for v in (px, py, pz, sx, sy, sz)):
                    continue
                # Eye/Mouth mounts in HeadDefinition are stored in cm with X sign inverted vs jnt_head local space
                # Verified against assembled l_magicalgirl_* prefabs to 4 decimal places!
                result[kind] = {
                    "pos": [-px / 100.0, py / 100.0, pz / 100.0],
                    "rot": [0.5, -0.5, 0.5, 0.5],
                    "scale": [sx or 1.0, sy or 1.0, sz or 1.0],
                    "label": label.decode("ascii"),
                }
                break
        return result

    target_bytes = head_def_name.encode("ascii") if head_def_name else None
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        raw = obj.get_raw_data()
        if target_bytes is not None:
            if target_bytes not in raw[:256]:
                continue
        if not any(lbl in raw for lbl in eye_labels + mouth_labels):
            continue
        mounts = extract_from_raw(raw)
        if mounts:
            return mounts
    return {}


class BundleSceneIndex:
    """Fast lookup of GameObjects, Transforms, MeshFilters, MeshRenderers, SkinnedMeshRenderers, Materials in a bundle."""

    def __init__(self, env: Any):
        self.env = env
        self.gos: dict[int, Any] = {}
        self.go_names: dict[int, str] = {}
        self.transforms: dict[int, Any] = {}
        self.go_to_transform: dict[int, int] = {}
        self.children: dict[int, list[int]] = {}
        self.smrs: list[tuple[int, Any]] = []
        self.mrs: list[tuple[int, Any]] = []
        self.go_to_mf: dict[int, Any] = {}
        self.materials_by_name: dict[str, Any] = {}
        self.meshes_by_name: dict[str, Any] = {}

        for obj in env.objects:
            t = obj.type.name
            if t == "GameObject":
                try:
                    go = obj.read()
                    self.gos[obj.path_id] = go
                    self.go_names[obj.path_id] = getattr(go, "m_Name", "") or ""
                except Exception:
                    pass
            elif t == "Transform":
                try:
                    tr = obj.read()
                    self.transforms[obj.path_id] = tr
                    self.go_to_transform[pptr_path_id(tr.m_GameObject)] = obj.path_id
                    self.children.setdefault(pptr_path_id(tr.m_Father), []).append(obj.path_id)
                except Exception:
                    pass
            elif t == "SkinnedMeshRenderer":
                try:
                    self.smrs.append((obj.path_id, obj.read()))
                except Exception:
                    pass
            elif t == "MeshRenderer":
                try:
                    self.mrs.append((obj.path_id, obj.read()))
                except Exception:
                    pass
            elif t == "MeshFilter":
                try:
                    mf = obj.read()
                    self.go_to_mf[pptr_path_id(mf.m_GameObject)] = mf
                except Exception:
                    pass
            elif t == "Material":
                try:
                    mat = obj.read()
                    name = getattr(mat, "m_Name", "") or ""
                    if name and name not in self.materials_by_name:
                        self.materials_by_name[name] = mat
                except Exception:
                    pass
            elif t == "Mesh":
                try:
                    mesh = obj.read()
                    name = getattr(mesh, "m_Name", "") or ""
                    if name and name not in self.meshes_by_name:
                        self.meshes_by_name[name] = mesh
                except Exception:
                    pass

    def transform_name(self, t_pid: int) -> str:
        tr = self.transforms.get(t_pid)
        if tr is None:
            return ""
        return self.go_names.get(pptr_path_id(tr.m_GameObject), "")

    def transform_path(self, t_pid: int) -> str:
        parts: list[str] = []
        cur = t_pid
        seen: set[int] = set()
        while cur and cur not in seen and cur in self.transforms:
            seen.add(cur)
            parts.append(self.transform_name(cur))
            cur = pptr_path_id(self.transforms[cur].m_Father)
        parts.reverse()
        return "/".join(parts)

    def find_transform_by_name(self, name: str, *, under_root: int | None = None) -> int | None:
        if under_root is None:
            for t_pid in self.transforms:
                if self.transform_name(t_pid) == name:
                    return t_pid
            return None
        stack = [under_root]
        while stack:
            cur = stack.pop()
            if self.transform_name(cur) == name:
                return cur
            stack.extend(self.children.get(cur, []))
        return None

    def collect_descendant_go_pids(self, root_t_pid: int) -> set[int]:
        out: set[int] = set()
        stack = [root_t_pid]
        while stack:
            cur = stack.pop()
            tr = self.transforms.get(cur)
            if tr is not None:
                out.add(pptr_path_id(tr.m_GameObject))
            stack.extend(self.children.get(cur, []))
        return out


class GltfBuilder:
    """Builds a self-contained rigged + animated glTF 2.0 / GLB scene."""

    def __init__(self, out_dir: Path, resolver: BundleResolver):
        self.out_dir = out_dir
        self.textures_dir = out_dir / "textures"
        self.resolver = resolver

        self.buffer = bytearray()
        self.buffer_views: list[dict[str, Any]] = []
        self.accessors: list[dict[str, Any]] = []
        self.nodes: list[dict[str, Any]] = [{"name": "character", "children": []}]
        self.meshes: list[dict[str, Any]] = []
        self.materials: list[dict[str, Any]] = []
        self.images: list[dict[str, Any]] = []
        self.textures: list[dict[str, Any]] = []
        self.skins: list[dict[str, Any]] = []
        self.animations: list[dict[str, Any]] = []

        self.texture_cache: dict[tuple[str, int], dict[str, Any]] = {}
        self.material_cache: dict[tuple[str, int], int] = {}

        # Skeleton bookkeeping
        self.bone_name_to_node: dict[str, int] = {}
        self.bone_path_to_node: dict[str, int] = {}
        self.node_parent: dict[int, int] = {}
        self.node_world_rows: dict[int, list[list[float]]] = {}

        # Metadata tracking
        self.parts_metadata: list[dict[str, Any]] = []
        self.emote_nodes: dict[str, list[str]] = {}
        self.total_vertices = 0
        self.total_triangles = 0

    def align_buffer(self) -> None:
        pad = (-len(self.buffer)) % 4
        if pad:
            self.buffer.extend(b"\x00" * pad)

    def add_buffer_view(self, raw: bytes, *, target: int | None = None) -> int:
        self.align_buffer()
        offset = len(self.buffer)
        self.buffer.extend(raw)
        view: dict[str, Any] = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            view["target"] = target
        self.buffer_views.append(view)
        return len(self.buffer_views) - 1

    def add_accessor(
        self,
        raw: bytes,
        count: int,
        component_type: int,
        accessor_type: str,
        *,
        min_vals=None,
        max_vals=None,
        target: int | None = None,
    ) -> int:
        bv_idx = self.add_buffer_view(raw, target=target)
        acc: dict[str, Any] = {
            "bufferView": bv_idx,
            "componentType": component_type,
            "count": count,
            "type": accessor_type,
        }
        if min_vals is not None:
            acc["min"] = min_vals
        if max_vals is not None:
            acc["max"] = max_vals
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def add_node(
        self,
        name: str,
        *,
        parent_idx: int = 0,
        translation: list[float] | None = None,
        rotation: list[float] | None = None,
        scale: list[float] | None = None,
        matrix: list[float] | None = None,
        mesh: int | None = None,
        skin: int | None = None,
    ) -> int:
        node: dict[str, Any] = {"name": name}
        if matrix is not None:
            node["matrix"] = matrix
        else:
            if translation is not None:
                node["translation"] = translation
            if rotation is not None:
                node["rotation"] = rotation
            if scale is not None:
                node["scale"] = scale
        if mesh is not None:
            node["mesh"] = mesh
        if skin is not None:
            node["skin"] = skin
        idx = len(self.nodes)
        self.nodes.append(node)
        self.nodes[parent_idx].setdefault("children", []).append(idx)
        self.node_parent[idx] = parent_idx
        return idx

    def build_skeleton_from_scene(self, scene: BundleSceneIndex, jnt_root_pid: int) -> None:
        """Add the full bone hierarchy starting at jnt_root_pid under the character root node (0)."""

        def add_subtree(t_pid: int, parent_node_idx: int, parent_path: str) -> None:
            tr = scene.transforms.get(t_pid)
            if tr is None:
                return
            name = scene.transform_name(t_pid) or f"bone_{t_pid}"
            # Skip non-bone attachment folders / renderers that might sit under jnt_head in prefabs
            if any(
                name.startswith(prefix)
                for prefix in (
                    "EyeDefault",
                    "MouthDefault",
                    "HeadDefault",
                    "HatMount",
                    "Bow",
                    "TropicalFlower",
                    "Shared_",
                    "HeadAccessory",
                    "BlobShadow",
                    "GlowBlocker",
                    "VFX",
                )
            ):
                return
            lp = unity_to_gltf_vec3(vec3_from_obj(getattr(tr, "m_LocalPosition", None), (0.0, 0.0, 0.0)))
            lr = unity_to_gltf_quat(quat_from_obj(getattr(tr, "m_LocalRotation", None)))
            ls = vec3_from_obj(getattr(tr, "m_LocalScale", None), (1.0, 1.0, 1.0))

            node_idx = self.add_node(name, parent_idx=parent_node_idx, translation=lp, rotation=lr, scale=ls)
            rel_path = f"{parent_path}/{name}" if parent_path else name
            if name not in self.bone_name_to_node:
                self.bone_name_to_node[name] = node_idx
            self.bone_path_to_node[rel_path] = node_idx

            for child_pid in scene.children.get(t_pid, []):
                add_subtree(child_pid, node_idx, rel_path)

        add_subtree(jnt_root_pid, 0, "")
        self.recompute_world_matrices()

    def ensure_bone_from_transform(self, transform: Any) -> int:
        """Ensure a Unity Transform (and its ancestor bones) exist in our glTF skeleton and return its node index."""
        go = self.resolver.read_pptr(getattr(transform, "m_GameObject", None), {"GameObject"})
        name = getattr(go, "m_Name", "") if go is not None else ""
        if name and name in self.bone_name_to_node:
            return self.bone_name_to_node[name]

        father_tr = self.resolver.read_pptr(getattr(transform, "m_Father", None), {"Transform"})
        parent_idx = 0
        parent_path = ""
        if father_tr is not None:
            fgo = self.resolver.read_pptr(getattr(father_tr, "m_GameObject", None), {"GameObject"})
            fname = getattr(fgo, "m_Name", "") if fgo is not None else ""
            if fname in self.bone_name_to_node:
                parent_idx = self.bone_name_to_node[fname]
                parent_path = next((p for p, ni in self.bone_path_to_node.items() if ni == parent_idx), fname)
            elif fname and (fname.startswith("jnt_") or "Bone" in fname or "Ear" in fname):
                parent_idx = self.ensure_bone_from_transform(father_tr)
                parent_path = next((p for p, ni in self.bone_path_to_node.items() if ni == parent_idx), fname)

        lp = unity_to_gltf_vec3(vec3_from_obj(getattr(transform, "m_LocalPosition", None), (0.0, 0.0, 0.0)))
        lr = unity_to_gltf_quat(quat_from_obj(getattr(transform, "m_LocalRotation", None)))
        ls = vec3_from_obj(getattr(transform, "m_LocalScale", None), (1.0, 1.0, 1.0))
        bone_name = name or f"bone_{len(self.nodes)}"
        node_idx = self.add_node(bone_name, parent_idx=parent_idx, translation=lp, rotation=lr, scale=ls)
        self.bone_name_to_node[bone_name] = node_idx
        rel_path = f"{parent_path}/{bone_name}" if parent_path else bone_name
        self.bone_path_to_node[rel_path] = node_idx
        self.recompute_world_matrices()
        return node_idx

    def recompute_world_matrices(self) -> None:
        ident = [[1.0 if r == c else 0.0 for c in range(4)] for r in range(4)]

        def visit(idx: int, parent_world: list[list[float]]) -> None:
            node = self.nodes[idx]
            local = _trs_to_rows(
                node.get("translation", [0.0, 0.0, 0.0]),
                node.get("rotation", [0.0, 0.0, 0.0, 1.0]),
                node.get("scale", [1.0, 1.0, 1.0]),
            )
            world = _mul_rows(parent_world, local)
            self.node_world_rows[idx] = world
            for child_idx in node.get("children", []):
                visit(child_idx, world)

        visit(0, ident)

    def register_texture(self, tex_data: Any, path_id: int) -> dict[str, Any] | None:
        if tex_data is None:
            return None
        tname = getattr(tex_data, "m_Name", "") or f"texture_{path_id}"
        cache_key = (tname, path_id)
        if cache_key in self.texture_cache:
            return self.texture_cache[cache_key]

        image = getattr(tex_data, "image", None)
        if image is None:
            return None

        filename = f"{safe_name(tname)}.png"
        out_path = self.textures_dir / filename
        out_path.parent.mkdir(parents=True, exist_ok=True)

        buf = io.BytesIO()
        image.save(buf, format="PNG")
        png_bytes = buf.getvalue()
        out_path.write_bytes(png_bytes)

        alpha_channel = image.getchannel("A") if "A" in image.getbands() else None
        alpha_extrema = alpha_channel.getextrema() if alpha_channel is not None else None
        has_transparency = bool(alpha_extrema is not None and alpha_extrema[0] < 250)

        bv_idx = self.add_buffer_view(png_bytes)
        img_idx = len(self.images)
        self.images.append({"bufferView": bv_idx, "mimeType": "image/png", "name": tname})
        tex_idx = len(self.textures)
        self.textures.append({"sampler": 0, "source": img_idx, "name": tname})

        info = {
            "name": tname,
            "path_id": path_id,
            "file": filename,
            "texture_index": tex_idx,
            "has_transparency": has_transparency,
            "width": image.width,
            "height": image.height,
        }
        self.texture_cache[cache_key] = info
        return info

    def register_material(
        self,
        material: Any | None,
        *,
        fallback_name: str = "material",
        override_texture: tuple[Any | None, int] | None = None,
        force_blend: bool = False,
    ) -> tuple[int, dict[str, Any]]:
        mat_name = (getattr(material, "m_Name", "") or fallback_name) if material is not None else fallback_name
        tex_data: Any | None = None
        tex_pid = 0

        if override_texture is not None and override_texture[0] is not None:
            tex_data, tex_pid = override_texture
        elif material is not None:
            tex_data, tex_pid = material_base_texture(material, self.resolver)
            if tex_data is not None and (getattr(tex_data, "m_Name", "") or "").startswith("Default"):
                tex_data = None
                tex_pid = 0

        tex_info = self.register_texture(tex_data, tex_pid) if tex_data is not None else None
        cache_key = (f"{mat_name}:{int(force_blend)}", tex_info["path_id"] if tex_info else 0)
        if cache_key in self.material_cache:
            return self.material_cache[cache_key], {"name": mat_name, "texture": tex_info["name"] if tex_info else None}

        mat_json: dict[str, Any] = {
            "name": mat_name,
            "pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 0.92},
            "doubleSided": True,
        }
        if tex_info is not None:
            mat_json["pbrMetallicRoughness"]["baseColorTexture"] = {"index": tex_info["texture_index"]}
            if force_blend or tex_info["has_transparency"]:
                mat_json["alphaMode"] = "BLEND"
        else:
            mat_json["pbrMetallicRoughness"]["baseColorFactor"] = [0.95, 0.95, 0.95, 1.0]

        mat_idx = len(self.materials)
        self.materials.append(mat_json)
        self.material_cache[cache_key] = mat_idx
        return mat_idx, {"name": mat_name, "texture": tex_info["name"] if tex_info else None}

    def add_mesh_geometry(
        self,
        mesh: Any,
        material_indices: list[int],
        *,
        skinned: bool = False,
        mesh_label: str = "mesh",
    ) -> tuple[int, int, int]:
        from UnityPy.helpers.MeshHelper import MeshHandler  # type: ignore

        handler = MeshHandler(mesh)
        handler.process()

        vertices = list(getattr(handler, "m_Vertices", []) or [])
        if not vertices:
            raise RuntimeError(f"Mesh '{mesh_label}' has no vertices")
        normals = list(getattr(handler, "m_Normals", []) or [])
        uvs = list(getattr(handler, "m_UV0", []) or [])
        bone_indices = list(getattr(handler, "m_BoneIndices", []) or [])
        bone_weights = list(getattr(handler, "m_BoneWeights", []) or [])
        triangle_groups = list(handler.get_triangles() or [])
        if not triangle_groups:
            raise RuntimeError(f"Mesh '{mesh_label}' has no triangle data")

        converted_positions = [unity_to_gltf_vec3(v) for v in vertices]
        mins = [min(pt[i] for pt in converted_positions) for i in range(3)]
        maxs = [max(pt[i] for pt in converted_positions) for i in range(3)]
        pos_acc = self.add_accessor(
            b"".join(struct.pack("<3f", *pt) for pt in converted_positions),
            len(converted_positions),
            5126,
            "VEC3",
            min_vals=mins,
            max_vals=maxs,
            target=34962,
        )

        if normals and len(normals) == len(vertices):
            converted_normals = []
            for n in normals:
                nx, ny, nz = unity_to_gltf_vec3(n[:3])
                ln = math.sqrt(nx * nx + ny * ny + nz * nz)
                if ln > 1e-6:
                    converted_normals.append([nx / ln, ny / ln, nz / ln])
                else:
                    converted_normals.append([0.0, 1.0, 0.0])
        else:
            converted_normals = [[0.0, 1.0, 0.0] for _ in vertices]
        norm_acc = self.add_accessor(
            b"".join(struct.pack("<3f", *n) for n in converted_normals),
            len(converted_normals),
            5126,
            "VEC3",
            target=34962,
        )

        if uvs and len(uvs) == len(vertices):
            converted_uvs = [[float(uv[0]), 1.0 - float(uv[1])] for uv in uvs]
        else:
            converted_uvs = [[0.0, 0.0] for _ in vertices]
        uv_acc = self.add_accessor(
            b"".join(struct.pack("<2f", *uv) for uv in converted_uvs),
            len(converted_uvs),
            5126,
            "VEC2",
            target=34962,
        )

        joints_acc = None
        weights_acc = None
        actually_skinned = False
        if skinned:
            if bone_indices and bone_weights and len(bone_indices) == len(vertices) and len(bone_weights) == len(vertices):
                fixed_idx = []
                fixed_w = []
                for raw_i, raw_w in zip(bone_indices, bone_weights):
                    inds = [max(0, int(v)) for v in (list(raw_i)[:4] + [0, 0, 0, 0])[:4]]
                    ws = [max(0.0, float(v)) for v in (list(raw_w)[:4] + [0.0, 0.0, 0.0, 0.0])[:4]]
                    tot = sum(ws)
                    if tot > 0.0:
                        ws = [v / tot for v in ws]
                    else:
                        ws = [1.0, 0.0, 0.0, 0.0]
                    fixed_idx.append(tuple(inds))
                    fixed_w.append(tuple(ws))
                actually_skinned = True
            elif bone_indices and len(bone_indices) == len(vertices):
                # Unity 1-bone-per-vertex optimization: BlendIndices channel present (dim=1), BlendWeights omitted (implicit weight=1.0)
                fixed_idx = []
                for raw_i in bone_indices:
                    i0 = max(0, int(raw_i[0])) if raw_i else 0
                    fixed_idx.append((i0, 0, 0, 0))
                fixed_w = [(1.0, 0.0, 0.0, 0.0)] * len(vertices)
                actually_skinned = True
            elif skinned == "rigid":
                # Single-bone rigid SkinnedMeshRenderer with neither indices nor weights
                fixed_idx = [(0, 0, 0, 0)] * len(vertices)
                fixed_w = [(1.0, 0.0, 0.0, 0.0)] * len(vertices)
                actually_skinned = True

            if actually_skinned:
                joints_acc = self.add_accessor(
                    b"".join(struct.pack("<4H", *v) for v in fixed_idx),
                    len(fixed_idx),
                    5123,
                    "VEC4",
                    target=34962,
                )
                weights_acc = self.add_accessor(
                    b"".join(struct.pack("<4f", *v) for v in fixed_w),
                    len(fixed_w),
                    5126,
                    "VEC4",
                    target=34962,
                )

        primitives: list[dict[str, Any]] = []
        tri_count = 0
        for sub_idx, triangles in enumerate(triangle_groups):
            flat: list[int] = []
            for a, b, c in triangles:
                flat.extend((int(c), int(b), int(a)))
            if not flat:
                continue
            tri_count += len(triangles)
            idx_acc = self.add_accessor(
                b"".join(struct.pack("<I", v) for v in flat),
                len(flat),
                5125,
                "SCALAR",
                target=34963,
            )
            prim: dict[str, Any] = {
                "attributes": {
                    "POSITION": pos_acc,
                    "NORMAL": norm_acc,
                    "TEXCOORD_0": uv_acc,
                },
                "indices": idx_acc,
                "material": material_indices[min(sub_idx, len(material_indices) - 1)],
                "mode": 4,
            }
            if joints_acc is not None and weights_acc is not None:
                prim["attributes"]["JOINTS_0"] = joints_acc
                prim["attributes"]["WEIGHTS_0"] = weights_acc
            primitives.append(prim)

        mesh_idx = len(self.meshes)
        self.meshes.append({"name": mesh_label, "primitives": primitives})
        self.total_vertices += len(vertices)
        self.total_triangles += tri_count
        return mesh_idx, len(vertices), tri_count, actually_skinned

    def add_skinned_part(
        self,
        part_name: str,
        mesh: Any,
        bone_pptrs: list[Any],
        materials: list[Any],
        *,
        override_texture: tuple[Any | None, int] | None = None,
    ) -> None:
        mesh_name = getattr(mesh, "m_Name", "") or part_name
        mat_indices: list[int] = []
        mat_summaries: list[dict[str, Any]] = []
        for idx, mat in enumerate(materials or [None]):
            mi, ms = self.register_material(mat, fallback_name=f"{part_name}_mat_{idx}", override_texture=override_texture)
            mat_indices.append(mi)
            mat_summaries.append(ms)

        bind_poses = list(getattr(mesh, "m_BindPose", []) or [])
        can_skin = bool(bind_poses and (len(bone_pptrs) > 0 or len(self.bone_name_to_node) > 0))
        skin_mode: Any = False
        if can_skin:
            skin_mode = "rigid" if len(bone_pptrs) == 1 else True

        mesh_idx, vcount, tcount, actually_skinned = self.add_mesh_geometry(mesh, mat_indices, skinned=skin_mode, mesh_label=mesh_name)
        can_skin = bool(can_skin and actually_skinned)

        skin_idx = None
        max_bind_err = 0.0
        joint_count = 0
        if can_skin:
            joint_node_indices: list[int] = []
            converted_ibms: list[list[float]] = []
            if bone_pptrs and len(bind_poses) >= len(bone_pptrs):
                for bone_pptr, bp in zip(bone_pptrs, bind_poses[: len(bone_pptrs)]):
                    tr = self.resolver.read_pptr(bone_pptr, {"Transform"})
                    if tr is not None:
                        joint_idx = self.ensure_bone_from_transform(tr)
                    else:
                        joint_idx = self.bone_name_to_node.get("jnt_root", 0)
                    joint_node_indices.append(joint_idx)
                    ibm = matrix_to_gltf_columns(bp)
                    converted_ibms.append(ibm)
                    world = self.node_world_rows.get(joint_idx)
                    if world is not None:
                        prod = _mul_rows(world, _cols_to_rows(ibm))
                        max_bind_err = max(max_bind_err, _max_identity_err(prod))
            else:
                # MeshFilter-only avatar mesh with m_BindPose: match each inverse bind matrix directly to the rig bone
                # whose world_matrix * invBind ≈ Identity!
                default_joint = self.bone_name_to_node.get("jnt_head", self.bone_name_to_node.get("jnt_root", 0))
                for bp in bind_poses:
                    ibm = matrix_to_gltf_columns(bp)
                    ibm_rows = _cols_to_rows(ibm)
                    best_idx = default_joint
                    best_err = 1e9
                    for nidx in self.bone_name_to_node.values():
                        world = self.node_world_rows.get(nidx)
                        if world is None:
                            continue
                        err = _max_identity_err(_mul_rows(world, ibm_rows))
                        if err < best_err:
                            best_err = err
                            best_idx = nidx
                    joint_node_indices.append(best_idx)
                    converted_ibms.append(ibm)
                    max_bind_err = max(max_bind_err, best_err)

            joint_count = len(joint_node_indices)
            ibm_acc = self.add_accessor(
                b"".join(struct.pack("<16f", *m) for m in converted_ibms),
                len(converted_ibms),
                5126,
                "MAT4",
            )
            skin_idx = len(self.skins)
            skin_def: dict[str, Any] = {
                "name": f"skin_{part_name}",
                "joints": joint_node_indices,
                "inverseBindMatrices": ibm_acc,
            }
            if "jnt_root" in self.bone_name_to_node:
                skin_def["skeleton"] = self.bone_name_to_node["jnt_root"]
            self.skins.append(skin_def)

        self.add_node(part_name, parent_idx=0, mesh=mesh_idx, skin=skin_idx)
        print(f"  + skinned part '{part_name}' ({mesh_name}): {vcount} verts, {tcount} tris, {joint_count} bones, bind_err={max_bind_err:.4f}")
        self.parts_metadata.append(
            {
                "part_name": part_name,
                "mesh_name": mesh_name,
                "skinned": skin_idx is not None,
                "vertex_count": vcount,
                "triangle_count": tcount,
                "bone_count": joint_count,
                "max_bind_err": round(max_bind_err, 5),
                "materials": mat_summaries,
            }
        )

    def add_static_attachment(
        self,
        node_name: str,
        mesh: Any,
        materials: list[Any],
        *,
        parent_node_idx: int,
        translation: list[float] | None = None,
        rotation: list[float] | None = None,
        scale: list[float] | None = None,
        override_texture: tuple[Any | None, int] | None = None,
        force_blend: bool = False,
        emote_tag: str | None = None,
    ) -> int:
        mesh_name = getattr(mesh, "m_Name", "") or node_name
        mat_indices: list[int] = []
        mat_summaries: list[dict[str, Any]] = []
        for idx, mat in enumerate(materials or [None]):
            mi, ms = self.register_material(
                mat,
                fallback_name=f"{node_name}_mat_{idx}",
                override_texture=override_texture,
                force_blend=force_blend,
            )
            mat_indices.append(mi)
            mat_summaries.append(ms)

        mesh_idx, vcount, tcount, _ = self.add_mesh_geometry(mesh, mat_indices, skinned=False, mesh_label=mesh_name)
        node_idx = self.add_node(
            node_name,
            parent_idx=parent_node_idx,
            translation=translation,
            rotation=rotation,
            scale=scale,
            mesh=mesh_idx,
        )
        if emote_tag:
            self.emote_nodes.setdefault(emote_tag, []).append(node_name)
        self.parts_metadata.append(
            {
                "part_name": node_name,
                "mesh_name": mesh_name,
                "skinned": False,
                "vertex_count": vcount,
                "triangle_count": tcount,
                "materials": mat_summaries,
                "emote": emote_tag,
            }
        )
        return node_idx

    def add_animation_clip(self, decoded: dict[str, Any]) -> None:
        times = decoded["times"]
        duration = decoded["duration"]
        full_time_acc = self.add_accessor(
            b"".join(struct.pack("<f", t) for t in times),
            len(times),
            5126,
            "SCALAR",
            min_vals=[times[0]],
            max_vals=[times[-1]],
        )
        const_time_acc: int | None = None

        samplers: list[dict[str, Any]] = []
        channels: list[dict[str, Any]] = []

        for track in decoded["tracks"]:
            is_const = track["constant"]
            if is_const:
                if const_time_acc is None:
                    const_time_acc = self.add_accessor(
                        struct.pack("<2f", 0.0, duration),
                        2,
                        5126,
                        "SCALAR",
                        min_vals=[0.0],
                        max_vals=[duration],
                    )
                in_acc = const_time_acc
            else:
                in_acc = full_time_acc

            values = track["values"]
            path = track["path"]
            if path == "rotation":
                out_acc = self.add_accessor(
                    b"".join(struct.pack("<4f", *v) for v in values),
                    len(values),
                    5126,
                    "VEC4",
                )
            else:
                out_acc = self.add_accessor(
                    b"".join(struct.pack("<3f", *v) for v in values),
                    len(values),
                    5126,
                    "VEC3",
                )

            sampler_idx = len(samplers)
            samplers.append({"input": in_acc, "interpolation": "LINEAR", "output": out_acc})
            channels.append({"sampler": sampler_idx, "target": {"node": track["node"], "path": path}})

        if channels:
            self.animations.append({"name": decoded["name"], "channels": channels, "samplers": samplers})

    def finalize(self) -> tuple[dict[str, Any], bytes]:
        gltf: dict[str, Any] = {
            "asset": {"version": "2.0", "generator": "hkia-extract-v2"},
            "scene": 0,
            "scenes": [{"name": "scene", "nodes": [0]}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "buffers": [{"byteLength": len(self.buffer)}],
            "bufferViews": self.buffer_views,
            "accessors": self.accessors,
        }
        if self.images:
            gltf["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
            gltf["images"] = self.images
            gltf["textures"] = self.textures
        if self.skins:
            gltf["skins"] = self.skins
        if self.animations:
            gltf["animations"] = self.animations
        return gltf, bytes(self.buffer)


def _find_smr_for_mesh_name(
    bundle_name: str,
    mesh_name: str,
    resolver: BundleResolver,
) -> tuple[Any, Any, list[Any], list[Any]] | None:
    """
    Find (mesh, smr, bone_pptrs, materials) for `mesh_name` starting from `bundle_name`.
    Follows external MeshFilter -> Mesh CAB bundle automatically when l_* bundles wrap a d_* FBX bundle.
    """
    env = resolver.load_bundle(bundle_name)
    scene = BundleSceneIndex(env)

    # 1. Direct SkinnedMeshRenderer in this bundle
    for _, smr in scene.smrs:
        mesh = resolver.read_pptr(smr.m_Mesh, {"Mesh"})
        if mesh is not None and (getattr(mesh, "m_Name", "") or "") == mesh_name:
            mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(smr, "m_Materials", []) or []]
            return mesh, smr, list(getattr(smr, "m_Bones", []) or []), mats

    # 2. MeshFilter pointing to external bundle (e.g. l_chonkstyle_head_pompompurin -> d_* FBX bundle!)
    for go_pid, mf in scene.go_to_mf.items():
        ext_bundle = resolver.resolve_external_bundle_name(mf.m_Mesh)
        if ext_bundle:
            ext_res = _find_smr_for_mesh_name(ext_bundle, mesh_name, resolver)
            if ext_res is not None:
                mesh, smr, bones, ext_mats = ext_res
                # Prefer non-generic materials from the wrapper bundle's MeshRenderer if present!
                wrapper_mr = next((mr for _, mr in scene.mrs if pptr_path_id(mr.m_GameObject) == go_pid), None)
                if wrapper_mr is not None:
                    wrapper_mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(wrapper_mr, "m_Materials", []) or []]
                    has_real = any(m is not None and (getattr(m, "m_Name", "") or "") not in GENERIC_MATERIAL_NAMES for m in wrapper_mats)
                    if has_real:
                        ext_mats = wrapper_mats
                return mesh, smr, bones, ext_mats

    # 3. Direct MeshRenderer + MeshFilter (static fallback)
    for _, mr in scene.mrs:
        mf = scene.go_to_mf.get(pptr_path_id(mr.m_GameObject))
        if mf is None:
            continue
        mesh = resolver.read_pptr(mf.m_Mesh, {"Mesh"})
        if mesh is not None and (getattr(mesh, "m_Name", "") or "") == mesh_name:
            mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(mr, "m_Materials", []) or []]
            return mesh, None, [], mats

    # 4. Fallback: search matching Mesh name case-insensitively inside bundle SMRs
    target_lower = mesh_name.lower()
    for _, smr in scene.smrs:
        mesh = resolver.read_pptr(smr.m_Mesh, {"Mesh"})
        if mesh is not None and (getattr(mesh, "m_Name", "") or "").lower() == target_lower:
            mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(smr, "m_Materials", []) or []]
            return mesh, smr, list(getattr(smr, "m_Bones", []) or []), mats

    return None


def _attach_emote_mesh_bundle(
    builder: GltfBuilder,
    resolver: BundleResolver,
    *,
    kind: str,
    mesh_bundle_name: str,
    tex_bundle_name: str | None,
    mount_transform: dict[str, Any] | None,
) -> None:
    """Attach an EyeMeshSet or MouthMeshSet bundle under jnt_head with live-switchable EmoteA..E nodes."""
    from UnityPy.helpers.MeshHelper import MeshHandler  # type: ignore

    head_idx = builder.bone_name_to_node.get("jnt_head", 0)

    override_tex: tuple[Any | None, int] | None = None
    if tex_bundle_name:
        try:
            tex_env = resolver.load_bundle(tex_bundle_name)
            override_tex = find_first_color_texture_in_bundle(tex_env)
        except FileNotFoundError:
            pass

    mesh_env = resolver.load_bundle(mesh_bundle_name)
    scene = BundleSceneIndex(mesh_env)

    # Collect unique MeshRenderers sorted by name so EmoteA comes first
    emote_items: list[tuple[str, Any, list[Any]]] = []
    seen_mesh_names: set[str] = set()
    for _, mr in scene.mrs:
        go_pid = pptr_path_id(mr.m_GameObject)
        mf = scene.go_to_mf.get(go_pid)
        if mf is None:
            continue
        mesh = resolver.read_pptr(mf.m_Mesh, {"Mesh"})
        if mesh is None:
            continue
        mname = getattr(mesh, "m_Name", "") or ""
        gname = scene.go_names.get(go_pid, "") or mname or kind
        dedup_key = mname or gname
        if dedup_key in seen_mesh_names:
            continue
        seen_mesh_names.add(dedup_key)
        mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(mr, "m_Materials", []) or []]
        emote_items.append((gname, mesh, mats))

    if not emote_items:
        return

    emote_items.sort(key=lambda item: item[0])

    # Detect world-space eye/mouth meshes (e.g. Aggretsuko, TOPHAT) whose vertices are already at head height (min_y > 0.35):
    # Mount them via inv(world_matrix[jnt_head]) so they sit exact at rest AND follow jnt_head during animation!
    sample_h = MeshHandler(emote_items[0][1])
    sample_h.process()
    sample_ys = [v[1] for v in (getattr(sample_h, "m_Vertices", []) or [])]
    is_world_space = bool(sample_ys and min(sample_ys) > 0.35)

    if is_world_space and head_idx in builder.node_world_rows:
        inv_head = _rows_to_cols(_invert_rows4(builder.node_world_rows[head_idx]))
        mount_idx = builder.add_node(f"{kind.capitalize()}Mount", parent_idx=head_idx, matrix=inv_head)
        mount_desc = "world-space inv(jnt_head)"
    else:
        mount_pos = unity_to_gltf_vec3(mount_transform["pos"]) if mount_transform else [0.0, 0.0, 0.0]
        mount_rot = unity_to_gltf_quat(mount_transform["rot"]) if mount_transform else unity_to_gltf_quat([0.5, -0.5, 0.5, 0.5])
        mount_scale = mount_transform["scale"] if mount_transform else [1.0, 1.0, 1.0]
        mount_idx = builder.add_node(
            f"{kind.capitalize()}Mount",
            parent_idx=head_idx,
            translation=mount_pos,
            rotation=mount_rot,
            scale=mount_scale,
        )
        mount_desc = str(mount_transform["pos"]) if mount_transform else "origin"

    for gname, mesh, mats in emote_items:
        m = EMOTE_RE.search(gname) or EMOTE_RE.search(getattr(mesh, "m_Name", "") or "")
        emote_tag = f"Emote{m.group(1)}" if m else "EmoteA"
        is_default = emote_tag == "EmoteA"
        use_override = None
        if override_tex and override_tex[0] is not None:
            has_real_tex = False
            for mat in mats:
                if mat is not None and (getattr(mat, "m_Name", "") or "") not in GENERIC_MATERIAL_NAMES:
                    tx, _ = material_base_texture(mat, resolver)
                    if tx is not None and not (getattr(tx, "m_Name", "") or "").startswith("Default"):
                        has_real_tex = True
                        break
            if not has_real_tex:
                use_override = override_tex

        builder.add_static_attachment(
            gname,
            mesh,
            mats,
            parent_node_idx=mount_idx,
            scale=[1.0, 1.0, 1.0] if is_default else [0.0, 0.0, 0.0],
            override_texture=use_override,
            force_blend=bool(use_override is not None),
            emote_tag=emote_tag,
        )
    print(f"  + attached {len(emote_items)} {kind} emote mesh(es) under jnt_head (mount={mount_desc})")


def _collect_and_embed_animations(
    builder: GltfBuilder,
    resolver: BundleResolver,
    spec: dict[str, Any],
    *,
    max_clips: int = 16,
) -> list[dict[str, Any]]:
    style_key = spec["style"]
    style_cfg = STYLE_RIGS[style_key]
    crc_map = build_bone_crc_map(builder.bone_path_to_node)

    # Order: 1) character-specific extra_anim_sources, 2) character_clips from style bundles, 3) core style clips, 4) preferred extra clips
    wanted_order: list[tuple[str, list[str] | None]] = []
    for src in spec.get("extra_anim_sources", []):
        wanted_order.append(src)
    for src in style_cfg.get("anim_sources", []):
        wanted_order.append(src)

    preferred_char_clips = set(spec.get("character_clips", []))
    preferred_extra_clips = list(style_cfg.get("preferred_extra_clips", []))

    collected_by_name: dict[str, Any] = {}
    priority_names: list[str] = []

    for bundle_name, explicit_names in wanted_order:
        try:
            env = resolver.load_bundle(bundle_name)
        except FileNotFoundError:
            continue
        clip_objs: dict[str, Any] = {}
        for obj in env.objects:
            if obj.type.name != "AnimationClip":
                continue
            try:
                clip = obj.read()
            except Exception:
                continue
            cname = (getattr(clip, "m_Name", "") or "").strip()
            if cname and cname != "Take 001":
                clip_objs[cname] = clip

        if explicit_names is not None:
            for cname in explicit_names:
                if cname in clip_objs and cname not in collected_by_name:
                    collected_by_name[cname] = clip_objs[cname]
                    priority_names.append(cname)
        else:
            for cname in list(preferred_char_clips) + preferred_extra_clips:
                if cname in clip_objs and cname not in collected_by_name:
                    collected_by_name[cname] = clip_objs[cname]
                    if cname in preferred_char_clips:
                        priority_names.insert(0, cname)
                    else:
                        priority_names.append(cname)

    # Ensure character-specific clips are at the very front!
    ordered_names = list(dict.fromkeys(priority_names))
    embedded_meta: list[dict[str, Any]] = []
    for cname in ordered_names:
        if len(embedded_meta) >= max_clips:
            break
        decoded = decode_animation_clip(collected_by_name[cname], crc_map)
        if decoded is None:
            continue
        builder.add_animation_clip(decoded)
        embedded_meta.append(
            {
                "name": decoded["name"],
                "duration": round(decoded["duration"], 3),
                "tracks": len(decoded["tracks"]),
            }
        )
    print(f"  + embedded {len(embedded_meta)} animation clip(s): {[m['name'] for m in embedded_meta]}")
    return embedded_meta


def extract_catalog_character(
    char_key: str,
    resolver: BundleResolver,
    *,
    slug_override: str | None = None,
    outfit: str = "default",
    max_clips: int = 16,
) -> dict[str, Any]:
    spec = CHARACTER_CATALOG[char_key]
    display_name = spec["display_name"]
    if outfit == "magical":
        display_name = f"{display_name} (Magical Girl)"
    slug = safe_name((slug_override or (f"{char_key}_magical" if outfit == "magical" else char_key)).lower())

    out_dir = EXTRACTED / "characters" / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    if (out_dir / "textures").is_dir():
        shutil.rmtree(out_dir / "textures")

    print(f"\n=== Extracting {display_name} ({char_key}, style={spec['style']}, outfit={outfit}) ===")
    builder = GltfBuilder(out_dir, resolver)

    if "prefab_bundle" in spec:
        prefab_env = resolver.load_bundle(spec["prefab_bundle"])
        prefab_scene = BundleSceneIndex(prefab_env)
        root_t_pid = prefab_scene.find_transform_by_name(spec["prefab_root"])
        if root_t_pid is None:
            raise RuntimeError(f"Prefab root '{spec['prefab_root']}' not found in {spec['prefab_bundle']}")
        jnt_root_pid = prefab_scene.find_transform_by_name("jnt_root", under_root=root_t_pid)
        if jnt_root_pid is None:
            raise RuntimeError(f"jnt_root not found under '{spec['prefab_root']}'")

        builder.build_skeleton_from_scene(prefab_scene, jnt_root_pid)
        desc_gos = prefab_scene.collect_descendant_go_pids(root_t_pid)

        exclude_subs = list(spec.get("exclude_go_substrings", []))
        if outfit == "magical":
            exclude_subs = [s for s in exclude_subs if s != "MagicalGirl"]
            exclude_subs.extend(["Shirt_Default", "Pants_Default", "FullBody_Default", "HeadAccessory_Default", "BodyAccessory_Default"])

        mat_overrides = spec.get("material_overrides", {})

        # 1. Add all SkinnedMeshRenderers under prefab_root
        for _, smr in prefab_scene.smrs:
            go_pid = pptr_path_id(smr.m_GameObject)
            if go_pid not in desc_gos:
                continue
            gname = prefab_scene.go_names.get(go_pid, "")
            if any(sub in gname for sub in exclude_subs):
                continue
            mesh = resolver.read_pptr(smr.m_Mesh, {"Mesh"})
            if mesh is None:
                continue
            mats = []
            for mp in getattr(smr, "m_Materials", []) or []:
                mat = resolver.read_pptr(mp, {"Material"})
                mname = getattr(mat, "m_Name", "") if mat is not None else ""
                if mname in mat_overrides:
                    ov_bundle, ov_mat_name = mat_overrides[mname]
                    ov_scene = BundleSceneIndex(resolver.load_bundle(ov_bundle))
                    ov_mat = ov_scene.materials_by_name.get(ov_mat_name)
                    if ov_mat is not None:
                        mat = ov_mat
                mats.append(mat)
            builder.add_skinned_part(
                gname.replace("(Clone)", ""),
                mesh,
                list(getattr(smr, "m_Bones", []) or []),
                mats,
            )

        # 2. Add any extra_skinned_parts (e.g. tails omitted from magicalgirl prefab)
        for part in spec.get("extra_skinned_parts", []):
            res = _find_smr_for_mesh_name(part["bundle"], part["mesh_name"], resolver)
            if res is None:
                continue
            mesh, _, bones, mats = res
            if part.get("material_name"):
                b_scene = BundleSceneIndex(resolver.load_bundle(part["bundle"]))
                ov_mat = b_scene.materials_by_name.get(part["material_name"])
                if ov_mat is not None:
                    mats = [ov_mat]
            builder.add_skinned_part(part["part_name"], mesh, bones, mats)

        # 3. Add static MeshRenderers attached under jnt_head (eyes, mouth, bow, flower, hat)
        head_t_pid = prefab_scene.find_transform_by_name("jnt_head", under_root=root_t_pid)
        head_node_idx = builder.bone_name_to_node.get("jnt_head", 0)
        if head_t_pid is not None:
            def attach_head_children(t_pid: int, parent_node_idx: int) -> None:
                tr = prefab_scene.transforms.get(t_pid)
                if tr is None:
                    return
                name = prefab_scene.transform_name(t_pid)
                if name.startswith("jnt_") or any(sub in name for sub in exclude_subs):
                    return
                go_pid = pptr_path_id(tr.m_GameObject)
                lp = unity_to_gltf_vec3(vec3_from_obj(getattr(tr, "m_LocalPosition", None), (0.0, 0.0, 0.0)))
                lr = unity_to_gltf_quat(quat_from_obj(getattr(tr, "m_LocalRotation", None)))
                ls = vec3_from_obj(getattr(tr, "m_LocalScale", None), (1.0, 1.0, 1.0))

                mf = prefab_scene.go_to_mf.get(go_pid)
                mr = next((m for _, m in prefab_scene.mrs if pptr_path_id(m.m_GameObject) == go_pid), None)
                if mf is not None and mr is not None:
                    mesh = resolver.read_pptr(mf.m_Mesh, {"Mesh"})
                    if mesh is not None:
                        mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(mr, "m_Materials", []) or []]
                        m = EMOTE_RE.search(name) or EMOTE_RE.search(getattr(mesh, "m_Name", "") or "")
                        emote_tag = f"Emote{m.group(1)}" if m else None
                        if emote_tag and emote_tag != "EmoteA":
                            ls = [0.0, 0.0, 0.0]
                        is_face_plate = ("Eye" in name or "Mouth" in name)
                        cur_node_idx = builder.add_static_attachment(
                            name,
                            mesh,
                            mats,
                            parent_node_idx=parent_node_idx,
                            translation=lp,
                            rotation=lr,
                            scale=ls,
                            force_blend=is_face_plate,
                            emote_tag=emote_tag,
                        )
                    else:
                        cur_node_idx = builder.add_node(name, parent_idx=parent_node_idx, translation=lp, rotation=lr, scale=ls)
                else:
                    cur_node_idx = builder.add_node(name, parent_idx=parent_node_idx, translation=lp, rotation=lr, scale=ls)

                for cpid in prefab_scene.children.get(t_pid, []):
                    attach_head_children(cpid, cur_node_idx)

            for cpid in prefab_scene.children.get(head_t_pid, []):
                attach_head_children(cpid, head_node_idx)
    else:
        # Modular character assembly on BodyStyle skeleton!
        style_cfg = STYLE_RIGS[spec["style"]]
        rig_env = resolver.load_bundle(style_cfg["rig_bundle"])
        rig_scene = BundleSceneIndex(rig_env)
        jnt_root_pid = rig_scene.find_transform_by_name("jnt_root")
        if jnt_root_pid is None:
            raise RuntimeError(f"jnt_root not found in rig bundle '{style_cfg['rig_bundle']}'")
        builder.build_skeleton_from_scene(rig_scene, jnt_root_pid)

        for part in spec.get("skinned_parts", []):
            res = _find_smr_for_mesh_name(part["bundle"], part["mesh_name"], resolver)
            if res is None:
                print(f"  ! WARNING: could not find part '{part['part_name']}' ({part['mesh_name']}) in {part['bundle']}")
                continue
            mesh, _, bones, mats = res
            if part.get("material_name"):
                b_scene = BundleSceneIndex(resolver.load_bundle(part["bundle"]))
                ov_mat = b_scene.materials_by_name.get(part["material_name"])
                if ov_mat is not None:
                    mats = [ov_mat]
            builder.add_skinned_part(part["part_name"], mesh, bones, mats)

        # Parse HeadDefinition mounts for Eye/Mouth placement
        mounts: dict[str, dict[str, Any]] = {}
        if spec.get("head_def_bundle"):
            hd_env = resolver.load_bundle(spec["head_def_bundle"])
            mounts = parse_head_definition_mounts(hd_env, spec.get("head_def_name"))

        if spec.get("eye_mesh_bundle") and (mounts.get("eye") or not spec.get("head_def_bundle")):
            _attach_emote_mesh_bundle(
                builder,
                resolver,
                kind="eye",
                mesh_bundle_name=spec["eye_mesh_bundle"],
                tex_bundle_name=spec.get("eye_tex_bundle"),
                mount_transform=mounts.get("eye"),
            )
        if spec.get("mouth_mesh_bundle") and mounts.get("mouth"):
            _attach_emote_mesh_bundle(
                builder,
                resolver,
                kind="mouth",
                mesh_bundle_name=spec["mouth_mesh_bundle"],
                tex_bundle_name=spec.get("mouth_tex_bundle"),
                mount_transform=mounts.get("mouth"),
            )

    anim_meta = _collect_and_embed_animations(builder, resolver, spec, max_clips=max_clips)

    gltf_json, bin_data = builder.finalize()
    glb_bytes = pack_glb(gltf_json, bin_data)
    glb_path = out_dir / "character.glb"
    glb_path.write_bytes(glb_bytes)

    metadata = {
        "name": display_name,
        "key": char_key,
        "slug": slug,
        "style": spec["style"],
        "outfit": outfit,
        "vertex_count": builder.total_vertices,
        "triangle_count": builder.total_triangles,
        "bone_count": len(builder.bone_name_to_node),
        "texture_count": len(builder.texture_cache),
        "part_count": len(builder.parts_metadata),
        "emotes": sorted(builder.emote_nodes.keys()),
        "animations": anim_meta,
        "parts": builder.parts_metadata,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "glb": f"/extracted/characters/{slug}/character.glb",
    }
    write_json(out_dir / "metadata.json", metadata)

    entry = {
        "name": display_name,
        "key": char_key,
        "slug": slug,
        "style": spec["style"],
        "outfit": outfit,
        "glb": f"/extracted/characters/{slug}/character.glb",
        "metadata": f"/extracted/characters/{slug}/metadata.json",
        "textureCount": len(builder.texture_cache),
        "boneCount": len(builder.bone_name_to_node),
        "animationCount": len(anim_meta),
        "animationNames": [a["name"] for a in anim_meta],
        "emotes": sorted(builder.emote_nodes.keys()),
        "vertexCount": builder.total_vertices,
        "triangleCount": builder.total_triangles,
        "sizeKB": round(len(glb_bytes) / 1024.0, 1),
    }
    update_index(entry)
    print(f"  => Wrote {glb_path} ({entry['sizeKB']} KB, {entry['triangleCount']} tris, {entry['textureCount']} textures, {entry['animationCount']} anims)")
    return entry


def update_index(entry: dict[str, Any]) -> None:
    index_path = EXTRACTED / "characters" / "index.json"
    payload = {"characters": []}
    if index_path.exists():
        try:
            payload = json_mod.loads(index_path.read_text(encoding="utf-8"))
        except Exception:
            payload = {"characters": []}
    characters = [item for item in payload.get("characters", []) if item.get("slug") != entry["slug"]]
    characters.append(entry)
    characters.sort(key=lambda item: item.get("name", "").lower())
    payload["characters"] = characters
    write_json(index_path, payload)


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract rigged & animated Hello Kitty Island Adventure characters to GLB.")
    parser.add_argument("--name", help="Character name to extract (e.g. cinnamoroll, hellokitty, kuromi, mymelody, pompompurin)")
    parser.add_argument("--all", action="store_true", help="Extract all curated characters in the catalog.")
    parser.add_argument("--list", action="store_true", help="List available characters in the catalog and exit.")
    parser.add_argument("--slug", help="Optional output slug override.")
    parser.add_argument("--outfit", choices=("default", "magical"), default="default", help="Outfit variant for characters with a Magical Girl prefab.")
    parser.add_argument("--max-clips", type=int, default=16, help="Maximum number of animation clips to embed per character.")
    parser.add_argument("--multi", action="store_true", help="(Compatibility flag — characters are always exported as full rigged multi-part GLBs.)")
    args = parser.parse_args()

    if args.list:
        print(f"Available characters ({len(CHARACTER_CATALOG)}):")
        for key, spec in sorted(CHARACTER_CATALOG.items()):
            has_magical = "prefab_bundle" in spec and "MagicalGirl" in spec.get("exclude_go_substrings", [])
            tag = " [default + magical]" if has_magical else ""
            print(f"  {key:16s}  {spec['display_name']:24s}  style={spec['style']}{tag}")
        return 0

    if not args.all and not args.name:
        parser.error("Provide --name <character>, --all, or --list")

    if not BUNDLES_ROOT.is_dir():
        raise SystemExit(f"Bundles directory not found: {BUNDLES_ROOT}")

    UnityPy = load_unitypy()
    resolver = BundleResolver(UnityPy)

    if args.all:
        for key in CHARACTER_CATALOG:
            try:
                extract_catalog_character(key, resolver, max_clips=args.max_clips)
            except Exception as exc:
                print(f"  !! FAILED {key}: {exc}")
        return 0

    key = resolve_catalog_key(args.name)
    if key is None:
        available = ", ".join(sorted(CHARACTER_CATALOG.keys()))
        raise SystemExit(f"Unknown character '{args.name}'. Available: {available}")

    extract_catalog_character(
        key,
        resolver,
        slug_override=args.slug,
        outfit=args.outfit,
        max_clips=args.max_clips,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
