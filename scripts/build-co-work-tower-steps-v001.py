"""Extract only the two exterior stone meshes from the existing v011 entrance."""
import hashlib
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORLD = ROOT / 'public/assets/world'
SOURCE = WORLD / 'mogao/v011/entry.glb'
OUTPUT = WORLD / 'mogao-exterior/v001/steps.glb'
MANIFEST = ROOT / 'art-source/world/mogao-exterior/v001/manifest.json'
NAMES = ['central-ceremonial-stairs-v011', 'raised-plinth']


def exterior(data):
    magic, version, size, length, kind = struct.unpack_from('<4sIII4s', data)
    assert (magic, version, size, kind) == (b'glTF', 2, len(data), b'JSON')
    source = json.loads(data[20:20 + length])
    binary = memoryview(data)[28 + length:]
    nodes = [node.copy() for node in source['nodes'] if node['name'] in NAMES]
    assert [node['name'] for node in nodes] == NAMES
    assert source['materials'][0]['name'] == 'stone-steps'
    model = dict(asset={'version': '2.0'}, scene=0, scenes=[{'nodes': [0, 1]}], nodes=nodes,
                 materials=[source['materials'][0]], meshes=[], accessors=[], bufferViews=[])
    packed = bytearray()

    def copy_accessor(index):
        accessor = source['accessors'][index].copy()
        view = source['bufferViews'][accessor['bufferView']].copy()
        assert view['buffer'] == 0 and 'sparse' not in accessor
        start = view.get('byteOffset', 0)
        end = start + view['byteLength']
        assert end <= len(binary)
        view['byteOffset'] = len(packed)
        packed.extend(binary[start:end])
        packed.extend(bytes(-len(packed) % 4))
        accessor['bufferView'] = len(model['bufferViews'])
        model['bufferViews'].append(view)
        model['accessors'].append(accessor)
        return len(model['accessors']) - 1

    for node in nodes:
        assert 'children' not in node
        mesh = source['meshes'][node['mesh']]
        for geometry in mesh['primitives']:
            assert geometry['material'] == 0 and 'targets' not in geometry
            geometry['attributes'] = {k: copy_accessor(v) for k, v in geometry['attributes'].items()}
            geometry['indices'] = copy_accessor(geometry['indices'])
        node['mesh'] = len(model['meshes'])
        model['meshes'].append(mesh)
    model['buffers'] = [{'byteLength': len(packed)}]
    header = json.dumps(model, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(header) + len(packed), len(header), b'JSON')
            + header + struct.pack('<I4s', len(packed), b'BIN\0') + packed)


def preserve(path, data):
    if path.exists() or '--check' in sys.argv:
        assert path.read_bytes() == data, path
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('xb') as file:
            file.write(data)


def record(path):
    data = path.read_bytes()
    return {'path': path.relative_to(ROOT).as_posix(), 'bytes': len(data),
            'sha256': hashlib.sha256(data).hexdigest()}


if __name__ == '__main__':
    preserve(OUTPUT, exterior(SOURCE.read_bytes()))
    manifest = {'version': 1, 'recipe': Path(__file__).name, 'nodes': NAMES,
                'source': record(SOURCE), 'exterior': record(OUTPUT),
                'tower': record(WORLD / 'world-light/v001/tower.glb')}
    preserve(MANIFEST, (json.dumps(manifest, indent=2) + '\n').encode())
    print('Verified exterior steps and plinth:', OUTPUT.stat().st_size, 'bytes')
