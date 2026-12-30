# 扑克牌原稿与验收

## 来源与授权

- 12 张双向 J、Q、K 为 Adrian Kennard 的 19 世纪 Goodall & Son 风格图案。作者在[素材发布页](https://www.me.uk/cards/)明确以 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 提供所生成的扑克牌图案，允许修改及再分发。保留[完整许可文本](../../src/art/deck/CC0-1.0.txt)，取自 [Creative Commons 法律文本](https://creativecommons.org/publicdomain/zero/1.0/legalcode.txt)。本包不含作者用于生成图案的 GPL 工具代码。
- 从[作者的 SVG 下载接口](https://www.me.uk/cards/makeadeck.cgi?super=on&zip=1&ace=Plain)得到的压缩包共 56 项，包含 52 张标准牌、两张 Joker 和两种牌背。其中仅使用四个花色各三张人物牌。原始 SVG 在 [courts](../../src/art/deck/courts/) 目录。下载接口可能随时间更新，重新构建无需联网或再次下载。
- 大王是太阳、三铃帽与红色菱格披风，小王是新月、眼罩与蓝黑披风。两者分别用独立路径绘制。黑桃 A、四种花色、点阵布局、蓝色双向纹样牌背及纸张效果为本次闲局原创绘制。未引入外部字库、商业牌组品牌或第三方游戏截图。

## 构建与复核

[构建函数](../../src/art/deck/press.js)保留每张人物牌正反两端的肖像和花色，去掉原纸边及印刷小角标，统一墨色、朱红、金色和深蓝，缩减坐标精度后打入离线样式表。所有牌共用同一套双向角标。两款游戏的 2 在内部编码分别是 2 和 15，对应同一印版。牌背沿用原空元素，隐藏状态不包含花色、点数、标签或实体编号。

运行 `node tests/r1/deck.js [预览文件.png]` 可渲染整版。浏览器检查 54 张牌和 1 种牌背的图像解码、不同印版、实际像素、双角标、各花色的 2 至 10 点数和人物路径。可设 `DECK_CHANNEL=msedge` 切换到 Edge。运行 `node --test tests/tables.js` 可复核牌背与原桌面接口。制版校验不能替代横屏实玩审阅。

## SHA-256

压缩包摘要仅标识本次取得的文件。上游下载器可能因重新封装生成不同的归档摘要，单张源文件以以下摘要为准。

```text
4ff0c8a662c01087021cd9c1b5be8b84f910b1a0feef13d6c9fb892dd3b872cb  super.zip
a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499  CC0-1.0.txt
a6edc9766748d6fad6761f2a88b70895b9c9ecc751ff5825af371f1c7fd8993c  courts/JC.svg
504308b8adaa752a685abf53b8dfd3ff4707b1a540abd543d32be6514dd9683b  courts/JD.svg
7cc061ad708a831abde5603d3adf35e5101847376e9b728a8409172fdfee4b51  courts/JH.svg
16453a65b8c4f0e661e289c17117cac8942ba2447f9627edc218f30e3ab5d436  courts/JS.svg
feacf36db651e04641debbbe742b4616fdb597b9f08a2f99eec5743073294cb9  courts/KC.svg
2f6de442343a695e5972eae0e11cf0312e0448e483fbb862b5110c8bc17e3074  courts/KD.svg
f4c59c854cc29a51b0f0b1ec1807eb8daee9619f6b63c875cbf958a6360d0847  courts/KH.svg
08cac14e74d6590937c55ce5993619f3264a3e042de5e90b5779b767f55c3bfb  courts/KS.svg
de060a70e7ea022231b3981fe6ee0056a9c8c8563b4b444675c4521662fa39c9  courts/QC.svg
1409b7344dbefa8aee703b7e141667fd31f96d6067d44f684b185a20ce717583  courts/QD.svg
77281e00c00eb41cf31b52b53425af07f9251e45753e8d2ab02fec01e6f68049  courts/QH.svg
f9e217543bd49b71e2f266a2e92e935165d5ed4b45901a6c15981e00a94e7d10  courts/QS.svg
```
