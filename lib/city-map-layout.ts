import type { Character, World } from './world';
import { worldLocations } from './world-configuration';
import { cityMapSlots, type CityMapPosition } from './city-map-positions';

type Person = Pick<Character, 'id' | 'name'>;
export type MapTraveler = Person & { destination: string };
type CityNode = { id: string; name: string; people: Person[]; x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
type CityRoad = Point & { from: CityNode; to: CityNode; minutes: number; travelers: MapTraveler[]; points: Point[] };

const inset = 8;
const nodeWidth = 120;
const laneWidth = 92;
const centerY = (node: CityNode) => node.y + node.height / 2;

// 節點與每條道路的折線位置只給觀察頁使用；步行時間與距離無關。
export function cityMapLayout(world: Pick<World, 'configuration' | 'characters'>, positions?: CityMapPosition[]) {
  return projectCityMap(worldLocations(world), world.configuration?.walks ?? [], world.characters, positions);
}

export function projectCityMap(places: readonly { id: string; name: string }[],
  walks: readonly { locations: [string, string]; minutes: number | null }[],
  characters: readonly Pick<Character, 'id' | 'name' | 'location' | 'plan'>[], positions?: CityMapPosition[]) {
  const nodes: CityNode[] = places.map(({ id, name }) => ({
    id, name, people: [], x: inset, y: 0, width: nodeWidth, height: 0,
  }));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const roads: CityRoad[] = [];
  for (const walk of walks) {
    const [a, b] = walk.locations;
    const from = byId.get(a), to = byId.get(b);
    // 開局的 null 是「不可步行」，移動規則也不將它視為道路。
    if (from && to && from !== to && walk.minutes != null) roads.push({ from, to, minutes: walk.minutes, travelers: [], x: 0, y: 0, points: [] });
  }
  const unlocated: MapTraveler[] = [];
  for (const { id, name, location, plan } of characters) {
    if (plan?.journey) {
      const target = plan.journey.location;
      const road = roads.find(({ from, to }) => (from.id === location && to.id === target) || (to.id === location && from.id === target));
      const traveler = { id, name, destination: byId.get(target)?.name ?? '未知目的地' };
      (road?.travelers ?? unlocated).push(traveler);
    } else {
      byId.get(location)?.people.push({ id, name });
    }
  }

  // 以各站右邊的獨立直線標道路。在路口重疊的路段分到不同欄，錯開時間與人物標示。
  const gap = Math.max(18, ...roads.map(road => 18 + road.travelers.length * 24));
  let bottom = inset;
  for (const node of nodes) {
    node.y = bottom;
    node.height = 38 + node.people.length * 24;
    bottom += node.height + gap;
  }
  const slotSize = { width: nodeWidth + laneWidth, height: Math.max(38, ...nodes.map(node => node.height)) + gap + 16 };
  if (positions?.some(p => byId.has(p.placeId))) {
    const slots = cityMapSlots(places, positions);
    for (const node of nodes) {
      const slot = slots.get(node.id)!;
      node.x = inset + slot.x * slotSize.width;
      node.y = inset + slot.y * slotSize.height;
    }
    const extent = positionCustomRoads(nodes, roads);
    return { nodes, roads, unlocated, slotSize, ...extent };
  }
  const lanes: { start: number; end: number }[][] = [];
  for (const road of roads) {
    const start = Math.min(centerY(road.from), centerY(road.to)), end = Math.max(centerY(road.from), centerY(road.to));
    let lane = lanes.findIndex(intervals => intervals.every(span => span.end <= start || end <= span.start));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane].push({ start, end });
    road.x = inset + nodeWidth + (lane + 0.5) * laneWidth + 8;
    road.y = (start + end) / 2;
    road.points = [{ x: road.from.x + road.from.width, y: centerY(road.from) }, { x: road.x, y: centerY(road.from) },
      { x: road.x, y: centerY(road.to) }, { x: road.to.x + road.to.width, y: centerY(road.to) }];
  }
  return { nodes, roads, unlocated, slotSize, width: inset * 2 + nodeWidth + lanes.length * laneWidth + 8,
    height: bottom - gap + inset };
}

// 自選方位的道路連到實際節點。分鐘與人物優先放在線段上；中間有節點或其他標示時找附近的空位。
function positionCustomRoads(nodes: CityNode[], roads: CityRoad[]) {
  const width = Math.max(...nodes.map(node => node.x + node.width)) + inset;
  let height = Math.max(...nodes.map(node => node.y + node.height)) + inset;
  const occupied = nodes.map(node => ({ x: node.x, y: node.y, width: node.width, height: node.height }));
  for (const road of roads) {
    const from = { x: road.from.x + nodeWidth / 2, y: centerY(road.from) }, to = { x: road.to.x + nodeWidth / 2, y: centerY(road.to) };
    const badgeWidth = 84, badgeHeight = 22 + road.travelers.length * 24;
    const fits = (x: number, y: number) => x >= badgeWidth / 2 && x <= width - badgeWidth / 2 && y >= badgeHeight / 2 &&
      occupied.every(r => x + badgeWidth / 2 < r.x || x - badgeWidth / 2 > r.x + r.width ||
        y + badgeHeight / 2 < r.y || y - badgeHeight / 2 > r.y + r.height);
    const spots = [0, -24, 24, -48, 48].flatMap(offset => [.5, .35, .65, .2, .8].map(fraction => ({
      x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction + offset,
    })));
    const label = spots.find(p => fits(p.x, p.y)) ?? { x: width / 2, y: height + badgeHeight / 2 + inset };
    road.x = label.x; road.y = label.y; road.points = [from, label, to];
    occupied.push({ x: label.x - badgeWidth / 2, y: label.y - badgeHeight / 2, width: badgeWidth, height: badgeHeight });
    height = Math.max(height, label.y + badgeHeight / 2 + inset);
  }
  return { width, height };
}
