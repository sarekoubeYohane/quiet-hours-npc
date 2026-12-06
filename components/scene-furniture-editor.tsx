'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { placeRoomObjects, type Rect } from '@/lib/place-layout';
import { artChoices, defaultRoomSize, type TemplatePresentation } from '@/lib/scene-presentation';
import { floorArt, objectArt, wallArt } from '@/lib/scene-assets';

type Props = {
  rooms: { id: string; name: string }[];
  objects: { id: string; name: string; roomId: string }[];
  presentation?: TemplatePresentation;
  onChange: (value: TemplatePresentation) => void;
};

function ArtChoice({ label, choices, value, change }: {
  label: string; choices: string[]; value?: string; change: (code?: string) => void;
}) {
  return <label>{label}<select aria-label={label} value={value ?? ''} onChange={event => change(event.target.value || undefined)}>
    <option value="">通用圖</option>{choices.map(code => <option key={code}>{code}</option>)}
  </select></label>;
}

export default function SceneFurnitureEditor({ rooms, objects, presentation = {}, onChange }: Props) {
  const [roomId, selectRoom] = useState('');
  const [itemId, selectItem] = useState('');
  const board = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const room = rooms.find(room => room.id === roomId) ?? rooms[0];
  if (!room) return null;
  const furniture = objects.filter(object => object.roomId === room.id);
  const item = furniture.find(object => object.id === itemId) ?? furniture[0];
  const material = presentation.rooms?.[room.id] ?? {};
  const size = material.size ?? defaultRoomSize;
  const settings = item && presentation.objects?.[item.id];
  const layout = placeRoomObjects(furniture.map(object => object.id), 0, {
    room: () => material, object: id => ({ ...presentation.objects?.[id], regionId: room.id }),
  }, room.id);
  const gridBox = ({ x, y, w, h }: Rect) => ({
    left: 100 * x / size.w + '%', top: 100 * y / layout.h + '%', width: 100 * w / size.w + '%', height: 100 * h / layout.h + '%',
  });
  const selected = layout.objects.find(object => object.id === item?.id);
  function setMaterial(update: typeof material) {
    onChange({ ...presentation, rooms: { ...presentation.rooms, [room.id]: { ...material, ...update } } });
  }
  function setObject(id: string, update: NonNullable<TemplatePresentation['objects']>[string]) {
    onChange({ ...presentation, objects: { ...presentation.objects, [id]: { ...presentation.objects?.[id], ...update } } });
  }
  function drop(event: PointerEvent<HTMLButtonElement>, id: string) {
    const initial = start.current;
    if (!initial || initial.pointerId !== event.pointerId || !board.current) return;
    start.current = null;
    if (Math.hypot(event.clientX - initial.x, event.clientY - initial.y) < 4) return;
    const rect = board.current.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * size.w);
    const y = Math.floor((event.clientY - rect.top) / rect.height * layout.h);
    setObject(id, { cell: { x, y } });
  }
  const floor = floorArt(material.floor), wall = material.outdoor ? undefined : wallArt(material.wall);
  return <details className="scene-furniture-editor">
    <summary>房間材質與家具擺設（選填）</summary>
    <div className="scene-template-controls">
      <label>擺設房間<select value={room.id} onChange={event => selectRoom(event.target.value)}>
        {rooms.map((room, i) => <option key={room.id} value={room.id}>{room.name || '房間 ' + (i + 1)}</option>)}
      </select></label>
      <ArtChoice label="地板圖" choices={artChoices.floors} value={material.floor} change={floor => setMaterial({ floor })}/>
      <label><input type="checkbox" checked={!!material.outdoor} onChange={event => setMaterial({ outdoor: event.target.checked || undefined })}/>戶外分區（無矮牆）</label>
      {!material.outdoor && <ArtChoice label="矮牆圖" choices={artChoices.walls} value={material.wall} change={wall => setMaterial({ wall })}/>}
    </div>
    {layout.h > size.h && <p className="hint">家具超過選定尺寸。第 {size.h + 1} 列起由系統自動安置；可放大房間來手動擺放這些格子。</p>}
    <div ref={board} className="scene-furniture-grid" aria-label={room.name + '的擺設'} style={{
      aspectRatio: size.w + '/' + layout.h, backgroundSize: (100 / size.w) + '% ' + (100 / layout.h) + '%' + ', ' + (100 / size.w) + '% ' + (100 / layout.h) + '%' + (floor ? ', 128px 128px' : ''),
      backgroundImage: 'linear-gradient(to right, #818594 1px, transparent 1px), linear-gradient(to bottom, #818594 1px, transparent 1px)' + (floor ? ', url(' + floor.src + ')' : ''),
    }}>
      {material.rug && <span className="place-room-rug" aria-hidden="true" style={gridBox(material.rug)}/>}
      {wall && <span className="scene-furniture-wall" style={{ backgroundImage: 'url(' + wall.src + ')' }}/>}
      {layout.objects.map(placed => {
        const object = furniture.find(object => object.id === placed.id)!;
        const asset = objectArt(placed.art);
        return <button type="button" key={placed.id} aria-label={'擺放' + object.name} aria-pressed={placed.id === item?.id}
          onClick={() => selectItem(placed.id)}
          onPointerDown={event => { if (event.button !== 0) return; selectItem(placed.id); start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerUp={event => drop(event, placed.id)} onPointerCancel={() => { start.current = null; }}
          style={gridBox(placed)}>
          {asset && <img alt="" draggable={false} src={asset.src({})} style={{ transform: placed.flipped ? 'scaleX(-1)' : undefined }}/>}
          <span>{object.name || '物件'}</span>
        </button>;
      })}
    </div>
    {item && selected && <div className="scene-template-controls">
      <label>要擺放的物件<select value={item.id} onChange={event => selectItem(event.target.value)}>
        {furniture.map(object => <option key={object.id} value={object.id}>{object.name || '物件'}</option>)}
      </select></label>
      <ArtChoice label="物件圖" choices={artChoices.objects} value={settings?.art} change={art => setObject(item.id, { art })}/>
      <label><input type="checkbox" checked={!!settings?.flipped} onChange={event => setObject(item.id, { flipped: event.target.checked })}/>水平翻轉</label>
      {(['x', 'y'] as const).map(axis => <label key={axis}>{axis === 'x' ? '格子欄' : '格子列'}<input type="number"
        value={(settings?.cell ?? selected)[axis] + 1} onChange={event => {
          if (event.target.value !== '') setObject(item.id, { cell: { x: selected.x, y: selected.y, ...settings?.cell, [axis]: Number(event.target.value) - 1 } });
        }}/></label>)}
      <button type="button" onClick={() => setObject(item.id, { cell: undefined })}>自動擺放</button>
    </div>}
  </details>;
}

