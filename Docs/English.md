# Reelmap for Eagle

Search a local Eagle library by describing an image or pasting an example. Results can point to a still image, a frame inside a video, or a page of a PDF. The interface is currently in Simplified Chinese. English descriptions and English design terms are supported.

[Download Reelmap.eagleplugin](https://github.com/MistyCloud233/reelmap/releases/latest/download/Reelmap.eagleplugin)　[Releases and SHA-256](https://github.com/MistyCloud233/reelmap/releases/latest)　[中文说明](../README.md)

## Quick start

1. Open a library in Eagle 4. Double-click the downloaded plugin, then launch Reelmap from Eagle’s Plugins menu.
2. Select **建立索引** to build a local visual index. You can pause and resume. The text search works while the images are being indexed.
3. In **画面**, enter “Swiss poster with a black grid” or paste an image. **找相似** finds similar results by content, composition or color. **回到 Eagle** opens the original item in Eagle.
4. Select the funnel icon above the results to combine folder, tag, extension, aspect ratio, duration, import date, rating, source website, annotation and dominant color. Click the dimensions under an item title for shortcuts to its metadata.

![Visual search with an example poster](Images/Design.png)

**片段** finds two visual states in chronological order in the same video. Try “red poster” followed by “blue poster”. You can loop the match, adjust individual frames, split a range into a storyboard and export PNGs with Markdown credits. Visual search returns up to 180 candidates. The built-in engine samples up to 96 frames per video and can miss brief shots.

**文字** searches metadata, including text in video comments. A matching timed comment opens at its timestamp. The star next to a preview changes the rating of the original Eagle item. The **在 Eagle 标注此刻** command saves a comment to the video after confirmation and requires [Eagle 4.0 build 22 or later](https://developer.eagle.cool/plugin-api/api/item). These are the two actions that edit the library.

Press **B** to select the current image, video frame or storyboard. The **已选** button appears after the first selection. Use it to rearrange, copy a contact sheet or export the selection. Export before closing the plugin. Selections are temporary.

## Requirements and privacy

The plugin includes a quantized SigLIP 2 model and runs locally with no account or API key. The download is about 251 MiB. The release was tested on an Apple silicon Mac. Windows is supported by the package manifest but has not been tested on a physical Windows host. Video support depends on the codecs available in Eagle. For some unsupported images, Reelmap can use Eagle’s preview and labels it accordingly. Encrypted or copy-restricted PDFs may be unavailable.

Click the search field to view recent searches and recommendations drawn from common tags, titles and sampled visual features. History is scoped to the current library. Remove one entry with its close button or clear the current mode with **清空**. The circled question mark in the bottom left opens index details and keyboard shortcuts. The preview menu offers **复制路径** for the original path and **复制文件** for the original file. Drag the separator above the metadata pane to resize it.

The plugin reads the current library on disk, skips deleted items and protected folders, and caches embeddings and thumbnails locally. Close Reelmap before removing its cache under `~/Library/Caches/Reelmap/SigLIP2-224-v1` or `%LOCALAPPDATA%\Reelmap\SigLIP2-224-v1`. This resets visual indexing. Library data remains in Eagle. Clicking a design history citation or the author’s name in Help opens the reference or [GitHub profile](https://github.com/MistyCloud233) in your browser. Check exported images and credits before sharing them.

[Report a problem](https://github.com/MistyCloud233/reelmap/issues) with your OS, Eagle build, plugin version, file format and steps to reproduce. Please omit private files, links and paths.

[Build instructions](Build.md)　[Dependencies](Components.md)　[MIT license](../LICENSE)
