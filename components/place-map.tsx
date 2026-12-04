'use client';

import type { CSSProperties } from 'react';
import { observedActivityStatus } from '@/lib/observed-activity';
import { cellBox, type PlaceLayout } from '@/lib/place-layout';
import type { World } from '@/lib/world';
import { PixelSprite } from './pixel-sprite';

// 場所的俯視圖（#438）：房間與人物都是 DOM 元素，位置全部來自場所配置的投影。
// 地板與矮牆由樣式畫出，不使用預先生成的素材。
export default function PlaceMap({ world, layout, selected, onSelect }: {
  world: World; layout: PlaceLayout; selected: string; onSelect: (id: string) => void;
}) {
  const size = cellBox({ x: 0, y: 0, w: layout.cols, h: layout.rows });
  return <div className="place-map-viewport">
    <div className="place-map" data-place-map style={{ width: size.width, height: size.height }}>
      {layout.rooms.map((room, index) => <div key={room.id} className="place-room" role="group" aria-label={room.name}
        data-room-id={room.id} data-floor={index % 3} style={cellBox(room)}>
        <span className="place-room-name" aria-hidden="true">{room.name}</span>
      </div>)}
      {layout.characters.map(cell => {
        const person = world.characters.find(item => item.id === cell.id);
        if (!person) return null;
        const room = layout.rooms.find(item => item.id === cell.roomId);
        // 靠前（列數大）的人物蓋住靠後的。
        return <button key={cell.id} type="button" className={'place-character' + (selected === cell.id ? ' active' : '')}
          data-character-id={cell.id} data-cell-x={cell.x} data-cell-y={cell.y} aria-pressed={selected === cell.id}
          onClick={() => onSelect(cell.id)}
          style={{ ...cellBox(cell), zIndex: cell.y + 1, '--character-color': person.color } as CSSProperties}>
          <PixelSprite id={person.id} name={person.name} sourceId={person.profileSource?.id}/>
          <strong>{person.name}</strong>
          <small>{room?.name} · {observedActivityStatus(world, person)}</small>
        </button>;
      })}
    </div>
  </div>;
}
