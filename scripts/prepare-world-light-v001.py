"""Verify or restore approved lightweight world assets without overwriting either generation."""
import argparse
import json
import shutil
import struct
from pathlib import Path

from asset_intake import AssetIntake, VAULT_PREFIX, digest, publish_file, regular_file, staged_path
from verified_world_asset import verified_input

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'art-source/world/models/world-light/v001/source-manifest.json'
MAPPING = ROOT / 'src/content/world/world-light-v001.json'
WORLD = ROOT / 'public/assets/world'
DESTINATION = WORLD / 'world-light/v001'


def location(item, parent):
    path = ROOT / item['path']
    if path.resolve() != path or not path.is_relative_to(parent) or path.suffix not in {'.glb', '.png', '.webp'}:
        raise ValueError(f'Unexpected world asset path: {path}')
    return path


def verify(path, item):
    if not regular_file(path) or path.stat().st_size != item['bytes'] or digest(path) != item['sha256']:
        raise ValueError(f'Asset does not match the approved version: {path}')
    with path.open('rb') as f:
        header = f.read(12)
    suffix = Path(item['path']).suffix
    if suffix == '.glb' and header != struct.pack('<4sII', b'glTF', 2, item['bytes']):
        raise ValueError(f'Invalid GLB: {path}')
    if suffix == '.webp' and header != struct.pack('<4sI4s', b'RIFF', item['bytes'] - 8, b'WEBP'):
        raise ValueError(f'Invalid WebP: {path}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='Verify both generations without needing the asset library')
    mode.add_argument('--from-runtime', action='store_true', help='Reimport verified runtime files into the asset library')
    args = parser.parse_args()
    manifest_path = verified_input(MANIFEST) if args.check else MANIFEST
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    files = manifest['files']
    mapping = json.loads(MAPPING.read_text(encoding='utf-8'))
    if len(files) != 21 or len(mapping) != 21 or len(set(mapping.values())) != 21:
        raise ValueError('Expected 21 distinct pairs')
    expected = {}
    for item in files:
        previous = item['previous']
        old = location(previous, WORLD)
        path = location(item, DESTINATION)
        expected[old.relative_to(WORLD).as_posix()] = path.relative_to(WORLD).as_posix()
        if (item['originalPath'] != VAULT_PREFIX + item['sha256'] or item['originalSha256'] != item['sha256']
                or item['bytes'] * 4 > previous['bytes']):
            raise ValueError(f'Unexpected source or size: {path}')
        verify(verified_input(old) if args.check else old, previous)
        if args.check or args.from_runtime or path.exists():
            verify(verified_input(path) if args.check else path, item)
    if mapping != expected:
        raise ValueError('Runtime lookup differs from the approved asset manifest')
    if not args.check:
        intake = AssetIntake(ROOT)
        with intake.transaction():
            for item in files:
                path = location(item, DESTINATION)
                source = intake.original(item['originalPath'], expected=item['sha256'],
                                         local=path if args.from_runtime else None,
                                         validate=lambda file: verify(file, item))
                if not path.exists():
                    with staged_path(path.parent) as staged:
                        shutil.copyfile(source.path, staged)
                        verify(staged, item)
                        staged.chmod(0o644)
                        publish_file(staged, path, item['sha256'])
                verify(path, item)
    before = sum(f['previous']['bytes'] for f in files)
    after = sum(f['bytes'] for f in files)
    print(f'{len(files)} verified pairs, {before:,} -> {after:,} bytes ({after / before:.2%} remaining)')


if __name__ == '__main__':
    main()
