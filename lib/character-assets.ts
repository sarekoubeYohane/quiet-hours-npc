import manifest from '@/public/characters/manifest.json';
import { exampleCardAssetKeys } from './example-content';

/** The manifest describes the artwork available for each look. */
export type WalkingSheet = { src: string; width: number; height: number; frames: number; columns: number; rows: number; direction: 'front-three-quarter' };
export type CharacterAsset = { displayName: string; pixel: string; walk?: WalkingSheet; portrait?: string; avatar?: string; master?: string; source: string; fallback: 'initial' };
type ManifestCharacter = {
  displayName: string;
  pixel: { src: string; width: number; height: number };
  walk?: unknown;
  portrait?: { src: string };
  avatar?: { src: string };
  master?: { src: string };
  source?: string;
};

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
const registered: Record<string, ManifestCharacter> = manifest.characters;
export const characterAssets: Record<string, CharacterAsset> = Object.fromEntries(
  Object.entries(registered).map(([id, asset]) => [id, {
    displayName: asset.displayName,
    pixel: asset.pixel.src, walk: readWalkingSheet(asset.walk, asset.pixel),
    portrait: asset.portrait?.src, avatar: asset.avatar?.src, master: asset.master?.src,
    source: asset.source ?? 'GPT ImageGen；2026-10-16 使用者選定之外觀，來源與衍生規格見角色素材文件',
    fallback: 'initial' as const,
  }]),
);
const byKey = (key: string | undefined) => key && Object.hasOwn(characterAssets, key) ? characterAssets[key] : undefined;
/** An author's selected look takes precedence. Legacy characters and example cards retain their original artwork. */
export function assetsForCharacter(id: string, sourceId?: string, appearanceKey?: string): CharacterAsset | undefined {
  return byKey(appearanceKey) ?? byKey(id) ?? byKey(sourceId) ?? byKey(sourceId && Object.hasOwn(exampleCardAssetKeys, sourceId) ? exampleCardAssetKeys[sourceId] : undefined);
}
