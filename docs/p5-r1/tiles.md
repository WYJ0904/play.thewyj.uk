# 立直麻将牌面

## 图案来源与授权

闲局使用 FluffyStuff 的 [riichi-mahjong-tiles · Regular](https://github.com/FluffyStuff/riichi-mahjong-tiles/tree/26e127ba2117f45cdce5ea0225748cc0cfad3169/Regular) 雕纹。上游提交为 `26e127ba2117f45cdce5ea0225748cc0cfad3169`，Regular 目录的 Git 树摘要为 `62ec9fe963d076c64c8e3e91bbd2331bd3ef9614`。

作者在[许可声明](https://github.com/FluffyStuff/riichi-mahjong-tiles/blob/26e127ba2117f45cdce5ea0225748cc0cfad3169/LICENSE.md)中将作品置于公有领域，并指向 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。仓库保留[原始声明](../../src/art/tiles/LICENSE.md)，其 Git 文件摘要为 `93ede9986519cd0a7e2c755a5d77056bec67eb1d`。此许可适用于上游牌面图案。

| 裁判牌种 | 上游文件名（省略 .svg） | 雕纹索引 |
| --- | --- | --- |
| 万、筒、索各一至九 | Man1–Man9、Pin1–Pin9、Sou1–Sou9 | 0–26 |
| 东、南、西、北 | Ton、Nan、Shaa、Pei | 27–30 |
| 白、发、中 | Haku、Hatsu、Chun | 31–33 |
| 赤五万、赤五筒、赤五索 | Man5-Dora、Pin5-Dora、Sou5-Dora | 34–36 |

一索采用完整孔雀图案，保留尾屏、翅羽和双足。白板使用该套日式麻将的素面，辅助技术仍可读出“白”。赤五使用单独的红色雕纹及原图自带的点记号，每门各替换一张普通五。

## 实施

- 仅取 37 个牌面文件。SVGO 4.1.0 在制作时清理编辑器元数据，保留 300×400 的矢量视口、内部路径引用与空白的 Haku。将风牌调整为深蓝，索子使用松绿色，万子与三元牌使用朱红或墨色。牌面图案以 SVG 数据网址随 [tiles.css](../../src/art/tiles.css) 打包，构建和运行均无新增依赖。
- [tiles.js](../../src/art/tiles.js) 按已有牌种及赤牌标记选择雕纹。暗牌只使用统一的空白牌背节点，节点中没有暗牌索引或牌名。牌背、象牙白树脂、琥珀底层、倒角与接触阴影由本项目绘制。手牌、牌山、王牌同材质，按平放和竖立角度调整厚度与受光。
- 蓝色操作状态由牌桌统一控制。牌面传统书法和实体材质仅用于游戏物件。

## 复查

在项目根目录运行 `node tests/r1/tiles.js ../play-p5-r1-delivery/art/tiles.png`。脚本检查 136 张实体牌、三种赤五、37 项有序可解码图案、白板留空及匿名牌背，并使用同一渲染函数和样式输出预览。预览下方展示 38 CSS 像素宽的手牌和 20 CSS 像素宽的牌河样本。此图用于美术核对，实际对局采用牌桌布局分配的尺寸。
