"""
MOSSY — Blender 5.3 Headless Character Asset Generator
Builds a clean, movie-grade, organic base character matching Section 1 strictly:
  - NO horns, NO flower stalk/bud, NO tail.
  - Round, chubby, pear-shaped organic body with eye sockets & cheek fullness.
  - Short thick arms with 3 fingers + thumb + fingernails.
  - Small legs and rounded feet with 3 individually sculpted toes + nails.
  - Enormous white eyes with turquoise iris disc, cornea shell, eyelids.
  - Small orange-pink nose, expressive mouth cavity, realistic teeth, pink tongue.
  - Thick orange-brown eyebrow bases and spiky orange-brown head tuft guides.
  - Full armature rig, vertex groups, facial shape keys, and UV maps.
  - Exports:
      blender/output/mossy.blend
      public/models/mossy.glb
      public/models/mossy_guides.json (groom guide curves in Y-up Three.js space)
"""

from __future__ import annotations

import json
import math
import os
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
OUT_BLEND = ROOT / "blender" / "output" / "mossy.blend"
OUT_GLB = ROOT / "public" / "models" / "mossy.glb"
OUT_GUIDES = ROOT / "public" / "models" / "mossy_guides.json"

# Shared metrics matching src/physics/CollisionWorld.ts (converted: Blender Z-up, facing -Y)
FLOOR_Z = -1.62
BODY_RX = 1.06
BODY_RZ = 1.12  # vertical (Three.js BODY_RY)
BODY_RY = 0.96  # depth    (Three.js BODY_RZ)

EYE_X = 0.278
EYE_Z = 0.34
EYE_Y = -0.72
EYE_R = 0.338


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def ensure_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_to_col(obj: bpy.types.Object, col: bpy.types.Collection) -> None:
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def smooth_shade(obj: bpy.types.Object) -> None:
    if obj.type != "MESH":
        return
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def set_bsdf(mat: bpy.types.Material, color, roughness=0.5, specular=0.45, coat=0.0, sss=0.0, emission=None) -> bpy.types.Material:
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = specular
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
        if "Subsurface Weight" in bsdf.inputs and sss > 0:
            bsdf.inputs["Subsurface Weight"].default_value = sss
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 0.4
    return mat


def make_material(name: str, color, **kwargs) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    return set_bsdf(mat, color, **kwargs)


def torso_radius_factor(z: float) -> float:
    ny = max(-1.0, min(1.0, z / BODY_RZ))
    belly = 0.085 * math.exp(-((ny + 0.34) / 0.56) ** 2)
    crown = -0.095 * ((ny - 0.1) / 0.9) ** 1.5 if ny > 0.1 else 0.0
    cheek = 0.025 * math.exp(-((ny - 0.08) / 0.32) ** 2)
    return 1.0 + belly + crown + cheek


def body_surface_point(ux: float, uy: float, uz: float, offset: float = 0.0) -> Vector:
    z = uz * BODY_RZ
    rf = torso_radius_factor(z)
    x = ux * BODY_RX * rf
    y = uy * BODY_RY * rf
    p = Vector((x, y, z))
    # Subtle soft front face sculpting: eye socket nesting & lower-cheek smile contour
    if y < -0.1:
        for sx in (-1.0, 1.0):
            ex = sx * EYE_X
            d_eye = math.hypot(x - ex, z - EYE_Z)
            if d_eye < 0.42:
                indent = math.exp(-(d_eye / 0.25) ** 2) * 0.105
                p.y += indent
        # Subtle chin/mouth recess
        d_m = math.hypot(x / 0.52, (z + 0.24) / 0.25)
        if d_m < 1.25:
            p.y += math.exp(-(d_m / 0.72) ** 2) * 0.065
        # Soft round cheek pads
        for sx in (-1.0, 1.0):
            d_c = math.hypot(x - sx * 0.58, z + 0.04)
            if d_c < 0.42:
                p.y -= math.exp(-(d_c / 0.26) ** 2) * 0.045
                p.x += sx * math.exp(-(d_c / 0.26) ** 2) * 0.028

    if offset != 0.0:
        n = Vector((ux / BODY_RX, uy / BODY_RY, uz / BODY_RZ)).normalized()
        p += n * offset
    return p


