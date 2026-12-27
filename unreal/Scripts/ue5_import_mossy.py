"""
Unreal Engine 5.5 Editor Python Import Script (UNVERIFIED TEMPLATE — requires UE 5.5+).
Run inside UE5 Editor: Tools -> Execute Python Script -> unreal/Scripts/ue5_import_mossy.py

Imports:
  - public/models/mossy.glb (base character, skeleton, shape keys)
  - public/models/wardrobe.glb (fitted modular outfits)
Logs next manual/Blueprint wiring steps for:
  - Groom Asset (.abc export from blender/output/mossy.blend Hair Curves)
  - Chaos Cloth simulation weights on Scarf tails, Hoodie drawstrings, Beanie pom
  - Control Rig + Full-Body IK + PhysicsAsset capsule constraints
"""

import os
import unreal

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MOSSY_GLB = os.path.join(PROJECT_ROOT, "public", "models", "mossy.glb")
WARDROBE_GLB = os.path.join(PROJECT_ROOT, "public", "models", "wardrobe.glb")
DEST_CHAR = "/Game/Mossy/Character"
DEST_WARDROBE = "/Game/Mossy/Wardrobe"


def import_asset(file_path: str, destination: str) -> None:
    if not os.path.exists(file_path):
        unreal.log_warning(f"[MOSSY UE5] File missing: {file_path}")
        return
    task = unreal.AssetImportTask()
    task.filename = file_path
    task.destination_path = destination
    task.automated = True
    task.save = True
    task.replace_existing = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    unreal.log(f"[MOSSY UE5] Imported {file_path} -> {destination}")


def main() -> None:
    unreal.EditorAssetLibrary.make_directory(DEST_CHAR)
    unreal.EditorAssetLibrary.make_directory(DEST_WARDROBE)
    import_asset(MOSSY_GLB, DEST_CHAR)
    import_asset(WARDROBE_GLB, DEST_WARDROBE)
    unreal.log(
        "[MOSSY UE5] Next steps:\n"
        "1. Open blender/output/mossy.blend -> Export Hair Curves as Alembic (.abc) for Unreal Groom.\n"
        "2. Create Groom Binding Asset against Mossy_Body SkeletalMesh.\n"
        "3. Assign M_MossyFur (Hair Shading Model + Marschner dual-lobe + SSS rim).\n"
        "4. Build PhysicsAsset capsules for Torso, Head, Arms, Hands, Legs, Feet.\n"
        "5. Configure ChaosClothAsset on Scarf/Hoodie/Beanie hem vertex groups.\n"
        "6. Wire Control Rig + Two-Bone IK + Niagara fur wind & MetaSound creature voice."
    )


if __name__ == "__main__":
    main()
