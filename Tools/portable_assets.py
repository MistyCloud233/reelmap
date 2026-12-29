"""Pinned files used by the standalone Eagle plugin. No runtime downloads."""
import hashlib
from pathlib import Path
import os
import shutil
import subprocess
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local' / 'Portable'
BASE = 'https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/'
ORT = 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/'
FILES = {
    'vision_model_quantized.onnx': (BASE+'onnx/vision_model_quantized.onnx', '5f2b401c1a4fc095702a5d45348e17ad46c4f87064085365b43c6e8eaa5c0070'),
    'text_model_quantized.onnx': (BASE+'onnx/text_model_quantized.onnx', '3a0603d3a00c05a80a6ded4743c16aaac7b1e62cdcc7e362e7ce418659b96400'),
    'tokenizer.json': (BASE+'tokenizer.json', 'cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322'),
    'tokenizer_config.json': (BASE+'tokenizer_config.json', '7c3a247599e741bceba1a3fe0285aea88d1044dc1fad2caa1e48cdd9fd25f630'),
    'LICENSE': (ORT+'LICENSE','2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c'),
    'ThirdPartyNotices.txt': (ORT+'ThirdPartyNotices.txt','143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3'),
}


def checksum(file):
    sha = hashlib.sha256()
    with file.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024*1024), b''):
            sha.update(chunk)
    return sha.hexdigest()


def verify(fetch=False):
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, (url, wanted) in FILES.items():
        path = CACHE / name
        if path.exists():
            if checksum(path) != wanted:
                raise ValueError('校验不通过，请移走该文件后重新获取 '+name)
        elif fetch:
            print('获取 '+name, flush=True)
            with tempfile.TemporaryDirectory(dir=CACHE) as temp:
                part = Path(temp) / name
                if shutil.which('curl'):
                    subprocess.run(['curl', '-fL', '--retry', '3', '--proto', '=https',
                                    '--proto-redir', '=https', '-o', str(part), url], check=True)
                else:
                    with urllib.request.urlopen(url,timeout=180) as response, part.open('wb') as dest:
                        shutil.copyfileobj(response, dest)
                if checksum(part) != wanted:
                    raise ValueError('下载校验不通过 '+name)
                os.replace(part, path)
        else:
            raise FileNotFoundError('缺少 '+name+'，请先运行 python3 Tools/portable_assets.py')
    print('模型和运行库许可校验通过。')


if __name__ == '__main__':
    verify(fetch=True)
