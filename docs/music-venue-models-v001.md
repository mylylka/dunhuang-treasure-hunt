# 乐舞坊轻量模型接入 v001

2026 年 12 月 21 日，婧婧确认乐舞坊模型试玩通过。以 Co-Work 的 7da1ee3bfe65e9e37b21a996b28a0916614fba4b 为接入基线。仅采用试玩通过的标准版文件。保留用户旧档、正常进场、讲解、点听、原有行走范围和独立三馆入口。此项不涉及线上发布、跨分支合并或场景三替换。

## 目录和保留约定

- 以验收过的标准 ZIP 为本次接收原件，经 scripts/asset_intake.py 校验并按 SHA-256 归档。art-source/world/models/music-venue/v001/ 存 source-manifest.json，按包内路径逐条记录名称、用途、前后版本、大小、摘要及归档来源。已入库的原件和旧运行文件长期保留。
- 运行文件放 public/assets/world 下。music-balcony-ensemble/v003/ 存 ensemble.glb。music-instrument-display/v002/ 存 strings、winds、percussion 的 .glb 与 -mobile.glb。desert-decoration/v015/ 只存 tree-9.glb、tree-9-far.glb。后续若字节变化，另开版本，沿用英文短名。
- 摆位、接入及测试分别沿用 src/content/world、src/world、tests/world。可重复校验和恢复的脚本存 scripts/。原有版本组织与资源生成规则保持兼容。
- 本次专项工作统一以 2026-12-21-co-work-music-models 命名。通过后按婧婧要求退役临时试玩、对照页面和过程文件。保留本地提交中的运行文件和来源清单、原素材、可编辑原稿、验收结论与空间凭据。

## 核验和恢复

清单见 [source-manifest.json](../art-source/world/models/music-venue/v001/source-manifest.json)。运行模型与验收的九个 GLB 逐字节相同。历史版继续用清单的 previous.path，活动版使用 path。电脑端实际请求合奏、三组电脑展陈及两档大树。触屏横屏请求合奏、三组手机展陈和远景大树。靠近且三角面和绘制次数预算足够时，手机也可能升级近景树。设备分档及资源调度规则不变。

在工程根目录运行以下指令。第一行只读，比对新旧文件，不要求外部素材库。第二行从已登记的本地素材库恢复缺少的新版文件。第三行用于换机后手头有验收包的情况。脚本会校验文件名、长度、完整摘要和 GLB 头，检测到不同内容时直接报错。

```sh
python3 -B scripts/prepare-music-venue-models-v001.py --check
python3 -B scripts/prepare-music-venue-models-v001.py
python3 -B scripts/prepare-music-venue-models-v001.py --archive ../../outputs/dunhuang-scene-assets-20261221/deliver/dunhuang-music-models.zip
```

- 合奏沿用 music-balcony-ensemble-v002.json 中四人锚点、织毯和楼层高度。只更新模型地址，v002 表示摆位版本。
- 三组展陈继续沿用原变换、音频、图片和拾取区域。新几何为有符号归一化短整型，按量化后的实际横宽换算米数。两档都能命中的 12 个采样点用于检测和调试。打击乐中段水平包围盒向两处各延伸 4 毫米，北端上沿增高 5 毫米。原行走路线及门禁不变。
- 树沿用自动生成的 v013 目录记录和原碰撞。desert-oasis-assets-v013.ts 单独指定庭院树的新路径与面数，原始目录再生成不会改回。art-sample.ts 为 v015 继续按需加载解码器。导出的树保留逐顶点受光信息。
- 若需在独立工作区回看旧代码，基线为本页开头所列提交。涉及合奏地址、展陈目录、拾取采样点、量化宽度、边界和庭树映射。两代素材都保留原有路径，未进行存档迁移。
- 正式首页和独立三馆页都从本工程 npm run dev 启动。精简版依旧只通往第一馆和乐舞坊。九层楼在独立三馆入口按原规则开放，详见[三馆与室外轻量版](world-light-v001.md)。
- 9 份文件逐项核验，合计 27,987,256 字节降至 3,846,212 字节。这里包含电脑与手机两套展柜、近远两档庭树，单次游戏只会按需下载。对照页不参与游戏运行。
