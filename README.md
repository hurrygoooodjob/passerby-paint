# 路人画布 · Passerby Paint

将照片里已分割的路人转换为局部主色色块，并叠加轻微手绘肌理。原生 JavaScript + Canvas 2D，图片在浏览器本地处理，不上传到服务器。

**在线使用：[打开路人画布](https://hurrygoooodjob.github.io/passerby-paint/)**

## 使用方法

1. 导入原图，再导入对应的路人 mask（白色处理、黑色保留）。
2. 在「处理范围」检查选区；需要时可补画、擦除并撤销。
3. 点击「生成手绘色块」，切换原图、效果、纯色底或前后对比。
4. 「饱和度增强」默认 +22%，可在 0% 到 +100% 之间调节。设为 0% 可查看增强前的取色。调好颜色或笔触后，再次点击「生成手绘色块」。
5. 点击「导出 PNG」保存结果，也可以导出修补后的 mask。

无需安装、API Key 或模型下载。网页加载后，图片编辑和导出不需要联网。没有自带照片，使用时请准备自己的原图和 mask。刷新页面前请导出需要保留的结果。

工具消费已有的路人 mask，不包含自动分割。原图与 mask 应具有相同方向、裁切和宽高比；同宽高比的 mask 可对齐至当前处理尺寸。界面处理最长边为 3200 像素，大图会提示缩小；分析网格最长边为 720 像素。

## 效果原理

mask 内保边双边平滑 → Lab K-means 主色聚类 → 近色合并、标签多数滤波与小连通色区合并 → 各相连色块独立取样，恢复具有连续面积的局部颜色 → 沿原色相增强彩度 → 固定种子纸纹与纤维 → 不透明局部合成。

mask 外复制解码后的原图像素。肌理独立生成，不重新叠加原照片的五官或布料高频纹理。默认参数为 `colors:5, simplify:75, saturation:22, texture:22, edge:20, seed:19`。

`saturation` 表示增加饱和度的强度，范围为 0 到 100。肤色和衣色取自原照片在当前光照下的颜色。每个相连色块在原图分析网格上选择接近通道中位数的实际色样。然后在 Lab 空间保持明度与色相，按设置提高彩度。遇到 sRGB 色域边界时，增强量会自动缩小。接近灰、白、黑的区域会抑制增强幅度。

## 已知限制

- mask 过选的背景也会被处理，遗漏区域不会自动补齐。
- 当前按颜色分区，没有人体部位语义。头发高光、衣服大块反光或阴影可能成为额外色块。
- 基础分色数控制每个 mask 连通区域初始调色板的大小。不同位置按各自的原图取色，输出纯色的总数可能超过此设置。
- 处理区完全覆盖原像素，但外轮廓、服饰主色和场景仍保留；不作完整匿名化保证。
- 当前运行在浏览器主线程，低内存设备和超大图片可能较慢。已验证桌面 Chrome 与窄屏布局，其他浏览器和手机真机应独立验收。

## 本地运行与维护

直接用浏览器打开 `index.html`。也可在本目录运行：

```sh
python3 -m http.server 8919 --bind 127.0.0.1
```

随后访问 `http://127.0.0.1:8919`。这是纯静态网站，不需要安装运行时依赖或构建。

| 文件 | 用途 |
|---|---|
| `engine.js` | 独立效果引擎，浏览器全局 `PasserbyEngine`，兼容 Node CommonJS |
| `app.js` | 文件导入、参数、画布、mask 画笔、撤销、PNG 导出 |
| `index.html` / `style.css` | 响应式界面 |
| `samples.js` | 可选样例配置，公开版为空 |
| `.nojekyll` | GitHub Pages 直接发布静态文件 |

语法检查：`npm run check`，无需先执行 `npm install`。发布使用 GitHub Pages 的 `main` 分支根目录；提交静态源文件后等待 Pages 部署。

维护时至少验证：空态导入、mask 比例错误提示、参数更新、前后对比、画笔撤销、PNG 导出读回，以及 mask 外像素保持不变。

## 引擎接口

```js
const result = PasserbyEngine.render(imageData, maskImageData, {
  colors: 5,
  simplify: 75,
  saturation: 22,
  texture: 22,
  edge: 20,
  seed: 19
});
ctx.putImageData(result.imageData, 0, 0);
```

输入为同尺寸 RGBA `ImageData`，或 `{width, height, data: Uint8ClampedArray}`。返回完整效果 `imageData`、无肌理对照 `flatImageData`、二值 `maskData` 和运行指标 `stats`。纯色底保留当前内部色区边缘扰动；要完全关闭笔触，设置 `texture:0, edge:0`。

## 许可

当前许可状态为 `UNLICENSED`，尚未指定开源许可。
