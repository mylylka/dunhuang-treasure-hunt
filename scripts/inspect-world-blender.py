"""Blender background worker. A second argument opts into an isolated render probe."""
from array import array
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import sys
from time import perf_counter

import bpy


metrics, warnings, errors = {}, [], []
report = dict(blenderVersion=bpy.app.version_string, metrics=metrics, warnings=warnings, errors=errors)


def peak_rss_bytes():
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        # PROCESS_MEMORY_COUNTERS uses pointer-sized counters on 64-bit Windows.
        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("remaining", ctypes.c_size_t * 7)]

        current = ctypes.windll.kernel32.GetCurrentProcess
        current.restype = wintypes.HANDLE
        get_memory = ctypes.windll.psapi.GetProcessMemoryInfo
        get_memory.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
        get_memory.restype = wintypes.BOOL
        counters = Counters(ctypes.sizeof(Counters))
        if not get_memory(current(), ctypes.byref(counters), counters.cb):
            raise OSError("GetProcessMemoryInfo failed")
        return counters.PeakWorkingSetSize

    import resource
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return rss if sys.platform == "darwin" else rss * 1024


def make_probe(source, png):
    if png.suffix != ".png" or any(os.path.lexists(p) for p in (source, png)):
        raise FileExistsError("Probe requires fresh output paths")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.mesh.primitive_cube_add(size=1.45, location=(-1.2, 0, 0), rotation=(0, 0, 0.35))
    left = bpy.context.object
    clay = bpy.data.materials.new("Clay")
    clay.diffuse_color = (0.72, 0.21, 0.07, 1)
    left.data.materials.append(clay)
    right = left.copy()
    right.location.x = 1.2
    right.rotation_euler.z = -0.35
    scene.collection.objects.link(right)
    bpy.ops.object.camera_add(location=(0, -8, 3.5))
    scene.camera = bpy.context.object
    bpy.ops.object.light_add(type="AREA", location=(-2, -4, 5))
    light = bpy.context.object
    light.data.energy, light.data.size = 650, 4
    for obj in (scene.camera, light):
        obj.rotation_euler = (-obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    scene.cycles.device, scene.cycles.samples, scene.cycles.use_denoising = "CPU", 4, False
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 320, 180, 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = True
    bpy.ops.wm.save_as_mainfile(filepath=str(source))


def render_probe(png):
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.refresh_devices()
    report["cyclesBackend"] = prefs.compute_device_type
    report["devices"] = [dict(type=d.type, name=d.name, enabled=bool(d.use)) for d in prefs.devices]
    report["metalAvailable"] = any(d.type == "METAL" for d in prefs.devices)
    scene = bpy.context.scene
    report["renderDevice"] = scene.cycles.device
    if metrics["instances"] != 1 or scene.cycles.device != "CPU" or os.path.lexists(png):
        raise RuntimeError("Unexpected probe state")
    scene.render.filepath = str(png)
    start = perf_counter()
    bpy.ops.render.render(write_still=True)
    metrics["renderMs"] = round(1000 * (perf_counter() - start), 2)
    image = bpy.data.images.load(str(png), check_existing=False)
    # Check both linked cubes and the transparent gap in the saved image.
    row = image.pixels[90 * 320 * 4:91 * 320 * 4]
    if (tuple(image.size) != (320, 180) or row[160 * 4 + 3] > 0.1 or
            any(row[x * 4 + 3] < 0.9 or max(row[x * 4:x * 4 + 3]) < 0.01 for x in (99, 221))):
        errors.append("探针图像尺寸或两侧物体可见性异常")


def geometry_key(mesh):
    # Exact local positions and ordered topology only. UVs, rigs and materials may differ.
    digest = hashlib.blake2b(digest_size=16)
    for data, prop, kind, width in ((mesh.vertices, "co", "f", 3), (mesh.edges, "vertices", "i", 2),
                                    (mesh.loops, "vertex_index", "i", 1), (mesh.polygons, "loop_total", "i", 1)):
        digest.update(len(data).to_bytes(8, "little"))
        if data:
            values = array(kind, [0]) * (len(data) * width)
            data.foreach_get(prop, values)
            digest.update(values)
    return digest.digest()


def inspect_meshes():
    objects = bpy.data.objects
    refs = [o.data for o in objects if o.type == "MESH" and o.data]
    meshes = set(refs)
    collections = sum(o.instance_type == "COLLECTION" and bool(o.instance_collection) for o in objects)
    duplicates = len(meshes) - len({geometry_key(m) for m in meshes})
    metrics.update(objects=len(objects), meshes=len(meshes), materials=len(bpy.data.materials),
                   triangles=sum(len(m.loops) - 2 * len(m.polygons) for m in refs),
                   instances=len(refs) - len(meshes) + collections, collectionInstances=collections,
                   duplicateMeshes=duplicates, hairObjects=sum(o.type == "CURVES" for o in objects))
    if duplicates:
        warnings.append(f"{duplicates} 份独立网格的局部几何相同，合用前需核对材质、UV 与绑定")


def inspect_costs():
    heavy = Counter()
    unbaked = particles = hair = 0
    for obj in bpy.data.objects:
        for mod in obj.modifiers:
            if not (mod.show_render or mod.show_viewport):
                continue
            if (mod.type in {"BOOLEAN", "REMESH", "FLUID", "CLOTH", "SOFT_BODY", "NODES"} or
                    mod.type in {"SUBSURF", "MULTIRES"} and max(mod.levels, mod.render_levels) >= 3 or
                    mod.type == "ARRAY" and mod.count >= 32):
                heavy[mod.type] += 1
            if mod.type in {"CLOTH", "SOFT_BODY"}:
                unbaked += not mod.point_cache.is_baked
            if mod.type == "FLUID" and mod.domain_settings:
                unbaked += not mod.domain_settings.has_cache_baked_data
        for ps in obj.particle_systems:
            if not ps.settings:
                continue
            particles += ps.settings.count
            if ps.settings.type == "HAIR":
                hair += ps.settings.count
                if not ps.use_hair_dynamics:
                    continue
            if ps.settings.physics_type not in {"NO", "KEYED"} or ps.use_hair_dynamics:
                unbaked += not ps.point_cache.is_baked
    for scene in bpy.data.scenes:
        world = scene.rigidbody_world
        if world and world.enabled and not world.point_cache.is_baked:
            unbaked += 1
    metrics.update(heavyModifiers=sum(heavy.values()), uncachedSimulations=unbaked,
                   particles=particles, hairParticles=hair)
    report["modifierCounts"] = heavy
    if heavy or particles or unbaked or metrics["hairObjects"]:
        warnings.append(f"复查修改器、毛发和粒子成本，模拟未标记烘焙 {unbaked} 项")


def inspect_resources():
    size = edge = external_files = 0
    for group in ("images", "sounds", "movieclips", "fonts", "libraries", "cache_files", "volumes"):
        for index, item in enumerate(getattr(bpy.data, group)):
            path = item.filepath
            if group == "images" and item.type in {"RENDER_RESULT", "COMPOSITING"}:
                continue
            if path and path != "<builtin>" and not getattr(item, "packed_file", None):
                external_files += 1
                external = bpy.path.abspath(path, library=item.library)
                if not os.path.isfile(external):
                    dynamic = any(k in path for k in ("#", "<UDIM>", "<UVTILE>"))
                    target = warnings if dynamic or not item.users else errors
                    target.append(f"{group}[{index}] 外部文件未找到或需核对分片路径")
                    continue
            if group == "images":
                w, h = item.size
                if item.users and item.source == "FILE" and not w * h:
                    errors.append(f"images[{index}] 无法读取图像尺寸")
                edge = max(edge, w, h)
                size += w * h * 4
    if edge > 4096:
        warnings.append(f"原稿贴图最长边 {edge} 像素，需核查实际上传尺寸")
    metrics.update(maxTextureEdge=edge, textureBytes=size, externalFiles=external_files)


def main(source, png=None):
    if source.suffix.lower() != ".blend" or not source.is_absolute() or (png and not png.is_absolute()):
        raise ValueError("Expected absolute paths")
    if png:
        make_probe(source, png)
    start = perf_counter()
    if "FINISHED" not in bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False):
        raise RuntimeError("Open failed")
    metrics["loadMs"] = round(1000 * (perf_counter() - start), 2)
    inspect_meshes()
    inspect_costs()
    inspect_resources()
    if png:
        render_probe(png)


if __name__ == "__main__":
    try:
        main(*(Path(a) for a in sys.argv[sys.argv.index("--") + 1:]))
    except Exception as exc:
        errors.append(f"Blender 检查未完成 ({type(exc).__name__})")
        raise
    finally:
        try:
            metrics["peakRssBytes"] = peak_rss_bytes()
        except (OSError, AttributeError, ImportError):
            warnings.append("本机无法读取 Blender 内存峰值")
        # ASCII escapes keep the JSON parseable even on legacy Windows consoles.
        print("WORLD_CHECK=" + json.dumps(report), flush=True)
