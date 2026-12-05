'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { observedActivityStatus } from '@/lib/observed-activity';
import { placeLayout } from '@/lib/place-layout';
import type { SceneViewSource } from '@/lib/scene-assets';
import type { World } from '@/lib/world';
import { worldLocations } from '@/lib/world-configuration';
import { connectionStateLabels } from './place-connection';
import { PixelSprite } from './pixel-sprite';
import PlaceMap from './place-map';
import CityMap from './city-map';
import type { CityMapPosition } from '@/lib/city-map-positions';

const views = [['map', '俯視圖'], ['list', '清單']] as const;

// 自訂城市的場所畫面：預設是俯視圖，可切回文字清單（#438）。沒有城市設定的舊世界不走這裡。
export default function PlaceScene({ accountScope, world, selected, onSelect, onPlayingChange, mapPositions }: {
  accountScope?: string; world: World; selected: string; onSelect: (id: string) => void; onPlayingChange?: (playing: boolean) => void; mapPositions?: CityMapPosition[];
}) {
  const [placeId, setPlaceId] = useState('');
  const [view, setView] = useState<typeof views[number][0]>('map');
  const [library, setLibrary] = useState<{ owner: string; templates: SceneViewSource[] }>();
  const needsLibrary = Object.values(world.configuration?.sceneSources ?? {}).some(source => !source.shared);
  useEffect(() => {
    if (!accountScope || !needsLibrary) return;
    const controller = new AbortController();
    const owner = 'account-operations:' + accountScope;
    async function load() {
      const response = await fetch('/api/scene-templates?accountScope=' + encodeURIComponent(owner), { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) return;
      const body = await response.json() as { accountScope?: string; templates?: SceneViewSource[] };
      if (!controller.signal.aborted && body.accountScope === owner && Array.isArray(body.templates)) setLibrary({ owner, templates: body.templates });
    }
    void load().catch(() => {}); // A missing library leaves the live world visible with automatic placement.
    return () => controller.abort();
  }, [accountScope, needsLibrary]);
  const places = worldLocations(world);
  const place = places.find(item => item.id === placeId) ?? places[0];
  if (!place) return null;
  // 兩種檢視都以同一份配置決定誰在哪個房間。
  const layout = placeLayout(world, place.id, library?.owner === 'account-operations:' + accountScope ? library.templates : undefined);
  const travelers = world.characters.filter(person => person.plan?.journey);
  return <div className="city-scene-layout">
    {view === 'map' ? <CityMap world={world} placeId={place.id} onPlace={setPlaceId} selected={selected} onSelect={onSelect} positions={mapPositions}/>
      : <nav className="city-place-list" aria-label="觀看場所">
        {places.map(item => <button key={item.id} type="button" data-place-id={item.id} aria-label={'觀看' + item.name}
          aria-current={item.id === place.id ? 'location' : undefined} onClick={() => setPlaceId(item.id)}>{item.name}</button>)}
      </nav>}
    <section className="city-observation-scene" aria-label="目前觀看場所">
      <div className="place-scene-heading">
        <h2>{place.name}</h2>
        <div className="place-view-switch" role="group" aria-label="場所檢視方式">
          {views.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
        </div>
      </div>
      {view === 'map' ? <PlaceMap key={place.id} world={world} layout={layout} placeId={place.id} selected={selected} onSelect={onSelect} onPlayingChange={onPlayingChange}/>
        : <div className="city-scene-objects" aria-label="場所文字物件">
          {layout.rooms.map(room => {
            const occupants = layout.characters.filter(cell => cell.roomId === room.id)
              .flatMap(cell => world.characters.filter(person => person.id === cell.id));
            const objects = world.objects?.filter(object => object.region === room.id && object.lifecycle === 'active' && object.holder === null);
            return <section className="pixel-location" key={room.id} aria-label={room.name}>
              <h3>{room.name}</h3>
              <div>{occupants.map(person => <button key={person.id} type="button" onClick={() => onSelect(person.id)}
                aria-pressed={selected === person.id} className={selected === person.id ? 'active' : ''} style={{ '--character-color': person.color } as CSSProperties}>
                <PixelSprite id={person.id} name={person.name} sourceId={person.profileSource?.id}/><strong>{person.name}</strong>
                <small>{room.name} · {observedActivityStatus(world, person)}</small>
              </button>)}
                {!occupants.length && <span className="empty-place">此刻沒有人</span>}
              </div>
              {!!objects?.length && <ul>{objects.map(object => <li key={object.id}>
                {object.label}{Object.entries(object.state).map(([key, value]) => <small key={key}> · {key}：{value}</small>)}
              </li>)}</ul>}
            </section>;
          })}
        </div>}
      {!!layout.connections.length && <div className="map-door-status">{layout.connections.map(link => <span key={link.id}>
        {link.name}：{connectionStateLabels[link.state]}
      </span>)}</div>}
    </section>
    {view === 'list' && !!travelers.length && <section className="city-travel-list" aria-label="移動途中">
      <h3>移動途中</h3>
      <ul>{travelers.map(person => <li key={person.id}>
        <button type="button" onClick={() => onSelect(person.id)} aria-pressed={selected === person.id}>
          {person.name} · 前往{places.find(item => item.id === person.plan?.journey?.location)?.name ?? '未知目的地'}
        </button>
      </li>)}</ul>
    </section>}
  </div>;
}
