#!/usr/bin/env python3
"""Build both retrieval models from verified public weights. Requires Python 3.12 on arm64 macOS."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
WEIGHTS = ROOT / ".local" / "Weights"
OUTPUT = ROOT / ".local" / "Models"
REPOS = {
    "cn": ("OFA-Sys/chinese-clip-vit-base-patch16", "36e679e65c2a2fead755ae21162091293ad37834"),
    "sig": ("google/siglip2-base-patch16-256", "3f9f96cb90da5dbc758b01813f2f6f1aee24c1ab"),
}

def checksum(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def prepare(path, offline):
    for line in (HERE/"model-sha256.txt").read_text().splitlines():
        digest, name = line.split()
        key, basename = name.split("/")
        target = path/name
        if target.is_file():
            if checksum(target) != digest:
                raise RuntimeError("校验不通过，请检查文件 " + str(target))
            continue
        if offline:
            raise FileNotFoundError(str(target))
        target.parent.mkdir(exist_ok=True,parents=True)
        repo, revision = REPOS[key]
        url = f"https://huggingface.co/{repo}/resolve/{revision}/{basename}"
        part = target.with_name(basename+".part")
        cmd = ["curl","--proto","=https","--proto-redir","=https","--fail","--location",
               "--show-error","--retry","3","--connect-timeout","30","--max-time","3600"]
        if part.exists() and checksum(part) != digest:
            cmd += ["--continue-at","-"]
        if not part.exists() or checksum(part) != digest:
            subprocess.run(cmd+[url,"-o",str(part)],check=True)
        if checksum(part) != digest:
            raise RuntimeError("下载未完成或内容不符，请重新检查 " + str(part))
        part.rename(target)

def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,default=WEIGHTS)
    parser.add_argument("--output",type=Path,default=OUTPUT)
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--verify-only", action="store_true")
    options = parser.parse_args()
    cache, output = options.cache.resolve(), options.output.resolve()
    prepare(cache, options.offline)
    print("模型文件校验通过",flush=True)
    if options.verify_only:
        return
    if output.exists():
        raise FileExistsError(f"{output} 已存在。可用 --output 指定新的构建目录。")
    output.parent.mkdir(parents=True,exist_ok=True)
    os.environ.update(HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1",TOKENIZERS_PARALLELISM="false")
    import sentencepiece as sp
    from convert_coreml import convert
    with tempfile.TemporaryDirectory(dir=output.parent,suffix=".noindex") as stage:
        folder = Path(stage)
        final = folder/"Models"
        for key in ("cn","sig"):
            model = final if key=="cn" else final/"Context"
            model.mkdir()
            for kind in ("Vision","Text"):
                package = convert(cache/key,key,kind,folder)
                subprocess.run(["xcrun","coremlcompiler","compile",str(package),str(model)],check=True)
                if not (model/(package.stem+".mlmodelc")/"coremldata.bin").exists():
                    raise RuntimeError("Core ML 编译未产生有效结果")
                shutil.rmtree(package)
        shutil.copy2(cache/"cn/vocab.txt", final/"vocab.txt")
        sp.convert_to_flatbuffer(model_file=str(cache/"sig/tokenizer.model"),
                                 output_file=str(final/"Context/query.spm.fb"))
        if (final/"Context/query.spm.fb").stat().st_size < 1024:
            raise RuntimeError("分词模型转换失败")
        final.rename(output)
        print(output)

if __name__ == "__main__":
    run()