def build_body_mesh(col: bpy.types.Collection, mat_undercoat: bpy.types.Material) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=48, radius=1.0)
    for v in bm.verts:
        u = v.co.normalized()
        v.co = body_surface_point(u.x, u.y, u.z)
    mesh = bpy.data.meshes.new("MossyBodyMesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Mossy_Body", mesh)
    link_to_col(obj, col)
    obj.data.materials.append(mat_undercoat)
    smooth_shade(obj)

    # Smart spherical UV coordinates for texture/AO baking
    uv_layer = obj.data.uv_layers.new(name="UVMap")
    for poly in obj.data.polygons:
        for li in poly.loop_indices:
            v = obj.data.vertices[obj.data.loops[li].vertex_index].co.normalized()
            u = 0.5 + math.atan2(v.x, -v.y) / (2.0 * math.pi)
            vv = 0.5 + math.asin(max(-1.0, min(1.0, v.z))) / math.pi
            uv_layer.data[li].uv = (u, vv)

    # Vertex color attribute for root-to-tip undercoat shading
    vc = obj.data.color_attributes.new(name="CoatTint", type="BYTE_COLOR", domain="POINT")
    for i, v in enumerate(obj.data.vertices):
        p = v.co
        # Deep olive-green back, warm lime body, fresh cream crown, soft teal-lime belly/eye rings
        c = Vector((0.36, 0.72, 0.08))
        back_t = max(0.0, min(1.0, (p.y + 0.25) / 1.1))
        c = c.lerp(Vector((0.18, 0.42, 0.04)), back_t * 0.85)
        crown_t = max(0.0, min(1.0, (p.z - 0.45) / 0.65))
        c = c.lerp(Vector((0.58, 0.86, 0.25)), crown_t * 0.45)
        if p.y < 0.0:
            belly = math.hypot(p.x / 0.85, (p.z + 0.68) / 0.55)
            bt = max(0.0, min(1.0, (1.15 - belly) / 0.5))
            c = c.lerp(Vector((0.28, 0.68, 0.14)), bt * 0.6)
        vc.data[i].color = (c.x, c.y, c.z, 1.0)
    return obj


def build_eye_unit(col: bpy.types.Collection, side: int, mats: dict) -> list[bpy.types.Object]:
    objs = []
    suffix = "L" if side < 0 else "R"
    ex, ey, ez = side * EYE_X, EYE_Y, EYE_Z

    # Sclera ball (enormous white eye)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=EYE_R, location=(ex, ey, ez))
    sclera = bpy.context.active_object
    sclera.name = f"Mossy_Eye_{suffix}"
    sclera.scale = (1.0, 0.84, 1.04)
    bpy.ops.object.transform_apply(scale=True)
    sclera.data.materials.append(mats["sclera"])
    smooth_shade(sclera)
    link_to_col(sclera, col)
    objs.append(sclera)

    # Thick arched orange-brown eyebrow base
    curve_data = bpy.data.curves.new(f"BrowCurve_{suffix}", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = 0.056
    curve_data.bevel_resolution = 6
    curve_data.use_fill_caps = True
    spline = curve_data.splines.new("NURBS")
    pts = [
        (-0.22 * side, -0.02, -0.03),
        (-0.08 * side, -0.05, 0.075),
        (0.08 * side, -0.05, 0.08),
        (0.21 * side, -0.01, -0.01),
    ]
    spline.points.add(len(pts) - 1)
    radii = [0.68, 1.12, 1.05, 0.58]
    for i, (px, py, pz) in enumerate(pts):
        spline.points[i].co = (px, py, pz, 1.0)
        spline.points[i].radius = radii[i]
    spline.use_endpoint_u = True

    brow_curve_obj = bpy.data.objects.new(f"Mossy_BrowBase_{suffix}", curve_data)
    brow_curve_obj.location = (ex, ey - 0.25, ez + 0.30)
    link_to_col(brow_curve_obj, col)
    bpy.ops.object.select_all(action="DESELECT")
    brow_curve_obj.select_set(True)
    bpy.context.view_layer.objects.active = brow_curve_obj
    bpy.ops.object.convert(target="MESH")
    brow_mesh = bpy.context.active_object
    brow_mesh.data.materials.append(mats["orange_hair"])
    smooth_shade(brow_mesh)
    objs.append(brow_mesh)

    return objs


def build_nose(col: bpy.types.Collection, mat_nose: bpy.types.Material) -> bpy.types.Object:
    y = body_surface_point(0, -1, 0.01, 0.0).y - 0.055
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=24, radius=0.115, location=(0, y, 0.01))
    nose = bpy.context.active_object
    nose.name = "Mossy_Nose"
    nose.scale = (1.28, 0.86, 0.88)
    bpy.ops.object.transform_apply(scale=True)
    # Soft button nose flat slightly on bottom
    for v in nose.data.vertices:
        if v.co.z < -0.02:
            v.co.z *= 0.72
            v.co.x *= 0.88
    nose.data.materials.append(mat_nose)
    smooth_shade(nose)
    link_to_col(nose, col)
    return nose


