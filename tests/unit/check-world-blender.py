"""Run with Blender --background --factory-startup. No project is opened or saved."""
from pathlib import Path
import runpy
import bpy

worker = runpy.run_path(str(Path(__file__).resolve().parents[2] / "scripts/inspect-world-blender.py"))
assert worker["peak_rss_bytes"]() > 0
scene = bpy.context.scene
cube = next(o for o in scene.objects if o.type == "MESH")
linked = cube.copy()
scene.collection.objects.link(linked)
duplicate = cube.copy()
duplicate.data = cube.data.copy()
scene.collection.objects.link(duplicate)
cube.modifiers.new("subdivision", "SUBSURF").render_levels = 4
cube.modifiers.new("cloth", "CLOTH")
worker["inspect_meshes"]()
worker["inspect_costs"]()
m = worker["metrics"]
assert m["meshes"] == 2 and m["instances"] == 1 and m["duplicateMeshes"] == 1, m
assert m["triangles"] == 36 and m["heavyModifiers"] == 2 and m["uncachedSimulations"] == 1, m
assert worker["warnings"] and not worker["errors"]

image = bpy.data.images.new("missing", width=1, height=1)
image.source = "FILE"
image.filepath = "//missing-check-world-test-image.png"
material = bpy.data.materials.new("Missing reference")
if material.node_tree is None:
    material.use_nodes = True
material.node_tree.nodes.new("ShaderNodeTexImage").image = image
cube.data.materials.append(material)
worker["inspect_resources"]()
assert m["externalFiles"] == 1 and any("images[" in e for e in worker["errors"]), worker["report"]
print("Blender checks passed: instances, duplicates, base triangles, modifiers, unbaked simulation, missing texture")
