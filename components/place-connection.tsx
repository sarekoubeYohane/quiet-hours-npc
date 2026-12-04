import { cellBox, type Cell } from '@/lib/place-layout';
import type { MapConnection } from '@/lib/place-connections';

export const connectionStateLabels = { open: '開啟', closed: '關閉', blocked: '堵住' } as const;

function position(point: Cell) {
  const { left, top } = cellBox(point);
  return { left, top };
}

export function PlaceConnection({ connection }: { connection: MapConnection }) {
  const { name, state } = connection;
  const label = [name, connection.kind === 'door' ? '門' : '小路', connectionStateLabels[state]].join(' · ');
  if (connection.kind === 'door') return <span role="img" aria-label={label} title={label}
    className="place-door" data-state={state} data-axis={connection.axis} style={position(connection.at)} />;

  const { points } = connection;
  return <span className="place-path" role="img" aria-label={label} title={label} data-state={state}>
    {points.slice(1).map((to, i) => {
      const from = points[i], vertical = from.x === to.x;
      const box = cellBox({ x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) });
      return <i aria-hidden="true" key={i} className="place-path-segment" data-axis={vertical ? 'vertical' : 'horizontal'}
        style={{ left: box.left, top: box.top, ...(vertical ? { height: box.height } : { width: box.width }) }} />;
    })}
    {[points[0], points[points.length - 1]].map((p, i) => <i key={i} className="place-path-end" style={position(p)} aria-hidden="true">
      {state === 'blocked' ? '×' : state === 'closed' ? '−' : '•'}
    </i>)}
  </span>;
}
