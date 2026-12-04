'use client';

import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { fitMap, maxMapScale, moveCamera } from '@/lib/map-camera';

type Point = { x: number; y: number };
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export default function PlaceMapViewport({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  // Space for the standing sprites above the first row and names below the last row.
  const scene = { width: width + 32, height: height + 100 };
  const element = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 1, height: 1 });
  const [manual, setManual] = useState<ReturnType<typeof fitMap> | null>(null);
  const overview = fitMap(scene, viewport);
  const camera = manual ?? overview;
  const pointers = useRef(new Map<number, Point>());
  const dragged = useRef(false);
  useLayoutEffect(() => {
    const node = element.current!;
    let lastWidth = 0, lastHeight = 0;
    function measure() {
      if (!node.clientWidth || !node.clientHeight) return;
      if (node.clientWidth === lastWidth && node.clientHeight === lastHeight) return;
      lastWidth = node.clientWidth; lastHeight = node.clientHeight;
      setViewport({ width: lastWidth, height: lastHeight });
      setManual(null);
    }
    measure();
    if (!window.ResizeObserver) {
      // The observation panel may mount hidden on the analysis/profile page.
      // Revealing its ancestor changes the available size without a window resize.
      const visibility = new MutationObserver(measure);
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        visibility.observe(parent, { attributes: true, attributeFilter: ['hidden'] });
      }
      window.addEventListener('resize', measure);
      return () => { visibility.disconnect(); window.removeEventListener('resize', measure); };
    }
    const observer = new window.ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [width, height]);

  function change(from: Point, to: Point, factor: number) {
    setManual(current => moveCamera(scene, viewport, current ?? overview, from, to, factor));
  }
  function zoom(factor: number) {
    const center = { x: viewport.width / 2, y: viewport.height / 2 };
    change(center, center, factor);
  }
  function local(event: PointerEvent): Point {
    const node = element.current!;
    const rect = node.getBoundingClientRect();
    return { x: event.clientX - rect.left - node.clientLeft, y: event.clientY - rect.top - node.clientTop };
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    if (!pointers.current.size) dragged.current = false;
    pointers.current.set(event.pointerId, local(event));
    // Keep capture on the original button so a stationary tap still activates it.
    (event.target as Element).setPointerCapture(event.pointerId);
    if (pointers.current.size === 2) dragged.current = true;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    const previous = active.get(event.pointerId);
    if (!previous) return;
    const next = local(event);
    if (!dragged.current && distance(previous, next) < 4) return;
    dragged.current = true;
    const other = Array.from(active).find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const span = distance(other, previous);
      change(middle(other, previous), middle(other, next), span > 0 ? distance(other, next) / span : 1);
    } else {
      change(previous, next, 1);
    }
    active.set(event.pointerId, next);
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }
  return <>
    <div className="place-map-tools" role="group" aria-label="俯視圖縮放">
      <button type="button" disabled={camera.scale <= overview.scale} onClick={() => zoom(1 / 1.5)}>縮小</button>
      <button type="button" disabled={camera.scale >= maxMapScale} onClick={() => zoom(1.5)}>放大</button>
      <button type="button" onClick={() => setManual(null)}>回到全景</button>
    </div>
    <div ref={element} className="place-map-viewport" style={{ height: 'clamp(200px, min(' + scene.height + 'px, 55vh), 480px)' }}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onClickCapture={event => { if (dragged.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); } }}>
      <div className="place-map-surface" style={{ transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.scale + ')' }}>
        {children}
      </div>
    </div>
  </>;
}