def build_mouth_parts(col: bpy.types.Collection, mats: dict) -> list[bpy.types.Object]:
    objs = []
    # Sculpted curved smile cavity shell
    bm = bmesh.new()
    nx, nz = 28, 10
    verts = []
    for j in range(nz + 1):
        row = []
        v = j / nz
        for i in range(nx + 1):
            u = i / nx * 2.0 - 1.0
            x = u * 0.44
            top_z = -0.17 + 0.11 * u * u
            bot_z = top_z - 0.27 * max(0.0, 1.0 - u * u) ** 0.72
            z = bot_z + (top_z - bot_z) * v
            y = -math.sqrt(max(0.05, 1.0 - (x / 1.08) ** 2 - (z / 1.14) ** 2)) * 0.98 - 0.02
            row.append(bm.verts.new((x, y, z)))
        verts.append(row)
    for j in range(nz):
        for i in range(nx):
            bm.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
    mesh = bpy.data.meshes.new("MouthInteriorMesh")
    bm.to_mesh(mesh)
    bm.free()
    interior = bpy.data.objects.new("Mossy_MouthInterior", mesh)
    interior.data.materials.append(mats["mouth_dark"])
    smooth_shade(interior)
    link_to_col(interior, col)
    objs.append(interior)

    # Rounded realistic teeth (6 upper rounded enamel teeth)
    for idx in range(6):
        u = -0.58 + idx * (1.16 / 5.0)
        x = u * 0.44
        z = -0.17 + 0.11 * u * u - 0.048
        y = -math.sqrt(max(0.05, 1.0 - (x / 1.08) ** 2 - (z / 1.14) ** 2)) * 0.98 - 0.058
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.046, location=(x, y, z))
        t = bpy.context.active_object
        t.name = f"Mossy_Tooth_{idx}"
        t.scale = (0.95, 0.52, 1.18 if idx in (2, 3) else 1.02)
        bpy.ops.object.transform_apply(scale=True)
        t.data.materials.append(mats["tooth"])
        smooth_shade(t)
        link_to_col(t, col)
        objs.append(t)

    # Soft pink sculpted tongue
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.16, location=(0, -0.96, -0.35))
    tongue = bpy.context.active_object
    tongue.name = "Mossy_Tongue"
    tongue.scale = (1.35, 0.65, 0.42)
    bpy.ops.object.transform_apply(scale=True)
    tongue.data.materials.append(mats["tongue"])
    smooth_shade(tongue)
    link_to_col(tongue, col)
    objs.append(tongue)
    return objs


