'use client';

import type { CSSProperties } from 'react';
import { observedActivityStatus } from '@/lib/observed-activity';
import { cellBox, type PlaceLayout } from '@/lib/place-layout';
import { floorArt, wallArt, type FloorArt, type WallArt } from '@/lib/scene-assets';
import type { World } from '@/lib/world';
import { PixelSprite } from './pixel-sprite';
import { PlaceItem } from './place-item';
import { PlaceConnection } from './place-connection';
import PlaceMapViewport from './place-map-viewport';
import { usePlaceWalk } from './use-place-walk';

// 場所的俯視圖（#438、#439、#451）：房間、物件與人物都是 DOM 元素，位置全部來自場所配置的投影。
// 房間有登記素材時地板與矮牆用素材清單的圖，沒有就由樣式畫出通用的地板與矮牆。

// 素材的網址與尺寸經 CSS 變數交給樣式。圖樣的起點對在整張俯視圖的原點（--art-x、--art-y 是房間位置的負值），
// 相鄰的房間用同一張地板或牆時，圖樣接得起來。
function roomArtStyle(box: { left: number; top: number }, floor?: FloorArt, wall?: WallArt) {
  if (!floor && !wall) return {};
  return {
    '--art-x': -box.left + 'px', '--art-y': -box.top + 'px',
    ...(floor ? { '--floor-image': 'url(' + floor.src + ')', '--floor-size': floor.width + 'px ' + floor.height + 'px' } : {}),
    ...(wall ? { '--wall-image': 'url(' + wall.src + ')', '--wall-size': wall.width + 'px ' + wall.height + 'px',
      '--wall-height': wall.shownHeight + 'px', '--wall-trim': wall.trimHeight + 'px', '--wall-edge': wall.edgeColor } : {}),
  };
}

export default function PlaceMap({ world, layout, placeId, selected, onSelect, onPlayingChange }: {
  world: World; layout: PlaceLayout; placeId: string; selected: string; onSelect: (id: string) => void; onPlayingChange?: (playing: boolean) => void;
}) {
  const map = usePlaceWalk(world, layout, placeId, onPlayingChange);
  const size = cellBox({ x: 0, y: 0, w: layout.cols, h: layout.rows });
  return <PlaceMapViewport width={size.width} height={size.height}>
    <div ref={map} className="place-map" data-place-map style={{ width: size.width, height: size.height }}>
      {layout.rooms.map((room, index) => {
        const box = cellBox(room), floor = floorArt(room.floor), wall = wallArt(room.wall);
        return <div key={room.id} className="place-room" role="group" aria-label={room.name}
          data-room-id={room.id} data-outdoor={room.outdoor || undefined} data-floor={index % 3} data-floor-art={floor?.code} data-wall-art={wall?.code}
          style={{ ...box, ...roomArtStyle(box, floor, wall) } as CSSProperties}>
          <span className="place-room-name" aria-hidden="true">{room.name}</span>
        </div>;
      })}
      {layout.connections.map(link => <PlaceConnection key={link.id} connection={link} />)}
      {layout.objects.map(cell => {
        const object = world.objects?.find(item => item.id === cell.id);
        // 多格的家具以最靠前的那一列決定前後遮擋。
        return object && <PlaceItem key={cell.id} object={object} cell={cell} art={cell.art} flipped={cell.flipped} style={{ ...cellBox(cell), zIndex: cell.y + cell.h }}/>;
      })}
      {/* 被持有的物件不佔格，畫在持有者那一格的角落；它們不能放進人物的按鈕裡，所以另外疊一層。 */}
      {layout.characters.filter(cell => cell.holding.length).map(cell => {
        const person = world.characters.find(item => item.id === cell.id);
        return person && <div key={cell.id} className="place-held" data-held-items={cell.id} style={{ ...cellBox(cell), zIndex: cell.y + 2 }}>
          {cell.holding.flatMap(id => world.objects?.filter(item => item.id === id) ?? [])
            .map(object => <PlaceItem key={object.id} object={object} heldBy={person}/>)}
        </div>;
      })}
      {layout.characters.map(cell => {
        const person = world.characters.find(item => item.id === cell.id);
        if (!person) return null;
        const room = layout.rooms.find(item => item.id === cell.roomId);
        // 靠前（列數大）的人物蓋住靠後的。
        return <button key={cell.id} type="button" className={'place-character' + (selected === cell.id ? ' active' : '')}
          data-character-id={cell.id} data-cell-x={cell.x} data-cell-y={cell.y} aria-pressed={selected === cell.id}
          onClick={() => onSelect(cell.id)}
          style={{ ...cellBox(cell), zIndex: cell.y + 1, '--character-color': person.color } as CSSProperties}>
          <PixelSprite id={person.id} name={person.name} sourceId={person.profileSource?.id} canWalk/>
          <strong>{person.name}</strong>
          <small>{room?.name} · {observedActivityStatus(world, person)}</small>
        </button>;
      })}
    </div>
  </PlaceMapViewport>;
}
