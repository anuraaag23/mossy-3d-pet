"""
MOSSY — Modular Wardrobe Builder (Blender 5.3 Headless)
Generates snug, contour-fitted clothing & accessories matched strictly to Mossy's pear body:
  - Scarf_Collar (thick knit collar)
  - TShirt (fitted cotton crew-neck tee + short sleeves)
  - Hoodie (cozy fleece hoodie + hood collar + kangaroo pocket)
  - Beanie (ribbed knit cuffed beanie shaped to crown around hair tuft)
  - PartyHat (striped celebration cone angled playfully)
  - Glasses (round acetate frames + nose bridge + temples)
  - Sneakers_L / Sneakers_R (chunky fitted mini sneakers)
Note: Dynamic hanging scarf tails, hoodie drawstrings, beanie pom, and hat tassel
      are simulated live with XPBD cloth physics in src/physics/ClothSim.ts.
Exports:
  public/models/wardrobe.glb
  blender/output/mossy_wardrobe.blend
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
OUT_BLEND = ROOT / "blender" / "output" / "mossy_wardrobe.blend"
OUT_GLB = ROOT / "public" / "models" / "wardrobe.glb"

FLOOR_Z = -1.62
BODY_RX = 1.06
BODY_RZ = 1.12
BODY_RY = 0.96
EYE_X = 0.278
EYE_Z = 0.34
EYE_Y = -0.72


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def smooth_shade(obj: bpy.types.Object) -> None:
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def make_mat(name: str, color, roughness=0.78, metallic=0.0, coat=0.0, sheen=0.4) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = sheen
    return mat


def torso_rf(z: float) -> float:
    ny = max(-1.0, min(1.0, z / BODY_RZ))
    belly = 0.085 * math.exp(-((ny + 0.34) / 0.56) ** 2)
    crown = -0.095 * ((ny - 0.1) / 0.9) ** 1.5 if ny > 0.1 else 0.0
    cheek = 0.025 * math.exp(-((ny - 0.08) / 0.32) ** 2)
    return 1.0 + belly + crown + cheek


def shell_band(name: str, z_min: float, z_max: float, radial_offset: float, mat: bpy.types.Material, thickness: float = 0.045) -> bpy.types.Object:
    bm = bmesh.new()
    u_segs = 56
    v_segs = 18
    rows = []
    for j in range(v_segs + 1):
        z = z_min + (z_max - z_min) * (j / v_segs)
        rf = torso_rf(z)
        inside = max(0.04, 1.0 - (z / BODY_RZ) ** 2)
        rx = BODY_RX * rf * math.sqrt(inside) + radial_offset
        ry = BODY_RY * rf * math.sqrt(inside) + radial_offset
        row = []
        for i in range(u_segs):
            a = i / u_segs * 2.0 * math.pi
            row.append(bm.verts.new((math.cos(a) * rx, math.sin(a) * ry, z)))
        rows.append(row)

    for j in range(v_segs):
        for i in range(u_segs):
            ni = (i + 1) % u_segs
            bm.faces.new((rows[j][i], rows[j][ni], rows[j + 1][ni], rows[j + 1][i]))

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    sol = obj.modifiers.new("Solidify", type="SOLIDIFY")
    sol.thickness = thickness
    sol.offset = 1.0
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    obj.data.materials.append(mat)
    smooth_shade(obj)
    return obj


def build_scarf(mat_red: bpy.types.Material) -> bpy.types.Object:
    # Tight-fitting scarf collar hugging snugly around the lower neck/torso
    collar = shell_band("Scarf_Collar", -0.68, -0.46, 0.14, mat_red, thickness=0.085)
    for v in collar.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        v.co.z += math.sin(a * 6.0) * 0.018
        r_wave = 1.0 + math.sin(a * 12.0) * 0.015
        v.co.x *= r_wave
        v.co.y *= r_wave
    return collar


def build_shirt(name: str, z_min: float, z_max: float, radial_offset: float, mat: bpy.types.Material, sleeve_len: float, with_hood: bool = False) -> list[bpy.types.Object]:
    objs = []
    torso = shell_band(name, z_min, z_max, radial_offset, mat, thickness=0.055)
    # Gently hug the torso inward at top collar rim so it reads like a cozy pullover, never a bowl
    for v in torso.data.vertices:
        if v.co.z > z_max - 0.14:
            t = max(0.0, min(1.0, (v.co.z - (z_max - 0.14)) / 0.14))
            v.co.x *= 1.0 - 0.085 * t
            v.co.y *= 1.0 - 0.085 * t
    objs.append(torso)

    # Ribbed lower hem band
    hem = shell_band(f"{name}_Hem", z_min - 0.05, z_min + 0.04, radial_offset + 0.015, mat, thickness=0.062)
    objs.append(hem)

    # Short sleeves oriented visibly outward/downward hugging Mossy's arms
    for side in (-1, 1):
        suf = "L" if side < 0 else "R"
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.255, depth=sleeve_len, location=(1.15 * side, -0.04, -0.44))
        sl = bpy.context.active_object
        sl.name = f"{name}_Sleeve_{suf}"
        sl.rotation_euler = Euler((0.15, -0.78 * side, 0.0))
        sol = sl.modifiers.new("Solid", type="SOLIDIFY")
        sol.thickness = 0.04
        bpy.ops.object.modifier_apply(modifier=sol.name)
        sl.data.materials.append(mat)
        smooth_shade(sl)
        objs.append(sl)

    if with_hood:
        # Snug collar rim dipping gently under chin
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.92,
            minor_radius=0.125,
            major_segments=48,
            minor_segments=18,
            location=(0, 0.06, -0.46),
            rotation=(0.14, 0, 0),
        )
        hood = bpy.context.active_object
        hood.name = f"{name}_HoodCollar"
        hood.scale = (1.08, 0.96, 1.0)
        bpy.ops.object.transform_apply(scale=True)
        hood.data.materials.append(mat)
        smooth_shade(hood)
        objs.append(hood)

        # Front kangaroo pocket hugging lower belly curve
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -1.16, -0.72))
        pkt = bpy.context.active_object
        pkt.name = f"{name}_Pocket"
        pkt.scale = (0.72, 0.14, 0.28)
        bpy.ops.object.transform_apply(scale=True)
        bev = pkt.modifiers.new("Bevel", type="BEVEL")
        bev.width = 0.055
        bev.segments = 4
        bpy.ops.object.modifier_apply(modifier=bev.name)
        pkt.data.materials.append(mat)
        smooth_shade(pkt)
        objs.append(pkt)

    return objs


def build_beanie(mat_knit: bpy.types.Material, mat_cuff: bpy.types.Material) -> list[bpy.types.Object]:
    objs = []
    # Soft dome beanie perched naturally over Mossy's upper crown outside fur
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.90)
    for v in list(bm.verts):
        if v.co.z < -0.05:
            bm.verts.remove(v)
    mesh = bpy.data.meshes.new("BeanieDomeMesh")
    bm.to_mesh(mesh)
    bm.free()
    dome = bpy.data.objects.new("Beanie_Dome", mesh)
    dome.location = (0, 0.02, 0.68)
    dome.rotation_euler = Euler((0.12, 0, 0))
    dome.scale = (1.06, 1.02, 0.78)
    bpy.context.scene.collection.objects.link(dome)
    bpy.ops.object.select_all(action="DESELECT")
    dome.select_set(True)
    bpy.context.view_layer.objects.active = dome
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    sol = dome.modifiers.new("Solid", type="SOLIDIFY")
    sol.thickness = 0.06
    bpy.ops.object.modifier_apply(modifier=sol.name)
    dome.data.materials.append(mat_knit)
    smooth_shade(dome)
    objs.append(dome)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.89,
        minor_radius=0.12,
        major_segments=48,
        minor_segments=18,
        location=(0, 0.02, 0.70),
        rotation=(0.12, 0, 0),
    )
    cuff = bpy.context.active_object
    cuff.name = "Beanie_Cuff"
    cuff.scale = (1.06, 1.02, 0.94)
    bpy.ops.object.transform_apply(scale=True)
    cuff.data.materials.append(mat_cuff)
    smooth_shade(cuff)
    objs.append(cuff)
    return objs


def build_party_hat(mat_cone: bpy.types.Material, mat_trim: bpy.types.Material) -> list[bpy.types.Object]:
    objs = []
    bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=0.28, radius2=0.02, depth=0.62, location=(0.42, 0.0, 1.24))
    cone = bpy.context.active_object
    cone.name = "PartyHat_Cone"
    cone.rotation_euler = Euler((0.06, -0.34, 0))
    cone.data.materials.append(mat_cone)
    smooth_shade(cone)
    objs.append(cone)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.27, minor_radius=0.045, major_segments=36, minor_segments=12, location=(0.32, 0.0, 0.95))
    brim = bpy.context.active_object
    brim.name = "PartyHat_Trim"
    brim.rotation_euler = Euler((0.06, -0.34, 0))
    brim.data.materials.append(mat_trim)
    smooth_shade(brim)
    objs.append(brim)
    return objs


def build_glasses(mat_frame: bpy.types.Material) -> list[bpy.types.Object]:
    objs = []
    y = EYE_Y - 0.44
    for side in (-1, 1):
        suf = "L" if side < 0 else "R"
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.335,
            minor_radius=0.032,
            major_segments=48,
            minor_segments=16,
            location=(EYE_X * side, y, EYE_Z),
            rotation=(math.pi / 2, 0, 0),
        )
        rim = bpy.context.active_object
        rim.name = f"Glasses_Rim_{suf}"
        rim.data.materials.append(mat_frame)
        smooth_shade(rim)
        objs.append(rim)

        # Temple arm wrapping smoothly along side cheek
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.018, depth=0.72, location=((EYE_X + 0.34) * side, y + 0.35, EYE_Z + 0.02))
        arm = bpy.context.active_object
        arm.name = f"Glasses_Temple_{suf}"
        arm.rotation_euler = Euler((math.pi / 2, 0, 0.14 * side))
        arm.data.materials.append(mat_frame)
        smooth_shade(arm)
        objs.append(arm)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.022, depth=0.14, location=(0, y, EYE_Z + 0.05))
    bridge = bpy.context.active_object
    bridge.name = "Glasses_Bridge"
    bridge.rotation_euler = Euler((0, math.pi / 2, 0))
    bridge.data.materials.append(mat_frame)
    smooth_shade(bridge)
    objs.append(bridge)
    return objs


def build_sneakers(mat_upper: bpy.types.Material, mat_sole: bpy.types.Material) -> list[bpy.types.Object]:
    objs = []
    for side in (-1, 1):
        suf = "L" if side < 0 else "R"
        fx = 0.46 * side
        fy = -0.30
        fz = FLOOR_Z + 0.048
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=0.315, location=(fx, fy, fz))
        sole = bpy.context.active_object
        sole.name = f"Sneaker_Sole_{suf}"
        sole.scale = (1.18, 1.72, 0.25)
        bpy.ops.object.transform_apply(scale=True)
        for v in sole.data.vertices:
            if v.co.z < FLOOR_Z + 0.005:
                v.co.z = FLOOR_Z + 0.005
        sole.data.materials.append(mat_sole)
        smooth_shade(sole)
        objs.append(sole)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.30, location=(fx, fy + 0.02, FLOOR_Z + 0.16))
        upper = bpy.context.active_object
        upper.name = f"Sneaker_Upper_{suf}"
        upper.scale = (1.14, 1.64, 0.72)
        bpy.ops.object.transform_apply(scale=True)
        for v in upper.data.vertices:
            if v.co.z < FLOOR_Z + 0.075:
                v.co.z = FLOOR_Z + 0.075
        upper.data.materials.append(mat_upper)
        smooth_shade(upper)
        objs.append(upper)
    return objs


def main() -> None:
    clear_scene()
    mat_red = make_mat("ScarfRed", (0.82, 0.14, 0.22), roughness=0.88, sheen=0.75)
    mat_tee = make_mat("TeeBlue", (0.18, 0.46, 0.90), roughness=0.85, sheen=0.55)
    mat_hoodie = make_mat("HoodieIndigo", (0.31, 0.30, 0.78), roughness=0.90, sheen=0.82)
    mat_beanie = make_mat("BeanieCrimson", (0.86, 0.20, 0.22), roughness=0.92, sheen=0.85)
    mat_cuff = make_mat("BeanieCuff", (0.94, 0.92, 0.88), roughness=0.94, sheen=0.85)
    mat_party = make_mat("PartyPurple", (0.42, 0.28, 0.88), roughness=0.52, sheen=0.3)
    mat_gold = make_mat("GoldTrim", (0.98, 0.80, 0.18), roughness=0.32, metallic=0.65)
    mat_frame = make_mat("AcetateDark", (0.09, 0.11, 0.16), roughness=0.18, coat=0.9)
    mat_sneaker = make_mat("SneakerOrange", (0.96, 0.42, 0.12), roughness=0.45, sheen=0.2)
    mat_sole = make_mat("SneakerSole", (0.96, 0.96, 0.94), roughness=0.62)

    build_scarf(mat_red)
    build_shirt("TShirt", -0.94, -0.48, 0.125, mat_tee, 0.34, with_hood=False)
    build_shirt("Hoodie", -0.96, -0.44, 0.135, mat_hoodie, 0.42, with_hood=True)
    build_beanie(mat_beanie, mat_cuff)
    build_party_hat(mat_party, mat_gold)
    build_glasses(mat_frame)
    build_sneakers(mat_sneaker, mat_sole)

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    print(f"[MOSSY WARDROBE] Exported: {OUT_GLB} ({OUT_GLB.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
