# 构建和验证 Reelmap

使用插件只需[下载发行包](https://github.com/MistyCloud233/reelmap/releases/latest/download/Reelmap.eagleplugin)。以下步骤供需要检查或修改源码的人使用。

## 独立插件

在仓库根目录操作。建议使用 Node.js 24 或更新版本、npm 和 Python 3.11 或更新版本。构建机要能访问 npm、Hugging Face 和 GitHub。可用的 curl 会用于下载。命令按 macOS 或 Linux 的写法提供。

```sh
npm ci --ignore-scripts --omit=optional
npm test
npm run models
npm run package
cd 交付
shasum -a 256 --check SHA256SUMS.txt
```

`npm run models` 将固定版本的权重、分词文件及运行库许可保存到 `.local/Portable`。脚本逐个核对 SHA-256。已有资源通过校验后可离线打包。Windows 上可在装有 Python 的环境中分别用 `py -3 Tools/portable_assets.py` 和 `py -3 Tools/package-plugin.py` 代替后两条 npm 命令。

`Tools/package-plugin.py` 只从清单列出的路径读取运行文件，检查 manifest、依赖版本、JavaScript 语法及压缩包完整性。生成的 `交付/Reelmap.eagleplugin` 可以直接安装。单独载入源码目录 `Eagle/` 会缺少运行库和模型。调试时请先解压构建好的安装包，再用 Eagle 载入该目录的 manifest。

## 测试

`npm test` 可在没有 Eagle 和模型的环境中运行。它验证设计词表、排序、视频时序、标注定位、目录保护、缓存隔离和导出边界。

要验证安装包，测试程序使用已解压的插件、独立的 Electron 可执行文件及带 libx264 的 FFmpeg。测试会生成一组几何海报、一个短视频、一份两页 PDF 和模拟 Eagle 资源库。程序在单独的用户目录里运行，通过模拟的 Eagle API 检查索引暂停与恢复、真实模型推理、视频时间、分镜、导出和外部网络请求。只用本地受信任的构建文件运行此测试。示例中的 `electron` 指装在测试环境中的程序。

```sh
scratch="$(mktemp -d)"
mkdir -p "$scratch/Unpacked.noindex" "$scratch/Test.noindex/home"
unzip -q 交付/Reelmap.eagleplugin -d "$scratch/Unpacked.noindex"
REELMAP_UNPACKED="$scratch/Unpacked.noindex" \
REELMAP_REPORT="$scratch/Test.noindex" \
HOME="$scratch/Test.noindex/home" \
electron Tests/Portable/Electron.cjs
```

1.1.1 的独立测试使用 Electron 22.3.7 以匹配验收时 Eagle 的浏览器版本。测试输出的 PNG 和临时资源库位于 `$scratch/Test.noindex`。在真实 Eagle 中验收时，建议另建测试资源库，在测试素材上核对星级、清除评分、带时间的标注以及从 Eagle 返回 Reelmap 后的显示。

## 缓存和兼容性

内置索引按资源库路径隔离。macOS 缓存位于 `~/Library/Caches/Reelmap/SigLIP2-224-v1`，Windows 缓存位于 `%LOCALAPPDATA%\Reelmap\SigLIP2-224-v1`。缓存包括本机特征和部分画面缩略图。关闭插件后，移走这个目录可重建所有库的内置索引。请勿把 Eagle 资源库、用户索引或真实导出样例提交到仓库。

插件从 Eagle 提供的当前资源库路径读取目录与 metadata.json，使用 Eagle 插件 API 读取当前选择、定位原件、更新评分和添加视频标注。Eagle 的磁盘格式变动可能影响扫描结果。更换库或修改素材后，请重新打开插件或更新索引。

图片和视频解码依赖 Eagle 内置浏览器及系统。无法读取部分 HEIC、TIFF 等原图时，插件可能使用 Eagle 预览图，显示「复制预览图」。无法获得精确帧时间时，播放器会提示按估算间隔步进。内置引擎跳过需要密码、限制复制、超过 384 MiB 或超过 10,000 页的 PDF。PDF 以渲染后的页面参与画面检索，「文字」查询匹配的是素材信息。插件不执行 OCR。

最近 24 条文字查询按资源库区分，保存在插件的本机存储中。点搜索框可以删除单条记录，或清空当前模式的历史。推荐参考标题、标签和原有索引。模型最多从 2,048 份原件中各取一个样本，与一组候选主题比较，结果只在内存中使用。检索无需外部服务。点击设计史资料或帮助窗口中的作者署名时，插件通过 Eagle 调用系统浏览器，打开对应资料或 GitHub 个人主页。

## 在 Apple 芯片 Mac 上构建带 Core ML 的插件

这条可选构建路径仍然只生成 Eagle 插件。通用发行包使用上面的内置引擎。增强构建适合希望复用早期索引或自己编译 Core ML 检索组件的开发者，需要 macOS 15 或更新版本、Apple 芯片、完整 Xcode、Python 3.12 和 curl。先执行上面的 npm 步骤，再准备 [Chinese-CLIP 和 SigLIP 2 的 Core ML 模型](../Resources/Notices/Models.md)。

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r Tools/requirements.txt
bash Tools/prepare-native.sh
python3 Tools/prepare-models.py
bash Tools/build-apple.sh
```

原始权重存放在 `.local/Weights`。如需复核下载内容，可运行 `python3 Tools/prepare-models.py --offline --verify-only`。默认转换目标是 `.local/Models`。转换工具拒绝覆盖已经存在的模型目录。脚本生成 `交付/Reelmap-AppleSilicon.eagleplugin`。其中的本机检索程序使用本机临时签名，仅随插件启动，通过标准输入和输出与插件通信，插件关闭时退出。使用 macOS 内置的离线翻译时只调用已安装的语言包。原生组件不可用时插件会尝试使用内置引擎。

增强版索引位于 `~/Library/Application Support/Reelmap/Indexes`。若已有本机索引只关联当前库，插件会继续使用原目录，避免重复识别。当前选中的画面只保留在内存中。

`bash Tools/test.sh "$PWD/.local/Models" "/absolute/path/to/test.library"` 会在临时目录中复制测试用的短视频及两张 JPG，检查索引、搜索、帧时间和导出。测试库需要至少两张 JPG 和一段时长在 5 到 16 秒之间的视频。`Tools/plugin-test.sh` 是面向已有本机索引的集成测试，依赖测试库的内容与规模。运行它需要 Playwright、Chrome、环境变量 `REELMAP_LIBRARY` 和一个以 .noindex 结尾的绝对路径作为输出目录。测试截图可能包含本机素材，请只在本机查看。
