import { cityLimits } from './city-draft';

export type CityMapPosition = { placeId: string; x: number; y: number };
export const cityMapSide = cityLimits.places;

// 草稿只存拖過的格子；其餘場所盡量留在原來的自動排列欄。
export function cityMapSlots(places: readonly { id: string }[], saved: readonly CityMapPosition[] = []) {
  const slots = new Map<string, CityMapPosition>();
  const occupied = new Set<string>();
  for (const slot of saved) {
    const key = slot.x + ',' + slot.y;
    if (places.some(place => place.id === slot.placeId) && !slots.has(slot.placeId) && !occupied.has(key)) {
      slots.set(slot.placeId, slot);
      occupied.add(key);
    }
  }
  for (const [index, place] of places.entries()) {
    if (slots.has(place.id)) continue;
    let y = index;
    if (occupied.has('0,' + y)) y = 0;
    while (occupied.has('0,' + y)) y++;
    slots.set(place.id, { placeId: place.id, x: 0, y });
    occupied.add('0,' + y);
  }
  return slots;
}
