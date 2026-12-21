"""Build Lin Che's phone GLB from v004. Only the embedded JPEG may change."""
import argparse
import importlib.util
import io
import json
from copy import deepcopy
from pathlib import Path

from PIL import Image, __version__ as PILLOW_VERSION

from verified_world_asset import verified_input

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'public/assets/world/traveler-tripo/v004/traveler.glb'
TARGET = ROOT / 'public/assets/world/traveler-tripo/v005/traveler-mobile.glb'
MANIFEST = ROOT / 'art-source/world/traveler-tripo/v005/source-manifest.json'
BASELINE = 'b7a6c5c7725d147f92594206775e53994574edd5d61eb7f7321ae4cf0318a183'
spec = importlib.util.spec_from_file_location('glb_tools', ROOT / 'scripts/prepare-mogao-exhibit-interior-mobile-v001.py')
glb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(glb)


def record(path, data):
    return {'path': path.relative_to(ROOT).as_posix(), 'bytes': len(data), 'sha256': glb.sha(data)}


def verify(source, binary, view, result):
    meta, payload = glb.unpack_glb(result)
    restored = deepcopy(meta)
    # Repacking a smaller embedded image changes offsets, but no other content.
    for index, current in enumerate(restored['bufferViews']):
        before = source['bufferViews'][index]
        assert current.get('byteOffset', 0) % 4 == 0
        if index != view:
            assert glb.buffer_data(meta, payload, index) == glb.buffer_data(source, binary, index), index
        else:
            data = glb.buffer_data(meta, payload, index)
            with Image.open(io.BytesIO(data)) as texture:
                texture.load()
                assert texture.format == 'JPEG' and texture.mode == 'RGB' and texture.size == (2048, 2048)
        current['byteLength'] = before['byteLength']
        if 'byteOffset' in before:
            current['byteOffset'] = before['byteOffset']
        else:
            current.pop('byteOffset', None)
    restored['buffers'][0]['byteLength'] = source['buffers'][0]['byteLength']
    assert restored == source
    assert len(source['skins']) == 1 and len(source['animations']) == 4
    return len(source['bufferViews']) - 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Validate existing files without re-encoding.')
    args = parser.parse_args()
    raw = (verified_input(SOURCE) if args.check else SOURCE).read_bytes()
    assert glb.sha(raw) == BASELINE, 'Unexpected version of the original traveler'
    source, binary = glb.unpack_glb(raw)
    image, = source['images']
    view = image['bufferView']
    assert image['mimeType'] == 'image/jpeg'
    assert not any(a.get('bufferView') == view for a in source['accessors'])
    src = glb.buffer_data(source, binary, view)
    if args.check:
        result = verified_input(TARGET).read_bytes()
    else:
        with Image.open(io.BytesIO(src)) as original:
            assert original.mode == 'RGB' and original.size == (4096, 4096) and original.getexif().get(274, 1) == 1
            # Match the existing Ming Sha v003 phone texture settings.
            dst = io.BytesIO()
            original.resize((2048, 2048), Image.Resampling.LANCZOS).save(
                dst, format='JPEG', quality=92, subsampling=0, optimize=True)
        result = glb.repack(source, binary, {view: dst.getvalue()}, {})
    unchanged = verify(source, binary, view, result)
    assert len(result) < len(raw)
    info = {
        'source': record(SOURCE, raw), 'output': record(TARGET, result),
        'texture': {'from': [4096, 4096], 'to': [2048, 2048], 'format': 'RGB JPEG',
                    'resample': 'Lanczos', 'quality': 92, 'subsampling': '4:4:4'},
        'preserved': {'identicalNonImageBufferViews': unchanged, 'skins': len(source['skins']),
                      'clips': [clip['name'] for clip in source['animations']]},
    }
    if args.check:
        saved = json.loads(verified_input(MANIFEST).read_text(encoding='utf-8'))
        assert saved.pop('generator')
        assert saved == info
    else:
        info['generator'] = 'scripts/prepare-linche-mobile-v001.py, Pillow ' + PILLOW_VERSION
        for file in (TARGET, MANIFEST):
            file.parent.mkdir(exist_ok=True, parents=True)
        glb.write_new_or_identical(TARGET, result)
        glb.write_new_or_identical(MANIFEST, (json.dumps(info, ensure_ascii=False, indent=2) + '\n').encode())
    print(f'Lin Che {len(raw):,} -> {len(result):,} bytes. {unchanged} non-image blocks unchanged.')


if __name__ == '__main__':
    main()
