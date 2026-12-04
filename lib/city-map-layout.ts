import type { Character, World } from './world';
import { worldLocations } from './world-configuration';

type Person = Pick<Character, 'id' | 'name'>;
export type MapTraveler = Person & { destination: string };
type CityNode = { id: string; name: string; people: Person[]; x: number; y: number; width: number; height: number };
type CityRoad = { from: CityNode; to: CityNode; minutes: number; travelers: MapTraveler[]; x: number; y: number };

const inset = 8;
const nodeWidth = 120;
const laneWidth = 92;
const centerY = (node: CityNode) => node.y + node.height / 2;

// 節點與每條道路的折線位置只給觀察頁使用；步行時間與距離無關。
export function cityMapLayout(world: Pick<World, 'configuration' | 'characters'>) {
  const nodes: CityNode[] = worldLocations(world).map(({ id, name }) => ({
    id, name, people: [], x: inset, y: 0, width: nodeWidth, height: 0,
  }));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const roads: CityRoad[] = [];
  for (const walk of world.configuration?.walks ?? []) {
    const [a, b] = walk.locations;
    const from = byId.get(a), to = byId.get(b);
    // 開局的 null 是「不可步行」，移動規則也不將它視為道路。
    if (from && to && from !== to && walk.minutes != null) roads.push({ from, to, minutes: walk.minutes, travelers: [], x: 0, y: 0 });
  }
  const unlocated: MapTraveler[] = [];
  for (const { id, name, location, plan } of world.characters) {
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
  const lanes: { start: number; end: number }[][] = [];
  for (const road of roads) {
    const start = Math.min(centerY(road.from), centerY(road.to)), end = Math.max(centerY(road.from), centerY(road.to));
    let lane = lanes.findIndex(intervals => intervals.every(span => span.end <= start || end <= span.start));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane].push({ start, end });
    road.x = inset + nodeWidth + (lane + 0.5) * laneWidth + 8;
    road.y = (start + end) / 2;
  }
  return { nodes, roads, unlocated, width: inset * 2 + nodeWidth + lanes.length * laneWidth + 8,
    height: bottom - gap + inset };
}
