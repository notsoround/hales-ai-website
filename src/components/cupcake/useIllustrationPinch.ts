import { useLayoutEffect, useRef, type PointerEvent } from 'react';

type Point = { x: number; y: number };
type Area = { current: HTMLDivElement | null };

export function useIllustrationPinch(area: Area, zoom: number, setZoom: (zoom: number) => void) {
  const points = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; scale: number; anchor: Point } | null>(null);
  const scrollTarget = useRef<Point | null>(null);

  useLayoutEffect(() => {
    if (scrollTarget.current) {
      area.current?.scrollTo(scrollTarget.current.x, scrollTarget.current.y);
      scrollTarget.current = null;
    }
  }, [area, zoom]);

  function geometry(el: HTMLDivElement) {
    const [a, b] = points.current.values();
    const rect = el.getBoundingClientRect();
    return {
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top,
    };
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'touch' || points.current.size >= 2) return;
    const el = event.currentTarget;
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    el.setPointerCapture(event.pointerId);
    if (points.current.size === 2) {
      const { distance, x, y } = geometry(el);
      pinch.current = {
        distance, scale: zoom,
        anchor: { x: (el.scrollLeft + x) / zoom, y: (el.scrollTop + y) / zoom },
      };
    }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const previous = points.current.get(event.pointerId);
    if (!previous) return;
    const el = event.currentTarget;
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const start = pinch.current;
    if (start && points.current.size === 2) {
      const { distance, x, y } = geometry(el);
      const scale = Math.min(3, Math.max(1, start.scale * distance / start.distance));
      const next = { x: start.anchor.x * scale - x, y: start.anchor.y * scale - y };
      if (scale === zoom) el.scrollTo(next.x, next.y);
      else {
        scrollTarget.current = next;
        setZoom(scale);
      }
    } else if (zoom > 1) {
      el.scrollBy(previous.x - event.clientX, previous.y - event.clientY);
    }
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    if (points.current.delete(event.pointerId)) pinch.current = null;
  }
  return { onPointerDown: down, onPointerMove: move, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end };
}
