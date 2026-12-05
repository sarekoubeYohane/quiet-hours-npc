import { useRef, useState, type PointerEvent } from 'react';
import type { CityDraft } from '@/lib/city-draft';
import { projectCityMap } from '@/lib/city-map-layout';
import { cityMapSide, cityMapSlots, type CityMapPosition } from '@/lib/city-map-positions';
import { CityRoads } from './city-map';

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export default function OpeningCityMap({ city, positions = [], onChange }: {
  city: CityDraft; positions?: CityMapPosition[]; onChange: (positions: CityMapPosition[]) => void;
}) {
  const diagram = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; pointer: number; startX: number; startY: number; dx: number; dy: number }>();
  const [notice, setNotice] = useState('');
  const slots = cityMapSlots(city.places, positions);
  const walks = (city.finalization?.walks ?? []).map(road => ({ locations: road.places, minutes: road.minutes }));
  const map = projectCityMap(city.places, walks, [], [...slots.values()]);
  if (!map.nodes.length) return null;
  const cols = Math.min(cityMapSide, Math.max(3, ...[...slots.values()].map(p => p.x + 2)));
  const rows = Math.min(cityMapSide, Math.max(3, ...[...slots.values()].map(p => p.y + 2)));
  function move(slot: CityMapPosition, x: number, y: number) {
    if (x === slot.x && y === slot.y) return;
    if (x < 0 || y < 0 || x >= cityMapSide || y >= cityMapSide) { setNotice('已到達圖面邊緣。'); return; }
    if ([...slots.values()].some(p => p.x === x && p.y === y)) { setNotice('該位置已有場所。'); return; }
    onChange([...positions.filter(p => p.placeId !== slot.placeId), { placeId: slot.placeId, x, y }]);
    setNotice('');
  }
  function localPoint(event: PointerEvent<HTMLButtonElement>) {
    const box = diagram.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  return <section className="opening-city-map city-map-panel" aria-label="城市簡圖位置">
    <h3>城市簡圖位置</h3>
    <p>拖曳場所，或聚焦後使用方向鍵移動。</p>
    <div className="city-map-scroll">
      <div ref={diagram} className="city-map-diagram" style={{ width: Math.max(map.width, cols * map.slotSize.width),
        height: Math.max(map.height, rows * map.slotSize.height), backgroundSize: map.slotSize.width + 'px ' + map.slotSize.height + 'px' }}>
        <CityRoads roads={map.roads} width={map.width} height={map.height}/>
        {map.nodes.map(node => {
          const slot = slots.get(node.id)!;
          const moving = drag?.id === node.id;
          return <button type="button" key={node.id} className="city-map-node" aria-label={'移動' + node.name}
            title={node.name} style={{ left: node.x, top: node.y, width: node.width, height: node.height,
              ...(moving ? { transform: 'translate(' + drag.dx + 'px,' + drag.dy + 'px)', zIndex: 1 } : {}) }}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              const p = localPoint(event);
              setDrag({ id: node.id, pointer: event.pointerId, startX: p.x, startY: p.y, dx: 0, dy: 0 });
            }}
            onPointerMove={event => {
              if (!moving || drag.pointer !== event.pointerId) return;
              const p = localPoint(event);
              setDrag({ ...drag, dx: p.x - drag.startX, dy: p.y - drag.startY });
            }}
            onPointerUp={event => {
              if (!moving || drag.pointer !== event.pointerId) return;
              const p = localPoint(event);
              move(slot, slot.x + Math.round((p.x - drag.startX) / map.slotSize.width), slot.y + Math.round((p.y - drag.startY) / map.slotSize.height));
              setDrag(undefined);
            }}
            onLostPointerCapture={() => setDrag(undefined)}
            onKeyDown={event => {
              const step = arrows[event.key];
              if (!step) return;
              event.preventDefault();
              move(slot, slot.x + step[0], slot.y + step[1]);
              const button = event.currentTarget;
              requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
            }}>{node.name}</button>;
        })}
      </div>
    </div>
    {notice && <p role="status">{notice}</p>}
  </section>;
}
