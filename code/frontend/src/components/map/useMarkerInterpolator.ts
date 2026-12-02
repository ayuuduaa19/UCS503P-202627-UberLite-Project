import { useState, useEffect, useRef } from 'react';
import { calculateBearing } from '../../utils/telemetryStore.ts';

export interface InterpolatorOptions {
  durationMs?: number;
}

export function useMarkerInterpolator(
  targetCoords: [number, number] | null, // [lng, lat]
  options: InterpolatorOptions = {}
) {
  const durationMs = options.durationMs ?? 1500;

  const [currentCoords, setCurrentCoords] = useState<[number, number] | null>(targetCoords);
  const [bearing, setBearing] = useState<number>(0);
  const [isInterpolating, setIsInterpolating] = useState<boolean>(false);

  const prevCoordsRef = useRef<[number, number] | null>(targetCoords);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!targetCoords) {
      setCurrentCoords(null);
      prevCoordsRef.current = null;
      return;
    }

    if (!prevCoordsRef.current) {
      // First update - instant snap
      prevCoordsRef.current = targetCoords;
      setCurrentCoords(targetCoords);
      return;
    }

    const start = prevCoordsRef.current;
    const end = targetCoords;

    // If coordinates haven't changed, don't re-animate
    if (start[0] === end[0] && start[1] === end[1]) {
      return;
    }

    // Calculate heading/bearing toward new coordinate
    const targetBearing = calculateBearing(start, end);
    setBearing(targetBearing);

    let startTime: number | null = null;
    setIsInterpolating(true);

    const step = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / durationMs, 1);

      // Smooth ease-out cubic
      const ease = 1 - Math.pow(1 - progress, 3);

      const interpLng = start[0] + (end[0] - start[0]) * ease;
      const interpLat = start[1] + (end[1] - start[1]) * ease;

      setCurrentCoords([interpLng, interpLat]);

      if (progress < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        prevCoordsRef.current = end;
        setIsInterpolating(false);
      }
    };

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }
    animFrameRef.current = requestAnimationFrame(step);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [targetCoords, durationMs]);

  return {
    currentCoords,
    bearing,
    isInterpolating,
  };
}
