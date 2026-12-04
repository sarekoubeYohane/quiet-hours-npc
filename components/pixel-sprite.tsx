'use client';

import { useState } from 'react';
import { assetsForCharacter } from '@/lib/character-assets';

export function PixelSprite({ id, className = '', name, sourceId, canWalk }: { id: string; className?: string; name?: string; sourceId?: string; canWalk?: boolean }) {
  const [failedSrc, setFailedSrc] = useState('');
  // World IDs come first; a card ID lets artwork made for a character card show up in every world that uses it.
  const asset = assetsForCharacter(id, sourceId);
  const src = asset?.pixel, walk = canWalk && asset?.walk;
  return <span className={`pixel-sprite ${className}`} aria-hidden="true" data-asset-character={id} data-asset-use="pixel">
    {!src || failedSrc === src ? <span className={`pixel-sprite-fallback ${name ? 'is-initial' : ''}`}>{[...(name || id)][0]?.toUpperCase()}</span> : <img src={src} alt="" draggable={false} onError={() => setFailedSrc(src)}/>}
    {walk && <span className="place-walk-frames"><img src={walk.src} width={walk.width} height={walk.height}
      data-frames={walk.frames} data-columns={walk.columns} data-rows={walk.rows} draggable={false} alt=""
      style={{ width: walk.columns * 100 + '%', height: walk.rows * 100 + '%' }}/></span>}
  </span>;
}
