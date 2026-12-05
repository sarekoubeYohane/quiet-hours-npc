import manifest from '@/public/characters/manifest.json';
import { exampleCardAssetKeys } from './example-content';

/** Approved #88 artwork, keyed by saved-world IDs; manifest is the shared contract. */
export type WalkingSheet = { src: string; width: number; height: number; frames: number; columns: number; rows: number; direction: 'front-three-quarter' };
export type CharacterAsset = { pixel: string; walk?: WalkingSheet; portrait: string; avatar: string; master: string; source: string; fallback: 'initial' };

function readWalkingSheet(value: unknown, pixel: { width: number; height: number }): WalkingSheet | undefined {
  if (!value || typeof value !== 'object') return;
  const sheet = value as Partial<WalkingSheet>;
  const { src, width, height, frames, columns, rows, direction } = sheet;
  const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
  if (!src || typeof src !== 'string' || direction !== 'front-three-quarter' || !positive(width) || !positive(height) ||
      !positive(columns) || !positive(rows) || !positive(frames) || frames < 2 || frames > rows * columns ||
      width % columns || height % rows || width / columns * pixel.height !== height / rows * pixel.width) return;
  return { src, width, height, frames, columns, rows, direction };
}
export const characterAssets: Record<string, CharacterAsset> = Object.fromEntries(
  Object.entries(manifest.characters).map(([id, asset]) => [id, {
    pixel: asset.pixel.src, walk: readWalkingSheet('walk' in asset ? asset.walk : undefined, asset.pixel), portrait: asset.portrait.src,
    avatar: asset.avatar.src, master: asset.master.src,
    source: 'GPT ImageGen；2026-10-16 使用者選定之外觀，來源與衍生規格見角色素材文件',
    fallback: 'initial' as const,
  }]),
);
const byKey = (key: string | undefined) => key && Object.hasOwn(characterAssets, key) ? characterAssets[key] : undefined;
/** An author's selected look takes precedence. Legacy characters and example cards retain their original artwork. */
export function assetsForCharacter(id: string, sourceId?: string, appearanceKey?: string): CharacterAsset | undefined {
  return byKey(appearanceKey) ?? byKey(id) ?? byKey(sourceId) ?? byKey(sourceId && Object.hasOwn(exampleCardAssetKeys, sourceId) ? exampleCardAssetKeys[sourceId] : undefined);
}
