# Reelmap 使用的开源组件

Chinese-CLIP ViT-B/16 由 OFA-Sys 发布。原模型见 [模型仓库](https://huggingface.co/OFA-Sys/chinese-clip-vit-base-patch16/tree/36e679e65c2a2fead755ae21162091293ad37834)。Reelmap 把图像和文字编码器分开转换为 Core ML 模型，调整了注意力遮罩的数值范围。项目许可保存在 ChineseCLIP.txt。

SigLIP 2 Base Patch16 256 和对应分词模型由 Google 发布。[模型仓库](https://huggingface.co/google/siglip2-base-patch16-256/tree/3f9f96cb90da5dbc758b01813f2f6f1aee24c1ab) 使用 Apache License 2.0。Reelmap 将编码器转换为半精度的 Core ML 模型，并将分词器转换为 SentencePiece Lite 格式。

分词组件包含 [SentencePiece](https://github.com/google/sentencepiece/tree/v0.2.3) 和 [FlatBuffers](https://github.com/google/flatbuffers/tree/v25.12.19-2026-02-06-03fffb2) 的代码。Apache License 2.0 全文保存在 SentencePiece.txt 和 FlatBuffers.txt。

Reelmap 是独立开发的 Eagle 插件。在遇到 QuickTime 不能播放的部分 HEVC 视频时，Reelmap 会尝试使用 Mac 上已有的 FFmpeg 创建本机播放副本。安装包不包含 FFmpeg。
