"""Restore the nine approved models without overwriting an existing version."""
import argparse
import hashlib
import json
import struct
import zipfile
from pathlib import Path

from asset_intake import AssetIntake, digest, publish_file, regular_file, staged_path
from verified_world_asset import verified_input

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'art-source/world/models/music-venue/v001/source-manifest.json'
WORLD = ROOT / 'public/assets/world'


def location(item):
    path = ROOT / item['path']
    if not path.resolve().is_relative_to(WORLD) or path.resolve() != path or path.suffix != '.glb':
        raise ValueError(f'Invalid runtime path: {path}')
    return path


def verify_file(item, *, check=False):
    path = location(item)
    if check:
        path = verified_input(path)
    if not regular_file(path) or path.stat().st_size != item['bytes'] or digest(path) != item['sha256']:
        raise ValueError(f'Missing or changed model: {path}')


def verify_archive(path, manifest):
    items = manifest['files']
    with zipfile.ZipFile(path) as bundle:
        if sorted(bundle.namelist()) != sorted(item['member'] for item in items):
            raise ValueError('Unexpected model archive entries')
        for item in items:
            info = bundle.getinfo(item['member'])
            if info.file_size != item['bytes']:
                raise ValueError(f'Unexpected length for {info.filename}')
            data = bundle.read(info)
            if (data[:12] != struct.pack('<4sII', b'glTF', 2, len(data))
                    or hashlib.sha256(data).hexdigest() != item['sha256']):
                raise ValueError(f'Unexpected GLB content: {info.filename}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--archive', type=Path, help='Previously approved local ZIP for first-time intake')
    mode.add_argument('--check', action='store_true', help='Only check both generations of game files')
    args = parser.parse_args()
    manifest_path = verified_input(MANIFEST) if args.check else MANIFEST
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    items = manifest['files']
    if len({location(item) for item in items}) != len(items) or len(items) != 9:
        raise ValueError('Expected nine distinct game models')
    for item in items:
        verify_file(item['previous'], check=args.check)
        if location(item).exists() or args.check:
            verify_file(item, check=args.check)
    if not args.check:
        intake = AssetIntake(ROOT)
        with intake.transaction():
            source = intake.original(manifest['originalPath'], expected=manifest['originalSha256'],
                                     local=args.archive, validate=lambda file: verify_archive(file, manifest))
            with zipfile.ZipFile(source.path) as bundle:
                for item in items:
                    path = location(item)
                    if not path.exists():
                        with staged_path(path.parent) as staged:
                            staged.write_bytes(bundle.read(item['member']))
                            if digest(staged) != item['sha256']:
                                raise ValueError(f'Content changed during import: {path}')
                            staged.chmod(0o644)
                            publish_file(staged, path, item['sha256'])
                    verify_file(item)
    before = sum(item['previous']['bytes'] for item in items)
    after = sum(item['bytes'] for item in items)
    print(f'{len(items)} verified pairs, {before:,} -> {after:,} bytes ({after / before:.2%} remaining)')


if __name__ == '__main__':
    main()
