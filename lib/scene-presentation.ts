import { z } from 'zod';
import manifest from '@/public/scene-assets/manifest.json';

export const defaultRoomSize = { w: 6, h: 5 };
const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
const cell = z.object({ x: z.number().int().safe(), y: z.number().int().safe() }).strict();
export const presentationSchema = z.object({
  rooms: z.record(identifier, z.object({ floor: identifier.optional(), wall: identifier.optional() }).strict()).optional(),
  objects: z.record(identifier, z.object({ art: identifier.optional(), cell: cell.optional(), flipped: z.boolean().optional() }).strict()).optional(),
}).strict();
export type TemplatePresentation = z.infer<typeof presentationSchema>;
type Scene = { rooms: { id: string; name: string }[]; objects: { id: string; name: string; roomId: string }[]; presentation?: TemplatePresentation };
export const artChoices = { floors: Object.keys(manifest.floors), walls: Object.keys(manifest.walls), objects: Object.keys(manifest.objects) };

export function presentationIssue({ rooms, objects, presentation }: Scene) {
  if (!presentation) return;
  for (const [id, art] of Object.entries(presentation.rooms ?? {})) {
    const room = rooms.find(room => room.id === id);
    if (!room) return '擺設指定的房間已移除。';
    if ((art.floor && !Object.hasOwn(manifest.floors, art.floor)) || (art.wall && !Object.hasOwn(manifest.walls, art.wall)))
      return room.name + '使用的地板或牆面素材不存在。';
  }
  const occupied = new Map<string, string>();
  for (const [id, item] of Object.entries(presentation.objects ?? {})) {
    const object = objects.find(object => object.id === id);
    if (!object) return '擺設指定的物件已移除。';
    if (item.art && !Object.hasOwn(manifest.objects, item.art)) return object.name + '使用的素材不存在。';
    if (!item.cell) continue;
    const { w, d } = manifest.objects[item.art as keyof typeof manifest.objects]?.footprint ?? { w: 1, d: 1 };
    if (item.cell.x < 0 || item.cell.y < 0 || item.cell.x + w > defaultRoomSize.w || item.cell.y + d > defaultRoomSize.h)
      return object.name + '超出' + rooms.find(room => room.id === object.roomId)?.name + '的範圍。';
    for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < d; dy++) {
      const key = [object.roomId, item.cell.x + dx, item.cell.y + dy].join(':');
      const other = occupied.get(key);
      if (other) return object.name + '與' + other + '的佔格重疊。';
      occupied.set(key, object.name);
    }
  }
}

