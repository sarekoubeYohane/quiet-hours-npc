'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { CardAppearance } from '@/lib/character-cards';
import { assetsForCharacter } from '@/lib/character-assets';

const CardAppearances = createContext<Record<string, CardAppearance>>({});

export function CharacterAppearanceProvider({ appearances, children }: { appearances: Record<string, CardAppearance>; children: ReactNode }) {
  return <CardAppearances.Provider value={appearances}>{children}</CardAppearances.Provider>;
}

export function useCharacterAssets(id: string, sourceId?: string) {
  const appearances = useContext(CardAppearances);
  return assetsForCharacter(id, sourceId, sourceId && Object.hasOwn(appearances, sourceId) ? appearances[sourceId] : undefined);
}
