# Co-Work 游戏世界图片与找物反馈

2026 年 12 月 29 日在 Co-Work 本地验收。报告在 `work/qa/reports/2026-12-29-co-work-game-images/`，对应截图在 `work/qa/screenshots/` 的同名目录。独立试玩页不进入正式构建。

## 下载量和清晰度

在 1286 × 618、设备像素比 2 的 Chromium 上，以 8 Mbps 下载、40 ms 延迟计时。对比同一条首次进入路径，从点击到图片解码和渲染完成。字节数为本页新增图片响应正文，后退复用前面已下载的图片。结果见 `before-throttle-01.json` 和 `site-throttle-01.json`，不同网络和设备的用时会变化。

| 页面 | 原下载量 | 优化后 | 原用时 | 优化后 |
| --- | ---: | ---: | ---: | ---: |
| 游戏世界 | 8,930,771 B | 550,026 B | 9.21 秒 | 0.83 秒 |
| 纹样与色彩选游戏 | 6,224,686 B | 252,160 B | 6.35 秒 | 0.37 秒 |
| 拼图选关 | 11,863,392 B | 304,570 B | 11.98 秒 | 0.38 秒 |

菜单使用等比小图。局内 35 张图的下载量合计从 56,148,134 B 降至 30,664,728 B。其中 30 张是完整无损图，另 5 张是找不同专用 B 图，保留实际绘制的差异区和边缘像素。其他调用仍取完整原图。Chrome 和 WebKit 分别比对 42,883,280 个使用中的像素，差异为零，见 `decode-*-verified.json`。填色区域图和三张含半透明混色的影子参照继续使用原 PNG。所有 26 关均在桌面和模拟手机横屏进入过。

## 九关插画和声音

计时找物菜单各取 420 × 280 小图，九张共 243,632 B。完成后才显示对应的 1080 × 720 大图。第二版保留第一关琵琶飞天和第四关白鹿，其他七关分别采用紫衣、金冠、驼队、荷花、藻井、画卷和宝碗。内置 imagegen 的提示词、参考图和原件摘要见[第二版插画清单](../art-source/shared/hidden-object-covers/v002/manifest.json)。局内贴纸和底图保持原样。

最后 10 秒保持未找齐的目标原色，其他图使用 70% 不透明度。没有倒计时音效。点中目标时，支持振动的浏览器收到一次 18 毫秒的短震请求。设备不支持时仍可完成游戏。减少动效时不显示点击光圈。超时与通关分别使用 [PixelArtVFX 的 CC0 界面音效](https://pixelartvfx.com/free-assets/sounds/ui/)加工的下降轻铃和庆祝铃声。处理参数见[超时](../art-source/audio/hidden-object/v002/manifest.json)与[通关](../art-source/audio/hidden-object/v001/manifest.json)登记。第一版超时样本不在播放路径中。

影子配对三关完成后保留彩色原图与正确影子的对照及操作，取消文化参考栏。计时找物完成页保留原有的文化参考。

## 核查和恢复

从项目根目录执行下列命令。菜单图生成使用 libwebp 1.5.0，插画重新编码需要原件素材库。去掉 `--check` 可复核编码并补齐缺失的运行图。旧版素材保持原样。

```sh
node --import tsx scripts/build-hidden-object-covers-v001.ts --check
node --import tsx scripts/build-hidden-object-covers-v001.ts --check --v001
node --import tsx scripts/build-game-images-v001.ts --check
npm run validate:content
npm run typecheck
npm test -- tests/unit/game-images.test.ts tests/unit/hidden-object.test.ts tests/unit/hidden-object-selection.test.ts tests/unit/sound.test.ts
```

本地对照页由 `node work/previews/2026-12-29-co-work-game-images/serve.mjs` 在 5272 端口提供。`gallery.html` 可切换两版插画，`feedback.html` 可试听、比较最后十秒的效果。试玩使用单独端口与已有临时小游戏入口，不写入正常漫游进度。保留 `work/builds/2026-12-29-co-work-game-images/final` 和共享运行素材以便复核。
