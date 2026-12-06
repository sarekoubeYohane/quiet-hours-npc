import { presentationIssue, presentationSchema } from './scene-presentation';
import { z } from 'zod';
import { entryRules } from './entry-rules';
import { assertBoundedState } from './adjudication-contract';
import { exampleSceneTemplates } from './example-content';
import { builtInSceneTemplates } from './built-in-scenes';

const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
const name = z.string().trim().min(1).max(80);
const objectState = z.custom<Record<string, string>>(value => {
  try {
    assertBoundedState(value);
    return true;
  } catch {
    return false;
  }
});

export const sceneTemplateDraft = z.object({
  name,
  presentation: presentationSchema.optional(),
  note: z.string().max(600),
  access: z.object({ building: z.enum(entryRules), rooms: z.record(identifier, z.enum(entryRules)) }).strict().optional(),
  rooms: z.array(z.object({ id: identifier, name }).strict()).min(1).max(20),
  connections: z.array(z.object({
    id: identifier, name, rooms: z.tuple([identifier, identifier]), state: z.enum(['open','closed','blocked']).optional(),
  }).strict()).max(40),
  objects: z.array(z.object({ id: identifier, name, roomId: identifier, state: objectState, hidden:z.boolean().optional() }).strict()).max(80),
}).strict();

export type SceneTemplateDraft = z.infer<typeof sceneTemplateDraft>;
export type SceneTemplate = SceneTemplateDraft & {
  id: string;
  version: number;
  shared: boolean;
};

// Opening drafts freeze story inputs; observers always resolve the live template separately.
export function sceneForOpening(scene: SceneTemplate): SceneTemplate {
  if (!scene.presentation) return scene;
  const story = { ...scene };
  delete story.presentation;
  return story;
}

export const sceneTemplateSave = sceneTemplateDraft.extend({
  id: identifier,
  version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
}).superRefine(({ id, version, rooms, connections, objects, access, presentation }, context) => {
  const roomIds = new Set(rooms.map(room => room.id));
  const invalid =
    (version === 0 && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) ||
    roomIds.size !== rooms.length ||
    new Set(objects.map(object => object.id)).size !== objects.length ||
    new Set(connections.map(connection => connection.id)).size !== connections.length ||
    new Set(connections.map(connection => [...connection.rooms].sort().join(':'))).size !== connections.length ||
    connections.some(({ rooms: [a, b] }) => a === b || !roomIds.has(a) || !roomIds.has(b)) ||
    objects.some(object => !roomIds.has(object.roomId)) ||
    Object.keys(access?.rooms ?? {}).some(roomId => !roomIds.has(roomId));

  const issue = presentationIssue({ rooms, objects, presentation });
  if (issue) context.addIssue({ code: z.ZodIssueCode.custom, path: ['presentation'], message: issue });
  if (invalid) context.addIssue({
    code: z.ZodIssueCode.custom,
    message: '請確認房間、連接及物件的所在房間。',
  });
});

export const sharedSceneTemplates: readonly SceneTemplate[] = [{
  id: 'default-residence',
  version: 2,
  shared: true,
  name: '住宅',
  note: '',
  presentation: {
    rooms: {
      'living-room': { floor: 'floor-wood', wall: 'wall-plaster', origin: { x: 0, y: 0 }, size: { w: 7, h: 7 } },
      bedroom: { floor: 'floor-wood', wall: 'wall-plaster', origin: { x: 7, y: 0 }, size: { w: 6, h: 7 } },
    },
    objects: {
      sofa: { art: 'sofa-back', cell: { x: 3, y: 5 } },
      table: { art: 'coffee-table', cell: { x: 3, y: 3 } },
      tv: { art: 'tv', cell: { x: 3, y: 1 } },
      bookcase: { art: 'bookshelf', cell: { x: 5, y: 2 } },
      lamp: { art: 'lamp', cell: { x: 2, y: 5 } },
      bed: { art: 'bed-single', cell: { x: 3, y: 1 } },
      nightstand: { art: 'nightstand', cell: { x: 4, y: 1 } },
      wardrobe: { art: 'wardrobe', cell: { x: 4, y: 5 } },
    },
  },
  access: { building: 'residents', rooms: {} },
  rooms: [{ id: 'living-room', name: '客廳' }, { id: 'bedroom', name: '臥室' }],
  connections: [{ id: 'bedroom-door', name: '臥室門', rooms: ['living-room', 'bedroom'] }],
  objects: [
    { id: 'bed', name: '床', roomId: 'bedroom', state: {} },
    { id: 'table', name: '小桌', roomId: 'living-room', state: {} },
    { id: 'lamp', name: '台燈', roomId: 'living-room', state: { 電源: '關閉' } },
    { id: 'sofa', name: '沙發', roomId: 'living-room', state: {} },
    { id: 'tv', name: '電視', roomId: 'living-room', state: { 電源: '關閉' } },
    { id: 'bookcase', name: '書架', roomId: 'living-room', state: {} },
    { id: 'wardrobe', name: '衣櫃', roomId: 'bedroom', state: {} },
    { id: 'nightstand', name: '床頭櫃', roomId: 'bedroom', state: {} },
  ],
}, ...builtInSceneTemplates, ...exampleSceneTemplates];
