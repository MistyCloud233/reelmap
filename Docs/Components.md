# Reelmap 运行组件

Reelmap 的源代码按 MIT 许可发布。安装包中的第三方模型、程序和字体保留各自的许可。构建脚本在打包前核对模型和分词文件的 SHA-256。

## Eagle 插件

插件使用 [Google SigLIP 2 Base Patch16 224](https://huggingface.co/google/siglip2-base-patch16-224) 的 [ONNX Community 量化模型](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad)。插件按原样分发图像编码器、文字编码器和两个分词文件。模型采用 Apache License 2.0。

[Hugging Face Tokenizers](https://github.com/huggingface/tokenizers.js) 0.3.0 处理文本，遵循 Apache License 2.0，许可全文见安装包 notices/Apache-2.0.txt。

[ONNX Runtime Web](https://github.com/microsoft/onnxruntime/tree/v1.31.1) 1.31.1 由 Microsoft 提供。插件包含其 WebAssembly 运行时和 JavaScript 模块，在本机后台线程计算特征。MIT 许可和第三方声明见 notices/onnxruntime-LICENSE 及 notices/onnxruntime-ThirdPartyNotices.txt。

[MP4Box.js](https://github.com/gpac/mp4box.js) 2.6.0 读取 MP4 容器的帧时间。BSD 三条款许可见 notices/mp4box.txt。视频由 Eagle 内置的浏览器解码。

[PDF.js](https://github.com/mozilla/pdf.js) 6.5.438 负责按页读取 PDF。包中包含 Adobe 字符映射和标准字体。相应许可文件在 notices 目录下，名称以 pdfjs、cmaps 和 fonts 开头。

## Apple 芯片本机构建

从源码构建的增强版可在插件内运行 Core ML。模型来源和转换方法见 [模型许可说明](https://github.com/MistyCloud233/reelmap/blob/main/Resources/Notices/Models.md)。本机构建将许可文件放在 notices/apple 下。通用安装包不含 Core ML 权重、FFmpeg 或平台专用可执行文件。