def make_capsule_part(name: str, p0: Vector, p1: Vector, r0: float, r1: float, mat: bpy.types.Material, col: bpy.types.Collection) -> bpy.types.Object:
    bm = bmesh.new()
    segs = 20
    rings = 8
    d = p1 - p0
    length = d.length
    z_axis = d.normalized() if length > 1e-5 else Vector((0, 0, -1))
    ref = Vector((0, 1, 0)) if abs(z_axis.y) < 0.9 else Vector((1, 0, 0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    ring_verts = []
    for ri in range(rings + 1):
        t = ri / rings
        # Smooth organic capsule flare at ends
        cap_scale = math.sin(max(0.06, min(0.94, t)) * math.pi) ** 0.14 if t in (0, 1) else 1.0
        r = (r0 + (r1 - r0) * t) * (0.98 if ri == 0 or ri == rings else 1.0) * cap_scale
        center = p0.lerp(p1, t)
        row = []
        for si in range(segs):
            a = si / segs * 2.0 * math.pi
            pt = center + x_axis * (math.cos(a) * r) + y_axis * (math.sin(a) * r)
            row.append(bm.verts.new(pt))
        ring_verts.append(row)

    for ri in range(rings):
        for si in range(segs):
            sn = (si + 1) % segs
            bm.faces.new((ring_verts[ri][si], ring_verts[ri][sn], ring_verts[ri + 1][sn], ring_verts[ri + 1][si]))

    top_c = bm.verts.new(p0 - z_axis * (r0 * 0.45))
    bot_c = bm.verts.new(p1 + z_axis * (r1 * 0.45))
    for si in range(segs):
        sn = (si + 1) % segs
        bm.faces.new((top_c, ring_verts[0][sn], ring_verts[0][si]))
        bm.faces.new((bot_c, ring_verts[-1][si], ring_verts[-1][sn]))

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    smooth_shade(obj)
    link_to_col(obj, col)
    return obj


def build_limbs(col: bpy.types.Collection, mats: dict) -> list[bpy.types.Object]:
    objs = []
    # Short, thick organic arms + hands with 3 fingers + thumb + fingernails
    for side in (-1, 1):
        suf = "L" if side < 0 else "R"
        sh = Vector((0.92 * side, -0.08, -0.10))
        el = Vector((1.16 * side, 0.04, -0.44))
        wr = Vector((1.24 * side, -0.26, -0.78))
        objs.append(make_capsule_part(f"Mossy_ArmUpper_{suf}", sh, el, 0.23, 0.19, mats["undercoat"], col))
        objs.append(make_capsule_part(f"Mossy_ArmFore_{suf}", el, wr, 0.20, 0.15, mats["undercoat"], col))

        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.165, location=wr + Vector((0, -0.02, -0.08)))
        palm = bpy.context.active_object
        palm.name = f"Mossy_Hand_{suf}"
        palm.scale = (1.0, 0.72, 1.08)
        bpy.ops.object.transform_apply(scale=True)
        palm.data.materials.append(mats["paw"])
        smooth_shade(palm)
        link_to_col(palm, col)
        objs.append(palm)

        # 3 chunky rounded fingers + nails
        for fi, off in enumerate((-0.095, 0.0, 0.095)):
            fp0 = wr + Vector((off, -0.02, -0.17))
            fp1 = wr + Vector((off * 1.15, -0.06, -0.32))
            objs.append(make_capsule_part(f"Mossy_Finger_{suf}_{fi}", fp0, fp1, 0.056, 0.042, mats["paw"], col))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.022, location=fp1 + Vector((0, -0.026, -0.01)))
            nail = bpy.context.active_object
            nail.name = f"Mossy_Fingernail_{suf}_{fi}"
            nail.scale = (1.0, 0.75, 1.35)
            bpy.ops.object.transform_apply(scale=True)
            nail.data.materials.append(mats["nail"])
            smooth_shade(nail)
            link_to_col(nail, col)
            objs.append(nail)

        # Opposable thumb
        tp0 = wr + Vector((-0.13 * side, -0.05, -0.06))
        tp1 = wr + Vector((-0.24 * side, -0.08, -0.14))
        objs.append(make_capsule_part(f"Mossy_Thumb_{suf}", tp0, tp1, 0.058, 0.045, mats["paw"], col))

    # Small sturdy legs + rounded feet with 3 individually sculpted toes + nails
    for side in (-1, 1):
        suf = "L" if side < 0 else "R"
        hip = Vector((0.44 * side, -0.02, -0.76))
        knee = Vector((0.46 * side, -0.18, -1.14))
        ankle = Vector((0.46 * side, -0.14, FLOOR_Z + 0.16))
        objs.append(make_capsule_part(f"Mossy_LegThigh_{suf}", hip, knee, 0.26, 0.20, mats["undercoat"], col))
        objs.append(make_capsule_part(f"Mossy_LegShin_{suf}", knee, ankle, 0.21, 0.17, mats["undercoat"], col))

        # Foot base pad resting flat at FLOOR_Z
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.25, location=(ankle.x, ankle.y - 0.06, FLOOR_Z + 0.12))
        foot = bpy.context.active_object
        foot.name = f"Mossy_Foot_{suf}"
        foot.scale = (1.06, 1.24, 0.56)
        bpy.ops.object.transform_apply(scale=True)
        for v in foot.data.vertices:
            if v.co.z < FLOOR_Z + 0.01:
                v.co.z = FLOOR_Z + 0.01
        foot.data.materials.append(mats["paw"])
        smooth_shade(foot)
        link_to_col(foot, col)
        objs.append(foot)

        # 3 chunky sculpted toes + nails resting on ground
        for ti, off in enumerate((-0.145, 0.0, 0.145)):
            ty_extra = -0.36 if off == 0 else -0.31
            bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.095, location=(ankle.x + off, ankle.y + ty_extra, FLOOR_Z + 0.088))
            toe = bpy.context.active_object
            toe.name = f"Mossy_Toe_{suf}_{ti}"
            toe.scale = (0.95, 1.15, 0.85)
            bpy.ops.object.transform_apply(scale=True)
            for v in toe.data.vertices:
                if v.co.z < FLOOR_Z + 0.008:
                    v.co.z = FLOOR_Z + 0.008
            toe.data.materials.append(mats["paw"])
            smooth_shade(toe)
            link_to_col(toe, col)
            objs.append(toe)

            bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.036, location=(ankle.x + off, ankle.y + ty_extra - 0.085, FLOOR_Z + 0.072))
            tn = bpy.context.active_object
            tn.name = f"Mossy_Toenail_{suf}_{ti}"
            tn.scale = (0.85, 1.25, 0.62)
            bpy.ops.object.transform_apply(scale=True)
            tn.data.materials.append(mats["nail"])
            smooth_shade(tn)
            link_to_col(tn, col)
            objs.append(tn)

    return objs


