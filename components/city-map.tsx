import { cityMapLayout, type MapTraveler } from '@/lib/city-map-layout';
import type { World } from '@/lib/world';

type Selection = { selected: string; onSelect: (id: string) => void };

function PersonButton({ person, description, label, selected, onSelect }: Selection & {
  person: { id: string; name: string }; description: string; label?: string;
}) {
  return <button type="button" className="city-map-person" title={description} aria-label={description}
    aria-pressed={selected === person.id} onClick={() => onSelect(person.id)}>{label ?? person.name}</button>;
}

export default function CityMap({ world, placeId, onPlace, ...selection }: Selection & {
  world: World; placeId: string; onPlace: (id: string) => void;
}) {
  const { nodes, roads, unlocated, width, height } = cityMapLayout(world);
  const travelerButton = (person: MapTraveler) => <PersonButton key={person.id} person={person}
    description={person.name + ' · 前往' + person.destination} {...selection}/>;
  return <section className="city-map-panel" aria-label="城市簡圖">
    <h3>城市簡圖</h3>
    <div className="city-map-scroll">
      <div className="city-map-diagram" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true">
          {roads.map(({ from, to, x }) => {
            const start = from.y + from.height / 2, end = to.y + to.height / 2;
            return <g key={from.id + '/' + to.id}>
              <path d={`M ${from.x + from.width} ${start} H ${x} V ${end} H ${to.x + to.width}`}/>
              <circle cx={x} cy={start} r={3}/><circle cx={x} cy={end} r={3}/>
            </g>;
          })}
        </svg>
        {roads.map(({ from, to, x, y, minutes, travelers }) => {
          const endpoints = from.name + ' ↔ ' + to.name;
          return <div className="city-map-road" key={from.id + '/' + to.id} role="group" aria-label={endpoints}
            title={endpoints} style={{ left: x, top: y }}>
            <span>{minutes} 分鐘</span>
            {travelers.map(travelerButton)}
          </div>;
        })}
        {nodes.map(node => <div className="city-map-node" key={node.id} role="group" aria-label={node.name}
          data-current={placeId === node.id} style={{ left: node.x, top: node.y, width: node.width, height: node.height }}>
          <button type="button" className="city-map-place" data-place-id={node.id} aria-label={'觀看' + node.name}
            aria-current={placeId === node.id ? 'location' : undefined} title={node.name} onClick={() => onPlace(node.id)}>{node.name}</button>
          {node.people.map(person => <PersonButton key={person.id} person={person}
            description={person.name + ' · ' + node.name} {...selection}/>)}
        </div>)}
      </div>
    </div>
    {!!unlocated.length && <div className="city-map-unknown" role="group" aria-label="路線不明的旅客">
      <span>途中 · 路線不明</span>
      {unlocated.map(person => <PersonButton key={person.id} person={person} label={person.name + ' → ' + person.destination}
        description={person.name + ' · 前往' + person.destination} {...selection}/>)}
    </div>}
  </section>;
}
