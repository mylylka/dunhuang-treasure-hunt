"""Resolve read-only --check inputs using the same sparse rule as world-paths.ts."""
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _git(*args):
    return subprocess.check_output(['git', '--literal-pathspecs', *args], cwd=ROOT).decode('utf-8')


def verified_input(path: Path) -> Path:
    name = path.relative_to(ROOT).as_posix()
    if not name.startswith(('public/assets/world/', 'art-source/world/')) or path.resolve() != path:
        raise ValueError(f'Unexpected asset path: {name}')
    if path.is_file():
        return path
    row = _git('ls-files', '-t', '-s', '-z', '--', name)
    match = re.fullmatch(r'S 100(?:644|755) ([0-9a-f]+) 0\t' + re.escape(name) + r'\x00', row)
    if not match:
        raise FileNotFoundError(f'Not an omitted asset of this checkout: {name}')
    public = os.getenv('DUNHUANG_SHARED_PUBLIC')
    if public and name.startswith('public/'):
        shared = Path(public).resolve() / name[len('public/'):]
    else:
        primary = Path(_git('rev-parse', '--path-format=absolute', '--git-common-dir').rstrip('\r\n')).parent
        shared = primary / name
    if (shared.resolve() != shared or not shared.is_file()
            or _git('hash-object', '--no-filters', '--', str(shared)).strip() != match[1]):
        raise ValueError(f'Shared asset does not match the index: {name}')
    return shared