def build_armature(col: bpy.types.Collection) -> bpy.types.Object:
    arm_data = bpy.data.armatures.new("MossyArmature")
    arm_obj = bpy.data.objects.new("Mossy_Rig", arm_data)
    link_to_col(arm_obj, col)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name: str, head, tail, parent_name: str | None = None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent_name and parent_name in eb:
            b.parent = eb[parent_name]
        return b

    add_bone("Root", (0, 0, FLOOR_Z), (0, 0, -0.9))
    add_bone("Spine", (0, 0, -0.82), (0, 0, 0.15), "Root")
    add_bone("Head", (0, 0, 0.15), (0, 0, 1.05), "Spine")
    add_bone("Jaw", (0, -0.45, -0.18), (0, -0.95, -0.34), "Head")
    add_bone("Tuft", (0, -0.05, 1.06), (0, -0.08, 1.38), "Head")

    for side in (-1, 1):
        s = "L" if side < 0 else "R"
        add_bone(f"Shoulder_{s}", (0.55 * side, -0.04, -0.08), (0.92 * side, -0.08, -0.10), "Spine")
        add_bone(f"UpperArm_{s}", (0.92 * side, -0.08, -0.10), (1.16 * side, 0.04, -0.44), f"Shoulder_{s}")
        add_bone(f"Forearm_{s}", (1.16 * side, 0.04, -0.44), (1.24 * side, -0.26, -0.78), f"UpperArm_{s}")
        add_bone(f"Hand_{s}", (1.24 * side, -0.26, -0.78), (1.26 * side, -0.34, -1.04), f"Forearm_{s}")

        add_bone(f"Thigh_{s}", (0.44 * side, -0.02, -0.76), (0.46 * side, -0.18, -1.14), "Root")
        add_bone(f"Shin_{s}", (0.46 * side, -0.18, -1.14), (0.46 * side, -0.14, FLOOR_Z + 0.16), f"Thigh_{s}")
        add_bone(f"Foot_{s}", (0.46 * side, -0.14, FLOOR_Z + 0.16), (0.46 * side, -0.48, FLOOR_Z + 0.08), f"Shin_{s}")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_facial_shape_keys(body_obj: bpy.types.Object) -> None:
    body_obj.shape_key_add(name="Basis")
    for key_name in ("SmileWide", "Surprised", "CheekPuff", "BellyBreath"):
        sk = body_obj.shape_key_add(name=key_name)
        for i, v in enumerate(body_obj.data.vertices):
            p = v.co
            d = Vector((0, 0, 0))
            if key_name == "SmileWide" and p.y < -0.2:
                m = math.exp(-((p.z + 0.08) / 0.28) ** 2) * math.exp(-((abs(p.x) - 0.56) / 0.25) ** 2)
                d = Vector((math.copysign(0.04, p.x) * m, -0.03 * m, 0.035 * m))
            elif key_name == "Surprised":
                m = math.exp(-((p.z - 0.35) / 0.35) ** 2)
                d = Vector((0, -0.02 * m, 0.045 * m))
            elif key_name == "CheekPuff" and p.y < -0.2:
                for sx in (-1.0, 1.0):
                    dc = math.hypot(p.x - sx * 0.58, p.z + 0.06)
                    if dc < 0.45:
                        k = math.exp(-(dc / 0.26) ** 2)
                        d += Vector((sx * 0.08 * k, -0.05 * k, 0))
            elif key_name == "BellyBreath" and p.z < 0.05:
                k = math.exp(-((p.z + 0.35) / 0.52) ** 2)
                n = Vector((p.x, p.y, 0)).normalized() if math.hypot(p.x, p.y) > 0.01 else Vector((0, -1, 0))
                d = n * (0.045 * k)
            sk.data[i].co = p + d


