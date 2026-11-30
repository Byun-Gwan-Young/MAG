"""C-19-15 (DM-128 ①) : the one place that puts engine/ on the module search path, and the check that it worked.

  python engine/install_path.py              install : copy engine/mag-engine.pth into this interpreter's
                                             site-packages (once per venv : the PM's and teammates' venv, CI, the
                                             server's /opt/guardrail/venv)
  python -I engine/install_path.py check     from the repository root (on the server : the release folder) : import
                                             every moved module there is in ./engine/ and require that its __file__
                                             is in ./engine/ ; exit 1 otherwise

The .pth line adds <current folder>/engine/ at start-up, only when that folder holds the engine. So every command runs
from the repository root, and the server units already run from their slot folder (WorkingDirectory) ; an older release
without engine/ is left alone (rollback). Run check with -I : the script's own folder (engine/) is then not put first
on the path, so the check sees what any other program sees. The moved modules are the ones in
docs/criteria/path-moves-c19-15.json. Offline ; imports only.
"""
import importlib
import json
from pathlib import Path
import shutil
import sys
import sysconfig

PTH = 'mag-engine.pth'
PATH_MOVES = 'docs/criteria/path-moves-c19-15.json'


def install():
    target = Path(sysconfig.get_path('purelib')) / PTH
    shutil.copyfile(Path(__file__).resolve().with_name(PTH), target)
    target.chmod(0o644)
    return target


def moved_modules(root):
    moves = json.loads((Path(root) / PATH_MOVES).read_text(encoding='utf-8'))['moves']
    return sorted(Path(entry['path']).stem for entry in moves.values() if entry['path'].endswith('.py'))


def check(root=None, present_only=True):
    """(modules checked, problems). present_only : skip a moved module whose file is not in this folder (the server
    bundle carries the modules the server imports, not the runner's)."""
    root = Path(root or Path.cwd()).resolve()
    engine = root / 'engine'
    checked, problems = [], []
    for name in moved_modules(root):
        if not (engine / f'{name}.py').is_file():
            if not present_only:
                problems.append(f'{name}: engine/{name}.py is missing')
            continue
        try:
            module = importlib.import_module(name)
        except Exception as error:  # noqa: BLE001 — any import failure is a finding
            problems.append(f'{name}: import failed ({type(error).__name__}: {error})')
            continue
        where = getattr(module, '__file__', None)
        if where is None or Path(where).resolve().parent != engine:
            problems.append(f'{name}: imported from {where}, not from {engine}')
        checked.append(name)
    if not checked and not problems:
        problems.append(f'no moved module found in {engine}')
    return checked, problems


def main(argv):
    if argv[1:] == []:
        print(f'installed : {install()}')
        return 0
    if argv[1:] == ['check']:
        checked, problems = check()
        for problem in problems:
            print('problem : ' + problem, file=sys.stderr)
        print(json.dumps({'ok': not problems, 'checked': len(checked), 'problems': len(problems)}))
        return 1 if problems else 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
