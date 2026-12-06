# 俯視場景素材工作規格

現行工作文件。素材尺寸、佔格與朝向沿用第一批試拼基準。家具與人物的比例、高家具與矮牆交界、需要補畫的方向仍待站主選定。[試拼量測與觀察](https://github.com/sarekoubeYohane/quiet-hours-npc/issues/434#issuecomment-7408236903)

## 尺寸與定位

| 項目 | 暫定基準 |
| --- | --- |
| 格子與房間 | 目前每格 48×48 CSS px。編輯器提供小 4×4、中 6×5、大 9×7 及自訂（每邊 2–32 格）。未指定時從 6×5 開始，舊世界物件或人物放不下時自動加高。 |
| 人物 | 原始站姿與走路幀為 48×96，腳底基準線在第 92 px。場所俯視圖以 40×80 顯示兩種姿態，在 48 px 地格上水平置中，腳底距格底約 10 px。 |
| 家具 | 1024×1024 PNG，第一批由 128×128 原生像素以最近鄰放大 8 倍。水平置中，不透明區域底邊對齊佔格底邊。佔格以家具底面的寬×深衡量，背板可以高過底面。 |
| 家具寬度 | 一格寬約 48 原生像素，兩格寬約 96。第二批的小型物件試用 32。透明留白計入 PNG 尺寸。 |
| 地板 | 不透明 1024×1024 PNG，以 128×128 原生像素雙向重複，可跨格鋪滿房間。 |
| 矮牆 | 不透明 1024×1024 PNG，以 128 原生像素為水平週期。後牆取圖塊最底下 32 px，疊上頂端 4 px 收邊。側牆寬 5 px，下緣寬 4 px。共用牆的門口留一格寬，開門時可看見相鄰房間的地板。 |

家具採正面略帶俯角、左上方光源、約一個原生像素的深色描邊和低彩度共用色盤。家具用二值透明，以最近鄰縮放。檯燈擺在地上，畫成矮立燈。地板與牆要滿版。

## 檔案與素材清單

第一批位於 `public/scene-assets/batch-1/`，第二批住家家具位於 `batch-2/`。檔名用英文小寫底線，狀態圖用 `_on`、`_off`。範本透過穩定的素材代號共用家具。套房原有的椅子、馬桶、洗手台與小冰箱沿用原代號，顯示第二批縮小版。

住宅與家庭住宅的沙發朝向電視。這兩個範本使用 `variants/sofa_back.png`，與正面沙發共用 2×1 佔格及底邊基準線。

圖片通常置於佔格中央。`anchorX` 可指定圖片上對齊佔格中線的原生像素欄位。家庭住宅靠西牆的書櫃用它避開牆邊收線，茶几則在兩格之間置中，與沙發對齊。

[場景素材清單](../../public/scene-assets/manifest.json) 的 `objects`、`floors`、`walls` 以代號索引。`byKind` 可將執行中形成的物件種類對應到家具圖代號。目前的家具圖都不適用於茶、餐點與茶杯，正式對照因此保留空表。三類都登記 `src`（從網站根目錄起算）、`width`、`height`（輸出尺寸）、`scale`、`format` 和 `transparent`。家具另登記 `footprint.w/d`（格）、`blocking`、`baselineY`（由上向下量至不透明區域底邊的原生像素）。`states` 由上往下依 `state` 和選填的 `value` 比對並取 `src`，未命中用預設圖。電視與燈依「電源」切圖，瓦斯爐依「爐火」切圖。牆另登記 `shownHeight`、`trimHeight`、`edgeColor`。人物登記方式見[人物素材規格](character-visual-assets.md)。

## 第一批逐張 prompt

以下每張均輸出 **1024×1024 PNG**。複製該類共用 prompt，接上表中該張的描述。家具依該列佔格在 128×128 原生畫布構圖，最後以最近鄰放大 8 倍。[第一批生成票](https://github.com/sarekoubeYohane/quiet-hours-npc/issues/450)

### 家具

```text
Pixel art game asset, 16-bit JRPG style.
Top-down three-quarter view: camera looks down at about 45 degrees, showing the top surface and the front face. Orthographic, no perspective distortion.
Chunky large pixels, hard edges, no anti-aliasing, no blur, no gradients.
Limited palette of about 16 colors, soft muted cozy tones, shared across all images.
1-pixel dark outline around the object.
Light from the top-left.
Exactly one object per image, centered, fully visible, with empty margin on all sides.
Transparent background (real alpha, not a drawn checkerboard, not white).
No floor, no wall, no cast shadow, no text, no people, no extra objects.
```

| # | 檔名 | 佔格（寬×深） | 接在共用 prompt 後的描述 |
| --- | --- | --- | --- |
| 1 | `bed_single.png` | 1×2 | A single bed with the headboard at the top and the foot of the bed toward the viewer. Wooden frame, white pillow, light blue blanket. |
| 2 | `desk.png` | 2×1 | A simple wooden study desk, twice as wide as it is deep, one drawer on the front face, empty desktop. |
| 3 | `chair.png` | 1×1 | A simple wooden chair with a low backrest, facing the viewer. |
| 4 | `wardrobe.png` | 1×1 | A tall wooden wardrobe with two doors and small round handles, front face toward the viewer, about twice as tall as it is wide. |
| 5 | `fridge_small.png` | 1×1 | A small white mini fridge, waist height, single door with a handle on the front face. |
| 6 | `lamp_off.png` | 1×1 | A short standing lamp on a round base with a fabric lampshade, switched OFF: the shade is dull grey-beige with no glow. |
| 7 | `lamp_on.png` | 1×1 | The exact same lamp as `lamp_off.png`: same size, same position, identical base and pole. Only the shade changes to warm bright yellow with a small halo of 2 to 3 lighter pixels around it. |
| 8 | `toilet.png` | 1×1 | A white ceramic toilet with the tank at the top and the bowl toward the viewer, lid closed. |
| 9 | `sink.png` | 1×1 | A small white bathroom sink on a cabinet base with a silver faucet at the top edge. |
| 10 | `shower.png` | 1×1 | A compact square shower stall with a light blue glass panel on the front, a silver shower head at the top, a white tray at the bottom, about twice as tall as it is wide. |

### 地板與牆

```text
Pixel art, chunky large pixels, hard edges, no anti-aliasing, flat, no perspective, no lighting gradient, no shadows, no vignette, no objects, no text.
```

三張皆為鋪面材質，佔格不限。地板雙向鋪滿房間，牆沿房間邊水平鋪排。

| # | 檔名 | 接在共用 prompt 後的描述 |
| --- | --- | --- |
| 11 | `floor_wood.png` | Seamless tileable texture seen straight from above. Warm light-brown wooden floorboards running horizontally with thin darker lines between planks, about 6 colors. The left edge must match the right edge and the top edge must match the bottom edge. |
| 12 | `floor_tile.png` | Seamless tileable texture seen straight from above. Small square pale blue-grey bathroom tiles in a regular grid with thin white grout lines, about 5 colors. The left edge must match the right edge and the top edge must match the bottom edge. |
| 13 | `wall_plaster.png` | Horizontally tileable wall strip showing only the front face of an interior wall. Plain cream plaster with a thin darker baseboard along the bottom and a thin lighter trim along the top, about 5 colors. The left edge must match the right edge. |

## 交付前目視核對

- [ ] 在圖片資訊確認格式及尺寸，以像素檢視縮回 128×128，檢查輪廓是否對齊像素格。
- [ ] 分別襯上淺色與深色背景。家具四周應可透出底色，邊緣沒有灰色光暈或畫上去的棋盤格。
- [ ] 並排同批家具比對俯角、左上光源、描邊和色盤，放入 48×96 人物檢查椅座、桌面和高櫃的高度差。
- [ ] 疊上 48×48 方格，檢查底面寬與深、水平中心及底邊。量衣櫃等高家具時以底面為準。
- [ ] 切換開關圖，底座、輪廓及位置一致，只有指定部位變亮。地板排成 2×2、牆橫排兩張，觀察接縫與亮暗帶。

## 第二批品項與預計佔格

下表依十個範本去重，開關圖列為同一品項。「小」表示圖中主體較窄，仍佔一格。住宅、Kris、Vera 的床可沿用單人床，台燈與立燈可沿用第一批的燈，工作桌可沿用書桌。公寓套房九件已列在第一批。椅子、馬桶、洗手台、小冰箱各有第二批縮小重製，預計佔格仍是 1×1。住家實際交付與原描述有經站主確認的差異，見 [#462](https://github.com/sarekoubeYohane/quiet-hours-npc/pull/462)。

| 素材檔名（.png） | 預計佔格 | 範本中的用途 |
| --- | --- | --- |
| `sofa` | 2×1 | 住宅、家庭住宅的沙發 |
| `coffee_table` | 1×1 | 住宅的小桌、家庭住宅的茶几、Kris 住處的矮桌 |
| `tv_{off,on}` | 1×1 | 住宅、家庭住宅的電視 |
| `bookshelf` | 1×1 | 住宅、家庭住宅、Kris 住處的書架 |
| `nightstand` | 1×1 小 | 住宅的床頭櫃 |
| `dining_table` | 2×1 | 家庭住宅的餐桌、餐館的兩張餐桌 |
| `stove_{off,on}` | 1×1 | 家庭住宅的瓦斯爐、餐館的爐台 |
| `kitchen_sink` | 1×1 | 家庭住宅、餐館、辦公室茶水間的水槽 |
| `fridge_tall` | 1×1 | 家庭住宅、餐館的冰箱 |
| `kitchen_counter` | 2×1 | 家庭住宅的流理台、餐館的備料檯 |
| `bed_double` | 2×2 | 家庭住宅的雙人床 |
| `dressing_table` | 1×1 | 家庭住宅的梳妝台 |
| `standing_mirror` | 1×1 小 | Vera 房間的梳妝鏡 |
| `bathtub` | 2×1 | 家庭住宅的浴缸 |
| `fabric_rack` | 1×1 | Vera 房間的布料架 |
| `shop_counter` | 2×1 | 便利商店的櫃檯、餐館的點餐櫃檯 |
| `goods_shelf` | 2×1 | 便利商店的貨架 |
| `display_fridge` | 1×1 | 便利商店的冷藏櫃、餐館的飲料冰箱 |
| `microwave` | 1×1 小 | 便利商店、辦公室茶水間的微波爐 |
| `coffee_machine` | 1×1 小 | 便利商店、辦公室茶水間、街角咖啡館的咖啡機 |
| `cafe_table` | 1×1 | 便利商店的內用座位、街角咖啡館的兩張雙人桌 |
| `storage_rack` | 2×1 | 便利商店的倉庫層架、街角咖啡館的層架 |
| `box_stack` | 1×1 | 便利商店的紙箱堆、街角咖啡館的備品箱 |
| `cart` | 1×1 小 | 便利商店的推車 |
| `locker` | 1×1 | 便利商店的員工置物櫃、街角咖啡館的清潔用具櫃 |
| `dish_cabinet` | 1×1 | 餐館的餐具櫃 |
| `bar_counter` | 2×1 | 街角咖啡館的吧台 |
| `cash_register` | 1×1 小 | 街角咖啡館的收銀機 |
| `display_case` | 1×1 | 街角咖啡館的展示櫃 |
| `office_desk` | 2×1 | 辦公室的兩張辦公桌 |
| `copier` | 1×1 | 辦公室的影印機 |
| `file_cabinet` | 1×1 | 辦公室的檔案櫃 |
| `whiteboard` | 1×1 | 辦公室辦公區與會議室的白板 |
| `meeting_table` | 2×2 | 辦公室的會議桌 |
| `projector_{off,on}` | 1×1 小 | 辦公室的投影機 |
| `water_dispenser` | 1×1 小 | 辦公室茶水間的飲水機 |
| `tree` | 2×2 | 公園的大樹 |
| `picnic_table` | 2×1 | 公園的野餐桌 |
| `bench` | 2×1 | 公園的兩張長椅 |
| `drinking_fountain` | 1×1 小 | 公園的飲水機 |
| `trash_can` | 1×1 小 | 公園的垃圾桶 |
| `street_lamp_{off,on}` | 1×1 小 | 公園的路燈 |
| `notice_board` | 1×1 | 公園的公告欄 |

另有地板與牆面材質，均不佔用家具格。清單依據為[十範本規格](https://github.com/sarekoubeYohane/quiet-hours-npc/issues/443)、[住家](https://github.com/sarekoubeYohane/quiet-hours-npc/issues/455)、[店面與辦公室](https://github.com/sarekoubeYohane/quiet-hours-npc/issues/456)和[公園與材質](https://github.com/sarekoubeYohane/quiet-hours-npc/issues/457)。
