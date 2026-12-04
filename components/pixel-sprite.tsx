'use client';

import { useState } from 'react';
import { useCharacterAssets } from './character-appearance';

export function PixelSprite({ id, className = '', name, sourceId }: { id: string; className?: string; name?: string; sourceId?: string }) {
  const [failedSrc, setFailedSrc] = useState('');
  const src = useCharacterAssets(id, sourceId)?.pixel;
  return <span className={`pixel-sprite ${className}`} aria-hidden="true" data-asset-character={id} data-asset-use="pixel">
    {!src || failedSrc === src ? <span className={`pixel-sprite-fallback ${name ? 'is-initial' : ''}`}>{[...(name || id)][0]?.toUpperCase()}</span> : <img src={src} alt="" draggable={false} onError={() => setFailedSrc(src)}/>}
  </span>;
}
