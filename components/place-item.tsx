'use client';

import { useState, type CSSProperties } from 'react';
import { objectArt } from '@/lib/scene-assets';
import type { WorldObject } from '@/lib/world-effects';

// 物件在俯視圖上用什麼圖，只在這個函式決定（#439、#451）。
// art 是素材清單（public/scene-assets/manifest.json）裡的代號：有登記就依物件狀態挑圖，照原尺寸畫（一個遊戲像素等於一個 CSS 像素），
// 圖的水平錨點對到佔格中線，物件底邊對到佔格底邊。沒有代號、代號沒登記或圖載入失敗時，畫程式畫的通用替代圖（標出物件名稱的第一個字）。
export function ItemArt({ object, art, flipped }: { object: WorldObject; art?: string; flipped?: boolean }) {
  const [failedSrc, setFailedSrc] = useState('');
  const asset = objectArt(art), src = asset?.src(object.state);
  if (!asset || !src || failedSrc === src) return <span className="place-item-art" data-item-art="placeholder" aria-hidden="true">{[...object.label][0]}</span>;
  return <img className="place-item-image" data-item-art={asset.code} src={src} alt="" draggable={false} width={asset.width} height={asset.height}
    style={{ transform: flipped ? 'scaleX(-1)' : undefined, marginLeft: flipped ? asset.anchorX - asset.width : -asset.anchorX, bottom: asset.baselineY - asset.height }} onError={() => setFailedSrc(src)}/>;
}

// 俯視圖上的一個物件。名稱與物件狀態一直都在按鈕文字裡（輔助工具讀得到），
// 滑鼠移上去、鍵盤聚焦或點一下時顯示成說明框；內容與清單檢視的那一列相同。
// art 只給放在地上的物件：被持有的物件縮在持有者身上，一律用通用替代圖。
export function PlaceItem({ object, heldBy, style, cell, art, flipped }: {
  object: WorldObject; heldBy?: { id: string; name: string }; style?: CSSProperties; cell?: { x: number; y: number }; art?: string; flipped?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <button type="button" className="place-item" data-object-id={object.id} data-held-by={heldBy?.id}
    data-cell-x={cell?.x} data-cell-y={cell?.y} aria-expanded={open} onClick={() => setOpen(value => !value)} style={style}>
    <ItemArt object={object} art={art} flipped={flipped}/>
    <span className="place-item-tip">
      <strong>{object.label}</strong>
      {Object.entries(object.state).map(([key, value]) => <small key={key}> · {key}：{value}</small>)}
      {heldBy && <small> · 由{heldBy.name}持有</small>}
    </span>
  </button>;
}