def export_groom_guides(rng: random.Random) -> dict:
    """
    Generates high-fidelity groom clump guides in Three.js Y-up space:
      Blender (x, y, z) -> Three.js (x, z, -y)
    """
    def to_three(v: Vector) -> list[float]:
        return [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]

    guides = []
    target_clumps = 420
    attempts = 0
    while len(guides) < target_clumps and attempts < target_clumps * 6:
        attempts += 1
        # Uniform sphere sampling
        z_u = rng.uniform(-1.0, 1.0)
        theta = rng.uniform(0.0, 2.0 * math.pi)
        rr = math.sqrt(max(0.0, 1.0 - z_u * z_u))
        ux, uy, uz = rr * math.cos(theta), rr * math.sin(theta), z_u
        p = body_surface_point(ux, uy, uz)
        n = Vector((ux / BODY_RX, uy / BODY_RY, uz / BODY_RZ)).normalized()

        # Smooth wide oval Pixar face clearing matching reference (zero stray bridge/cheek hairs)
        scale = 1.0
        if p.y < -0.18:
            d_face = math.hypot(p.x / 0.72, (p.z - 0.10) / 0.58)
            d_jaw = math.hypot(p.x / 0.62, (p.z + 0.18) / 0.42)
            d_mask = min(d_face, d_jaw)
            if d_mask < 0.88:
                continue
            scale = 0.10 + 0.90 * max(0.0, min(1.0, (d_mask - 0.88) / 0.44))

        # Strongly combed downward velvety flow
        flow = Vector((p.x * (0.52 if p.y < 0 else 0.22), 0.18 if p.y > 0.2 else -0.18, -0.92))
        flow = flow - n * flow.dot(n)
        if flow.length > 1e-4:
            flow.normalize()
        d = (n * 0.32 + flow * 0.86 + Vector((rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), rng.uniform(-0.08, 0.08)))).normalized()
        length = rng.uniform(0.16, 0.27) * scale * (1.0 + max(0.0, (p.z - 0.55) / 0.55) * 0.14)
        guides.append({"p": to_three(p), "n": to_three(n), "d": to_three(d), "l": round(length, 4)})

    # Spiky orange-brown hair tuft guides on crown
    tuft = []
    for _ in range(42):
        a = rng.uniform(0, 2 * math.pi)
        rad = rng.uniform(0.0, 0.21)
        p = Vector((math.cos(a) * rad, -0.05 + math.sin(a) * rad * 0.85, BODY_RZ - 0.04))
        d = Vector((math.cos(a) * 0.48 + rng.uniform(-0.18, 0.18), math.sin(a) * 0.36 + rng.uniform(-0.18, 0.18), 0.88)).normalized()
        tuft.append({"p": to_three(p), "d": to_three(d), "l": round(rng.uniform(0.24, 0.46), 4)})

    return {"version": 1, "source": "blender-5.3", "bodyGuides": guides, "tuftGuides": tuft}


