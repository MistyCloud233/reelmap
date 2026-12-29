"""Build a deterministic, allowlisted, self-contained .eagleplugin package."""
from pathlib import Path
import argparse
import json
import shutil
import subprocess
import tempfile
import zipfile
from portable_assets import ROOT, CACHE, FILES, checksum, verify

PLUGIN = ROOT / 'Eagle'
MODULES = ROOT / 'node_modules'
OUT = ROOT / '交付'
FILES_UI = ('manifest.json index.html logo.png bridge.js pdf-support.js icons.js main.js player.js '
            'refine.js selection.js style.css search.css view.js vocabulary.js suggestions.js').split()
ENGINE = ('encoder.mjs indexer.cjs library.cjs model.cjs paint.cjs pdf-compat.js pdf-worker.mjs '
          'query.cjs service.cjs timing.cjs').split()


def entries(apple=False):
    files = {file: PLUGIN/file for file in FILES_UI}
    files.update({'engine/'+file: PLUGIN/'engine'/file for file in ENGINE})
    files['LICENSE'] = ROOT/'LICENSE'
    files['notices/Components.md'] = ROOT/'Docs'/'Components.md'
    for file in FILES:
        if file in ('ThirdPartyNotices.txt','LICENSE'):
            files['notices/onnxruntime-'+file] = CACHE/file
        else:
            files['runtime/models/'+file] = CACHE/file
    ort = MODULES/'onnxruntime-web'/'dist'
    for name in ('ort.wasm.bundle.min.mjs','ort-wasm-simd-threaded.wasm'):
        files['runtime/'+name] = ort/name
    tok = MODULES/'@huggingface'/'tokenizers'
    files['runtime/tokenizers.mjs'] = tok/'dist'/'tokenizers.mjs'
    files['notices/Apache-2.0.txt'] = tok/'LICENSE'
    mp4 = MODULES/'mp4box'
    files['notices/mp4box.txt'] = mp4/'LICENSE'
    for name in ('mp4box.all.cjs','styp-D7aw6jKG.cjs'):
        files['runtime/'+name] = mp4/'dist'/name
    pdf = MODULES/'pdfjs-dist'
    for name in ('pdf.min.mjs','pdf.worker.min.mjs'):
        files['runtime/'+name] = pdf/'legacy'/'build'/name
    files['notices/pdfjs.txt'] = pdf/'LICENSE'
    for source, target, formats in [('standard_fonts','fonts',{'.ttf','.pfb'}), ('cmaps','cmaps',{'.bcmap'})]:
        for item in (pdf/source).iterdir():
            if item.suffix in formats:
                files['runtime/'+target+'/'+item.name] = item
            if item.name.startswith('LICENSE'):
                files['notices/'+target+'-'+item.name+'.txt'] = item
    if apple:
        files['engine/apple/ReelmapEngine']=ROOT/'.local/Toolchain/ReelmapEngine'
        models=ROOT/'.local/Models'
        for name in ('Vision.mlmodelc','Tokens.mlmodelc','Context/Vision.mlmodelc','Context/Tokens.mlmodelc'):
            component=models/name
            if not (component/'coremldata.bin').is_file():
                raise ValueError('Missing model '+name)
            for f in component.rglob('*'):
                if f.is_file() and not f.name.startswith('.'):
                    files['engine/apple/Models/'+f.relative_to(models).as_posix()]=f
        for name in ('vocab.txt','Context/query.spm.fb'):
            files['engine/apple/Models/'+name]=models/name
        for name in ('ChineseCLIP.txt','FlatBuffers.txt','Models.md','SentencePiece.txt'):
            files['notices/apple/'+name]=ROOT/'Resources/Notices'/name
    return files


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apple",action="store_true",help="Embed the locally built Apple silicon engine")
    apple=parser.parse_args().apple
    verify()
    manifest=json.loads((PLUGIN/'manifest.json').read_text())
    package=json.loads((ROOT/'package.json').read_text())
    if manifest['version'] != package['version'] or manifest['name'] != 'Reelmap' or manifest['main']['url'] != 'index.html':
        raise ValueError('Check manifest')
    for dep, version in package['dependencies'].items():
        actual=json.loads((MODULES/dep/'package.json').read_text())['version']
        if actual != version:
            raise ValueError('Check npm ci for '+dep)
    files=entries(apple)
    for target, source in files.items():
        if source.is_symlink() or not source.is_file() or ROOT not in source.resolve().parents:
            raise ValueError('Unsafe or missing build input '+target)
        if PLUGIN in source.parents and source.suffix in {'.js','.mjs','.cjs'}:
            subprocess.run(['node','--check',str(source)],check=True)
    OUT.mkdir(exist_ok=True)
    result=OUT/('Reelmap-AppleSilicon.eagleplugin' if apple else 'Reelmap.eagleplugin')
    with tempfile.TemporaryDirectory(dir=OUT) as temp:
        path=Path(temp)/result.name
        with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_DEFLATED) as z:
            for name,source in sorted(files.items()):
                entry=zipfile.ZipInfo(name,(2026,1,1,0,0,0))
                entry.compress_type=zipfile.ZIP_DEFLATED
                entry.create_system=3
                entry.external_attr=(0o100755 if name=='engine/apple/ReelmapEngine' else 0o100644) << 16
                if name.startswith('engine/apple/Models/') and source.stat().st_size>8000000:
                    entry.compress_type=zipfile.ZIP_STORED
                if name=='manifest.json' and apple:
                    data=dict(manifest,platform='mac',arch='arm')
                    z.writestr(entry,json.dumps(data,ensure_ascii=False,indent=2).encode('utf8'))
                    continue
                with z.open(entry,'w') as output,source.open('rb') as data:
                    shutil.copyfileobj(data,output,1024*1024)
        with zipfile.ZipFile(path) as z:
            if z.testzip() or set(z.namelist()) != set(files):
                raise ValueError('Package integrity check failed')
        path.replace(result)
    value=checksum(result)+'  '+result.name+'\n'
    (OUT/('SHA256-AppleSilicon.txt' if apple else 'SHA256SUMS.txt')).write_bytes(value.encode())
    print(result, result.stat().st_size, 'bytes', len(files), 'files')
    print(value.strip())


if __name__ == '__main__':
    main()
