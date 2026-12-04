'use client';

import { useState, type CSSProperties } from 'react';
import type { WorldObject } from '@/lib/world-effects';

// 物件在俯視圖上用什麼圖，只在這個函式決定（#439）。
// 目前一律是程式畫的通用替代圖：單格、不擋路，標出物件名稱的第一個字。
// 之後接真實素材（#451：依物件與物件狀態挑圖、佔格、是否擋路）時替換這裡，畫面其他地方不必改。
export function ItemArt({ object }: { object: WorldObject }) {
  return <span className="place-item-art" data-item-art="placeholder" aria-hidden="true">{[...object.label][0]}</span>;
}

// 俯視圖上的一個物件。名稱與物件狀態一直都在按鈕文字裡（輔助工具讀得到），
// 滑鼠移上去、鍵盤聚焦或點一下時顯示成說明框；內容與清單檢視的那一列相同。
export function PlaceItem({ object, heldBy, style, cell }: {
  object: WorldObject; heldBy?: { id: string; name: string }; style?: CSSProperties; cell?: { x: number; y: number };
}) {
  const [open, setOpen] = useState(false);
  return <button type="button" className="place-item" data-object-id={object.id} data-held-by={heldBy?.id}
    data-cell-x={cell?.x} data-cell-y={cell?.y} aria-expanded={open} onClick={() => setOpen(value => !value)} style={style}>
    <ItemArt object={object}/>
    <span className="place-item-tip">
      <strong>{object.label}</strong>
      {Object.entries(object.state).map(([key, value]) => <small key={key}> · {key}：{value}</small>)}
      {heldBy && <small> · 由{heldBy.name}持有</small>}
    </span>
  </button>;
}
