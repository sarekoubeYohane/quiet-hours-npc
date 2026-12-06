'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { arrangeRooms, type Cell } from '@/lib/place-connections';
import { placeRoomObjects } from '@/lib/place-layout';
import { defaultRoomSize, maxRoomOrigin, maxRoomSide, roomPresets, type TemplatePresentation } from '@/lib/scene-presentation';
import type { SceneTemplate } from '@/lib/scene-templates';

type Props = Pick<SceneTemplate, 'rooms' | 'connections' | 'presentation'> & {
  objects: { id: string; roomId: string }[];
  onChange: (value: TemplatePresentation) => void;
};
type Preset = keyof typeof roomPresets;
const presets: [Preset, string][] = [['small', '小型'], ['medium', '中型'], ['large', '大型']];
const unit = 18;

function GridNumber({ label, value, min, max, onValue }: {
  label: string; value: number; min: number; max: number; onValue: (value: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return <label>{label}<input type="number" required min={min} max={max} step={1}
    value={editing ?? value} onChange={event => {
      setEditing(event.target.value);
      const n = event.target.valueAsNumber;
      if (Number.isInteger(n) && n >= min && n <= max) onValue(n);
    }} onBlur={() => setEditing(null)}/></label>;
}

export default function SceneRoomEditor({ rooms, connections, objects, presentation = {}, onChange }: Props) {
  const [id, select] = useState('');
  const [customRoom, setCustomRoom] = useState('');
  const drag = useRef<{ id: string; pointerId: number; client: Cell; origin: Cell } | undefined>(undefined);
  const origins = new Map<string, Cell>();
  const rectangles = rooms.map(room => {
    const material = presentation.rooms?.[room.id];
    if (material?.origin) origins.set(room.id, material.origin);
    const size = material?.size ?? defaultRoomSize;
    const floor = placeRoomObjects(objects.filter(o => o.roomId === room.id).map(o => o.id), 0, {
      room: () => material, object: id => ({ ...presentation.objects?.[id], regionId: room.id }),
    }, room.id);
    return { id: room.id, name: room.name, x: 0, y: 0, w: size.w, h: floor.h };
  });
  const ids = new Set(rooms.map(r => r.id));
  const links = connections.filter(link => link.rooms.every(id => ids.has(id))).map(link => ({ ...link, regions: link.rooms, state: link.state ?? 'open' }));
  // Show even invalid draft coordinates: the author can see and correct the overlap before saving.
  const layout = arrangeRooms(rectangles, links, origins).map(r => ({ ...r, ...origins.get(r.id) }));
  const room = layout.find(r => r.id === id) ?? layout[0];
  if (!room) return null;
  const settings = presentation.rooms?.[room.id] ?? {};
  const size = settings.size ?? defaultRoomSize;
  const choice = customRoom === room.id ? 'custom' : presets.find(([key]) => roomPresets[key].w === size.w && roomPresets[key].h === size.h)?.[0] ?? 'custom';
  function change(id: string, values: NonNullable<TemplatePresentation['rooms']>[string]) {
    const next = { ...presentation.rooms };
    if (values.origin && !origins.size) {
      // The first drag edits the arrangement on screen. Keep the other rooms in place
      // so dropping on an occupied cell can be shown and reported by name.
      for (const displayed of layout) next[displayed.id] = { ...next[displayed.id], origin: { x: displayed.x, y: displayed.y } };
    }
    next[id] = { ...next[id], ...values };
    const rug = next[id].rug;
    if (values.size && rug) {
      // 地毯跟隨房間尺寸；縮小房間時，先平移，空間仍不足才縮短。
      const w = Math.min(rug.w, values.size.w), h = Math.min(rug.h, values.size.h);
      next[id].rug = { x: Math.min(rug.x, values.size.w - w), y: Math.min(rug.y, values.size.h - h), w, h };
    }
    onChange({ ...presentation, rooms: next });
  }
  function drop(event: PointerEvent<HTMLButtonElement>) {
    const started = drag.current;
    if (!started || started.pointerId !== event.pointerId) return;
    drag.current = undefined;
    const dx = Math.round((event.clientX - started.client.x) / unit), dy = Math.round((event.clientY - started.client.y) / unit);
    if (!dx && !dy) return;
    const limit = (value: number) => Math.max(0, Math.min(maxRoomOrigin, value));
    change(started.id, { origin: { x: limit(started.origin.x + dx), y: limit(started.origin.y + dy) } });
  }
  return <details className="scene-room-editor">
    <summary>房間格局與尺寸（選填）</summary>
    <div className="scene-room-scroll"><div className="scene-room-grid" style={{
      width: (Math.max(...layout.map(r => r.x + r.w)) + defaultRoomSize.w) * unit,
      height: (Math.max(...layout.map(r => r.y + r.h)) + defaultRoomSize.h) * unit, backgroundSize: unit + 'px ' + unit + 'px',
    }}>
      {layout.map(r => <button key={r.id} type="button" aria-label={'移動房間 ' + r.name} aria-pressed={room.id === r.id}
        style={{ left: r.x * unit, top: r.y * unit, width: r.w * unit, height: r.h * unit }}
        onClick={() => select(r.id)} onPointerDown={event => {
          if (event.button !== 0) return;
          select(r.id); drag.current = { id: r.id, pointerId: event.pointerId, client: { x: event.clientX, y: event.clientY }, origin: { x: r.x, y: r.y } };
          event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerUp={drop} onPointerCancel={() => { drag.current = undefined; }}>{r.name || '未命名房間'}</button>)}
    </div></div>
    <div className="scene-template-controls">
      <label>調整格局的房間<select aria-label="調整格局的房間" value={room.id} onChange={e => select(e.target.value)}>
        {rooms.map(r => <option key={r.id} value={r.id}>{r.name || '未命名房間'}</option>)}
      </select></label>
      <label>房間尺寸<select aria-label="房間尺寸" value={choice} onChange={e => {
        const value = e.target.value;
        setCustomRoom(value === 'custom' ? room.id : '');
        if (value !== 'custom') change(room.id, { size: roomPresets[value as Preset] });
      }}>
        {presets.map(([key, label]) => <option key={key} value={key}>{label}（{roomPresets[key].w}×{roomPresets[key].h}）</option>)}
        <option value="custom">自訂</option>
      </select></label>
      {choice === 'custom' && (['w', 'h'] as const).map(axis =>
        <GridNumber key={room.id + axis} label={axis === 'w' ? '寬（格）' : '深（格）'} value={size[axis]} min={2} max={maxRoomSide}
          onValue={n => change(room.id, { size: { ...size, [axis]: n } })}/>)}
      {(['x', 'y'] as const).map(axis =>
        <GridNumber key={room.id + axis} label={axis === 'x' ? '起點欄（從 0 起）' : '起點列（從 0 起）'} value={room[axis]} min={0} max={maxRoomOrigin}
          onValue={n => change(room.id, { origin: { x: room.x, y: room.y, [axis]: n } })}/>)}
      <button type="button" onClick={() => change(room.id, { origin: undefined })}>自動安排這間房</button>
    </div>
  </details>;
}

