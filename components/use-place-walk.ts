'use client';

import { useLayoutEffect, useRef } from 'react';
import { cellBox, type Cell, type PlaceLayout } from '@/lib/place-layout';
import { placeWalks, type PlaceWalk } from '@/lib/place-walk';
import type { World } from '@/lib/world';

function frame(p: Cell, layer: number): Keyframe {
  const { left, top } = cellBox(p);
  return { left: left + 'px', top: top + 'px', zIndex: Math.max(0, Math.floor(p.y)) + layer };
}

function animateMove(actor: HTMLElement, held: HTMLElement | null, walk: PlaceWalk) {
  const points = walk.points;
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const length = distances[distances.length - 1];
  // 距離只決定各畫格在時間軸上的比例；長路線加速走完，每筆步行最多兩秒。
  const duration = walk.kind === 'fade' ? 420 : Math.min(2000, Math.max(1, length) * 110);
  const offsets = distances.map(d => length ? d / length : 1);
  const frames = (z: number): Keyframe[] => walk.kind === 'walk'
    ? points.map((p, i) => ({ ...frame(p, z), offset: offsets[i] }))
    : [{ ...frame(points[0], z), opacity: 1, offset: 0 }, { ...frame(points[0], z), opacity: 0, offset: .5 },
      { ...frame(points[1], z), opacity: 0, offset: .5 }, { ...frame(points[1], z), opacity: 1, offset: 1 }];
  const animations = [actor.animate(frames(1), { duration })];
  if (held) animations.push(held.animate(frames(2), { duration }));
  const sprite = actor.querySelector<HTMLElement>('.pixel-sprite');
  if (walk.kind === 'walk' && sprite) {
    const standing = sprite.firstElementChild;
    const sheet = sprite.querySelector<HTMLImageElement>('.place-walk-frames img');
    let facingLayer: Element | null = standing?.tagName === 'IMG' ? standing : null;
    if (sheet?.complete && sheet.naturalWidth === Number(sheet.getAttribute('width')) &&
        sheet.naturalHeight === Number(sheet.getAttribute('height')) && sheet.parentElement && standing) {
      const frames = Number(sheet.dataset.frames), columns = Number(sheet.dataset.columns), rows = Number(sheet.dataset.rows);
      const cellFrames = Array.from({ length: frames }, (_, i) => ({
        transform: `translate(${-(i % columns) * 100 / columns}%,${-Math.floor(i / columns) * 100 / rows}%)`,
        offset: i / frames, easing: 'steps(1, end)',
      }));
      cellFrames.push({ ...cellFrames[0], offset: 1 });
      animations.push(sheet.animate(cellFrames, { duration: frames * 110, iterations: Infinity }));
      const holdOpacity = (node: Element, opacity: number) => node.animate([{ opacity }, { opacity }], { duration, fill: 'both' });
      animations.push(holdOpacity(sheet.parentElement, 1), holdOpacity(standing, 0));
      facingLayer = sheet.parentElement;
    } else {
      animations.push(sprite.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-3px)' }, { transform: 'translateY(0)' }],
        { duration: 220, iterations: Infinity }));
    }
    if (facingLayer) {
      let facing = 1;
      animations.push(facingLayer.animate(points.map((p, i) => {
        facing = Math.sign((points[i + 1]?.x ?? p.x) - p.x) || facing;
        return { transform: 'scaleX(' + facing + ')', offset: offsets[i], easing: 'steps(1, end)' };
      }), { duration }));
    }
  }
  return animations;
}

// React 持續畫已提交的終點；播放只暫時覆蓋人物與持有物的位置，取消動畫便自然回到終點。
export function usePlaceWalk(world: World, layout: PlaceLayout, placeId: string, onPlayingChange?: (playing: boolean) => void) {
  const map = useRef<HTMLDivElement>(null);
  const previous = useRef({ world, layout, placeId });
  const cancel = useRef<() => void>(() => {});
  const notify = useRef(onPlayingChange);
  useLayoutEffect(() => { notify.current = onPlayingChange; }, [onPlayingChange]);
  useLayoutEffect(() => () => cancel.current(), []);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { world, layout, placeId };
    if (map.current?.closest('[hidden]')) { cancel.current(); return; }
    if (before.world === world && before.placeId === placeId) return;
    cancel.current();
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (before.placeId !== placeId || motion.matches || document.visibilityState === 'hidden') return;
    const walks = placeWalks(before.world, world, before.layout, layout, placeId);
    if (!map.current || !walks.length) return;
    const actors = new Map([...map.current.querySelectorAll<HTMLElement>('[data-character-id]')].map(el => [el.dataset.characterId, el]));
    const held = new Map([...map.current.querySelectorAll<HTMLElement>('[data-held-items]')].map(el => [el.dataset.heldItems, el]));
    if (!walks.every(walk => actors.get(walk.actor)?.animate)) return;
    const waiting = new Map<string, Animation[]>();
    function standAt(id: string, point: Cell) {
      for (const animation of waiting.get(id) ?? []) animation.cancel();
      const stand = (el: HTMLElement, z: number) => el.animate([frame(point, z), frame(point, z)], { duration: 0, fill: 'forwards' });
      const layers = [stand(actors.get(id)!, 1)];
      const item = held.get(id);
      if (item) layers.push(stand(item, 2));
      waiting.set(id, layers);
    }
    for (const walk of walks) if (!waiting.has(walk.actor)) standAt(walk.actor, walk.points[0]);
    notify.current?.(true);
    let playing = true;
    let active: Animation[] = [];
    const finish = () => {
      if (!playing) return;
      playing = false;
      document.removeEventListener('visibilitychange', interrupted);
      motion.removeEventListener('change', interrupted);
      for (const animation of active) animation.cancel();
      for (const group of waiting.values()) for (const animation of group) animation.cancel();
      notify.current?.(false);
    };
    const interrupted = () => { if (document.hidden || motion.matches) finish(); };
    cancel.current = finish;
    document.addEventListener('visibilitychange', interrupted);
    motion.addEventListener('change', interrupted);
    async function play() {
      try {
        for (const walk of walks) {
          active = animateMove(actors.get(walk.actor)!, held.get(walk.actor) ?? null, walk);
          await active[0].finished;
          if (!playing) return;
          standAt(walk.actor, walk.points[walk.points.length - 1]);
          for (const animation of active) animation.cancel();
        }
      } catch { /* An interrupted browser animation settles to the committed snapshot. */ }
      finally { finish(); }
    }
    void play();
  });
  return map;
}
