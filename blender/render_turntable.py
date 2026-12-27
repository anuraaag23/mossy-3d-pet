"""
MOSSY — Headless Blender Verification Render Script
Loads blender/output/mossy.blend and renders front + 3/4 studio previews
so we can visually inspect topology, silhouette, proportions, eyes, toes, and hair tuft
directly inside Blender in addition to the live WebGL2 app renders.
"""

from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
BLEND = ROOT / "blender" / "output" / "mossy.blend"
OUT_DIR = ROOT / "blender" / "output"


def look_at(obj: bpy.types.Object, target: Vector) -> None:
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_studio(scene: bpy.types.Scene) -> None:
    engines = [item.identifier for item in scene.render.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.86, 0.91, 0.80, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    # Key, Fill, Rim softbox area lights
    lights = [
        ("KeyLight", (3.2, -3.8, 3.6), 450, 2.8, (1.0, 0.97, 0.91)),
        ("FillLight", (-3.5, -2.5, 1.8), 180, 3.4, (0.92, 0.97, 1.0)),
        ("RimLight", (-1.8, 3.6, 2.8), 320, 2.6, (0.84, 1.0, 0.72)),
    ]
    for name, loc, energy, size, color in lights:
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = Vector(loc)
        scene.collection.objects.link(lo)
        look_at(lo, Vector((0, 0, -0.15)))


def main() -> None:
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    scene = bpy.context.scene
    setup_studio(scene)

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_d.lens = 45
    cam = bpy.data.objects.new("PreviewCam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    views = [
        ("preview_front.png", Vector((0.0, -5.8, 0.15)), Vector((0, 0, -0.2))),
        ("preview_3q.png", Vector((3.4, -4.7, 0.65)), Vector((0, 0, -0.2))),
    ]
    for fname, loc, tgt in views:
        cam.location = loc
        look_at(cam, tgt)
        scene.render.filepath = str(OUT_DIR / fname)
        bpy.ops.render.render(write_still=True)
        print(f"[MOSSY RENDER] Saved {OUT_DIR / fname}")


if __name__ == "__main__":
    main()
