"""Prepare local, pinned Windows dependencies. No server or ledger is touched."""
from pathlib import Path
import argparse
import hashlib
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parent
NAME = 'sherpa-onnx-paraformer-zh-small-2024-03-09'
URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/' + NAME + '.tar.bz2'
EXPECTED = 'da92b3db5218c5be53aad53e57d1b6e63e7fc98a0e054fbdd6dbe18e9c6b1450'
FILES = {
    'model.int8.onnx': '3ef6c19369b912f7caf3cef8e545c5ccd1a33d9d7ec792a46668dc41c4b229ec',
    'tokens.txt': '4b2d964e18b9cf139b473003b6698fb2ed9a2a5ec55b93daa677b28f578897aa',
    'README.md': 'd6ae99ac487417428a0685f518a52395580d3d204da76b566a5eb20744d14a8d',
}
MODEL = ROOT / 'model'
VENDOR = ROOT / 'vendor'


def check(path, expected):
    with path.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    if actual != expected:
        raise ValueError(f'{path.name} SHA-256 不符，停止安装。实测 {actual}')


def prepare_model(work, archive):
    for name, digest in FILES.items():
        if (MODEL/name).exists():
            check(MODEL/name, digest)
    if not archive and all((MODEL/name).is_file() for name in FILES):
        print('模型文件已核验。')
        return
    if not archive:
        archive = work / 'download.tar.bz2'
        print('从 GitHub 下载本地识别模型，约 78 MB…', flush=True)
        with urllib.request.urlopen(URL, timeout=90) as response, archive.open('xb') as output:
            shutil.copyfileobj(response, output)
    check(archive, EXPECTED)
    with tarfile.open(archive, 'r:bz2') as package:
        for entry in package:
            base = entry.name.rsplit('/', 1)[-1]
            if base in FILES and entry.name == NAME + '/' + base and entry.isfile():
                dest = work / base
                with package.extractfile(entry) as src, dest.open('xb') as output:
                    shutil.copyfileobj(src, output)
                check(dest, FILES[base])
    for name, digest in FILES.items():
        check(work/name, digest)
    MODEL.mkdir(exist_ok=True)
    for name in FILES:
        if not (MODEL/name).exists():
            (work/name).rename(MODEL/name)
    print('压缩包、权重、词表和来源说明均已核验。')


def probe(path, model=False):
    code = ('import sys; sys.path.insert(0,sys.argv[1]); import numpy,sherpa_onnx; '
            'from importlib.metadata import version; '
            'assert (numpy.__version__,version("sherpa-onnx"),version("sherpa-onnx-core"))'
            '==("2.3.5","2.0.4","2.0.4")')
    if model:
        code += ('; sherpa_onnx.OfflineRecognizer.from_paraformer('
                 '"model/model.int8.onnx","model/tokens.txt",num_threads=2)')
    return subprocess.run([sys.executable, '-I', '-B', '-c', code, str(path)], cwd=ROOT,
                          capture_output=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--archive', type=Path, help='已下载的原始 .tar.bz2 文件')
    parser.add_argument('--wheels', type=Path, help='离线 wheel 文件目录')
    args = parser.parse_args()
    if os.name != 'nt' or platform.machine().lower() not in ('amd64','x86_64') or sys.version_info[:2] != (3,12) or sys.maxsize < 2**32:
        raise RuntimeError('请使用 Windows x64 上的 64 位 CPython 3.12 和 pip。')
    with tempfile.TemporaryDirectory(dir=ROOT, prefix='.setup-') as temp:
        work = Path(temp)
        prepare_model(work, args.archive)
        if probe(VENDOR).returncode:
            if VENDOR.exists() and any(VENDOR.iterdir()):
                raise RuntimeError('现有 vendor 不匹配。请保留原目录，在一份新的源码副本中重新安装。')
            target = work / 'vendor'
            lock = ROOT / 'requirements.txt'
            has_numpy = subprocess.run([sys.executable, '-I', '-B', '-c',
                'import numpy; assert numpy.__version__ == "2.3.5"'], capture_output=True)
            if not has_numpy.returncode:
                print('系统已安装并可加载 NumPy 2.3.5，沿用现有版本。')
                lines = lock.read_text(encoding='utf8').splitlines()
                lock = work / 'sherpa.txt'
                lock.write_text(''.join(x + '\n' for x in lines if x.startswith('sherpa-')), encoding='utf8')
            command = [sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check',
                       '--only-binary=:all:', '--require-hashes', '--no-compile',
                       '--target', str(target), '-r', str(lock)]
            if args.wheels:
                command.extend(['--no-index', '--find-links', str(args.wheels)])
            subprocess.run(command, check=True)
            result = probe(target, True)
            if result.returncode:
                raise RuntimeError(result.stderr.decode('utf8', errors='replace'))
            if VENDOR.exists():
                VENDOR.rmdir()  # empty directories only
            target.rename(VENDOR)
        result = probe(VENDOR, True)
        if result.returncode:
            raise RuntimeError(result.stderr.decode('utf8', errors='replace'))
    print('本机 CPU 模型加载通过，可双击启动.cmd。')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('安装失败。', error, file=sys.stderr)
        sys.exit(1)