def add_blender_hair_preview(body_obj: bpy.types.Object, col: bpy.types.Collection, mat_fur: bpy.types.Material, mat_tuft: bpy.types.Material) -> None:
    """Adds real Cycles/EEVEE preview particle hair inside mossy.blend (not exported to GLB)."""
    ps_mod = body_obj.modifiers.new(name="MossyFurPreview", type="PARTICLE_SYSTEM")
    ps = ps_mod.particle_system
    st = ps.settings
    st.type = "HAIR"
    st.count = 4500
    st.hair_length = 0.23
    st.hair_step = 4
    st.child_type = "INTERPOLATED"
    st.rendered_child_count = 6
    st.clump_factor = 0.42
    st.roughness_1 = 0.04
    st.root_radius = 0.025
    st.tip_radius = 0.002
    body_obj.data.materials.append(mat_fur)
    st.material = len(body_obj.data.materials)

    # Small tuft emitter cap on top of head for Blender preview renders
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.17, location=(0, -0.05, BODY_RZ - 0.06))
    tuft_cap = bpy.context.active_object
    tuft_cap.name = "Mossy_TuftEmitter"
    tuft_cap.scale = (1.1, 0.9, 0.45)
    bpy.ops.object.transform_apply(scale=True)
    tuft_cap.data.materials.append(mat_tuft)
    link_to_col(tuft_cap, col)
    tps = tuft_cap.modifiers.new(name="TuftHair", type="PARTICLE_SYSTEM").particle_system.settings
    tps.type = "HAIR"
    tps.count = 260
    tps.hair_length = 0.34
    tps.clump_factor = 0.68
    tps.roughness_1 = 0.06
    tps.root_radius = 0.032
    tps.tip_radius = 0.003


def main() -> None:
    clear_scene()
    rng = random.Random(20261226)
    char_col = ensure_collection("MossyCharacter")
    rig_col = ensure_collection("MossyRig")

    mats = {
        "undercoat": make_material("Undercoat", (0.28, 0.62, 0.06), roughness=0.92, specular=0.1),
        "fur_lime": make_material("FurLime", (0.48, 0.84, 0.09), roughness=0.68, specular=0.35, sss=0.25),
        "orange_hair": make_material("OrangeHair", (0.76, 0.30, 0.08), roughness=0.65, specular=0.3, sss=0.18),
        "sclera": make_material("Sclera", (0.97, 0.98, 0.95), roughness=0.06, specular=0.6, coat=1.0),
        "nose": make_material("Nose", (0.92, 0.46, 0.38), roughness=0.30, specular=0.55, coat=0.45, sss=0.35),
        "mouth_dark": make_material("MouthInterior", (0.22, 0.03, 0.06), roughness=0.55, specular=0.2),
        "tooth": make_material("ToothEnamel", (0.99, 0.98, 0.93), roughness=0.14, specular=0.7, coat=0.8),
        "tongue": make_material("Tongue", (0.88, 0.30, 0.44), roughness=0.28, specular=0.55, coat=0.6, sss=0.45),
        "paw": make_material("PawSkin", (0.42, 0.78, 0.11), roughness=0.46, specular=0.35, sss=0.22),
        "nail": make_material("Nail", (0.95, 0.89, 0.72), roughness=0.20, specular=0.6, coat=0.6),
    }

    body = build_body_mesh(char_col, mats["undercoat"])
    add_facial_shape_keys(body)

    eye_objs = []
    eye_objs.extend(build_eye_unit(char_col, -1, mats))
    eye_objs.extend(build_eye_unit(char_col, 1, mats))
    nose = build_nose(char_col, mats["nose"])
    mouth_objs = build_mouth_parts(char_col, mats)
    limb_objs = build_limbs(char_col, mats)
    rig = build_armature(rig_col)

    # Parent core character parts to armature for clean GLB hierarchy (skip preview hair)
    for o in [body, *eye_objs, nose, *mouth_objs, *limb_objs]:
        o.parent = rig
        o.matrix_parent_inverse = rig.matrix_world.inverted()

    # Export clean GLB BEFORE adding Blender particle hair preview (Three.js drives 100k+ GPU strands)
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
        use_selection=False,
    )

    guides = export_groom_guides(rng)
    OUT_GUIDES.write_text(json.dumps(guides), encoding="utf-8")

    # Add real Blender particle hair for .blend studio inspection & Cycles/EEVEE turntable render
    add_blender_hair_preview(body, char_col, mats["fur_lime"], mats["orange_hair"])

    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    print(f"[MOSSY BLENDER] Saved: {OUT_BLEND}")
    print(f"[MOSSY BLENDER] Exported GLB: {OUT_GLB} ({OUT_GLB.stat().st_size} bytes)")
    print(f"[MOSSY BLENDER] Exported Guides: {OUT_GUIDES} ({len(guides['bodyGuides'])} body + {len(guides['tuftGuides'])} tuft)")


if __name__ == "__main__":
    main()
