import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreglWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { createMapPinElement } from './MapPin';
import { getMapStyleUrl } from '../../utils/mapStyles.ts';
import './map.css';

// Ensure MapLibre web worker resolves correctly in Vite production bundle
maplibregl.setWorkerUrl(maplibreglWorkerUrl);

export interface UberMapProps {
  center?: [number, number]; // [lng, lat] - Default: Delhi NCR Connaught Place
  zoom?: number;
  pitch?: number;
  bearing?: number;
  pickupCoords?: [number, number] | null;  // [lng, lat]
  dropoffCoords?: [number, number] | null; // [lng, lat]
  driverCoords?: [number, number] | null;  // [lng, lat]
  driverBearing?: number;
  routeCoordinates?: [number, number][];   // Array of [lng, lat]
  isApproximateFallback?: boolean;
  onPickupChange?: (coords: [number, number]) => void;
  onDropoffChange?: (coords: [number, number]) => void;
  onDriverCoordsChange?: (coords: [number, number]) => void;
  draggableDriverPin?: boolean;
  interactivePins?: boolean;
  className?: string;
  theme?: 'light' | 'dark';
  enable3dBuildings?: boolean;
  nearbySupply?: Array<{ approxLat: number; approxLng: number; vehicleType?: string }>;
}

const DEFAULT_CENTER: [number, number] = [77.2167, 28.6315]; // Delhi Connaught Place [lng, lat]

export const UberMap: React.FC<UberMapProps> = ({
  center = DEFAULT_CENTER,
  zoom = 12,
  pitch = 0,
  bearing = 0,
  pickupCoords,
  dropoffCoords,
  driverCoords,
  driverBearing = 0,
  routeCoordinates,
  isApproximateFallback = false,
  onPickupChange,
  onDropoffChange,
  onDriverCoordsChange,
  draggableDriverPin = false,
  interactivePins = true,
  className = '',
  theme = 'light',
  enable3dBuildings = false,
  nearbySupply = [],
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const pickupMarkerRef = useRef<maplibregl.Marker | null>(null);
  const dropoffMarkerRef = useRef<maplibregl.Marker | null>(null);
  const driverMarkerRef = useRef<maplibregl.Marker | null>(null);
  const radarMarkersRef = useRef<maplibregl.Marker[]>([]);

  const [mapLoaded, setMapLoaded] = useState(false);
  const prevThemeRef = useRef(theme);
  const lastFittedBoundsKeyRef = useRef<string>('');
  const userInteractedRef = useRef<boolean>(false);

  // Helper to add or update route source and styling
  const setupRouteLayers = useCallback((map: maplibregl.Map) => {
    const existingSource = map.getSource('route-source') as maplibregl.GeoJSONSource | undefined;
    if (existingSource) {
      existingSource.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: routeCoordinates && routeCoordinates.length > 0 ? routeCoordinates : [],
        },
      });
      return;
    }

    map.addSource('route-source', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: routeCoordinates && routeCoordinates.length > 0 ? routeCoordinates : [],
        },
      },
    });

    // Soft casing glow layer
    map.addLayer({
      id: 'route-casing',
      type: 'line',
      source: 'route-source',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': theme === 'dark' ? '#15370D' : '#FFF2B4',
        'line-width': 6.5,
        'line-opacity': 0.85,
      },
    });

    // Core route stroke
    map.addLayer({
      id: 'route-core',
      type: 'line',
      source: 'route-source',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': theme === 'dark' ? '#E5CD82' : '#15370D',
        'line-width': 3.5,
      },
    });

    // 3D Buildings Layer (gracefully handles missing building data)
    if (enable3dBuildings && !map.getLayer('3d-buildings')) {
      try {
        const layers = map.getStyle().layers;
        let labelLayerId: string | undefined;
        if (layers) {
          for (const layer of layers) {
            if (layer.type === 'symbol' && layer.layout && (layer.layout as any)['text-field']) {
              labelLayerId = layer.id;
              break;
            }
          }
        }

        map.addLayer(
          {
            id: '3d-buildings',
            source: 'openmaptiles',
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 13,
            paint: {
              'fill-extrusion-color': theme === 'dark' ? '#1e293b' : '#cbd5e1',
              'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13,
                0,
                14.05,
                ['coalesce', ['get', 'render_height'], ['get', 'height'], 15],
              ],
              'fill-extrusion-base': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13,
                0,
                14.05,
                ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
              ],
              'fill-extrusion-opacity': 0.65,
            },
          },
          labelLayerId
        );
      } catch {
        // Source layer absent in style - graceful degradation
      }
    }
  }, [routeCoordinates, theme, enable3dBuildings]);

  // Initialize MapLibre instance
  useEffect(() => {
    if (!containerRef.current) return;

    // Calculate initial map center: Prefer pickup, then driver, then center prop, then DEFAULT_CENTER
    const initialCenter = pickupCoords || driverCoords || center || DEFAULT_CENTER;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapStyleUrl(theme),
      center: initialCenter,
      zoom,
      pitch,
      bearing,
      maxZoom: 18,
      minZoom: 3,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: 'OpenFreeMap © OpenMapTiles © OpenStreetMap',
      }),
      'bottom-right'
    );

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    map.on('dragstart', () => {
      userInteractedRef.current = true;
    });
    map.on('zoomstart', (e: any) => {
      if (e.originalEvent) {
        userInteractedRef.current = true;
      }
    });
    map.on('rotatestart', (e: any) => {
      if (e.originalEvent) {
        userInteractedRef.current = true;
      }
    });

    map.on('load', () => {
      map.resize();
      setMapLoaded(true);
      setupRouteLayers(map);
    });

    mapRef.current = map;

    return () => {
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.remove();
        pickupMarkerRef.current = null;
      }
      if (dropoffMarkerRef.current) {
        dropoffMarkerRef.current.remove();
        dropoffMarkerRef.current = null;
      }
      if (driverMarkerRef.current) {
        driverMarkerRef.current.remove();
        driverMarkerRef.current = null;
      }
      radarMarkersRef.current.forEach((m) => m.remove());
      radarMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Responsive container observer - constantly synchronizes MapLibre with container dimensions
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let rafId: number | null = null;
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (mapRef.current) {
          mapRef.current.resize();
        }
      });
    });
    ro.observe(container);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Update theme/style ONLY when theme prop actually changes (prevents resetting center on load)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    if (prevThemeRef.current === theme) return;
    prevThemeRef.current = theme;

    const styleUrl = getMapStyleUrl(theme);
    map.setStyle(styleUrl);

    map.once('style.load', () => {
      setupRouteLayers(map);
    });
  }, [theme, setupRouteLayers, mapLoaded]);

  // Update pitch & bearing dynamically (cockpit perspective)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    map.easeTo({
      pitch,
      bearing,
      duration: 500,
    });
  }, [pitch, bearing, mapLoaded]);

  // Update route GeoJSON source whenever routeCoordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const source = map.getSource('route-source') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: routeCoordinates && routeCoordinates.length > 0 ? routeCoordinates : [],
        },
      });
    }
  }, [routeCoordinates, mapLoaded]);

  // Helper to fit route or waypoints into viewport
  const fitRouteBounds = useCallback((force = false) => {
    const map = mapRef.current;
    if (!map) return;

    if (pickupCoords && dropoffCoords) {
      const bounds = new maplibregl.LngLatBounds();
      bounds.extend(pickupCoords);
      bounds.extend(dropoffCoords);

      if (routeCoordinates && routeCoordinates.length > 0) {
        for (const coord of routeCoordinates) {
          bounds.extend(coord);
        }
      }

      map.fitBounds(bounds, {
        padding: { top: 50, bottom: 50, left: 50, right: 50 },
        maxZoom: 15,
        duration: force ? 500 : 750,
      });
    } else if (pickupCoords) {
      map.flyTo({
        center: pickupCoords,
        zoom: 14,
        duration: force ? 500 : 750,
      });
    } else if (driverCoords) {
      map.flyTo({
        center: driverCoords,
        zoom: 14,
        duration: force ? 500 : 750,
      });
    }
  }, [pickupCoords, dropoffCoords, driverCoords, routeCoordinates]);

  // Auto-fit bounds around pickup and dropoff (or center appropriately)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    // Do not override camera if in 3D Cockpit perspective mode
    if (pitch > 20) return;

    const pKey = pickupCoords ? `${pickupCoords[0].toFixed(4)},${pickupCoords[1].toFixed(4)}` : '';
    const dKey = dropoffCoords ? `${dropoffCoords[0].toFixed(4)},${dropoffCoords[1].toFixed(4)}` : '';
    const waypointsKey = `${pKey}|${dKey}`;

    if (pickupCoords && dropoffCoords) {
      // If bounds already fitted for these waypoints, do not reset camera
      if (lastFittedBoundsKeyRef.current === waypointsKey) return;

      // If user has manually moved/zoomed the map, do not override unless waypoints changed
      const waypointsChanged = !lastFittedBoundsKeyRef.current.startsWith(waypointsKey);
      if (userInteractedRef.current && !waypointsChanged) return;

      lastFittedBoundsKeyRef.current = waypointsKey;
      userInteractedRef.current = false;
      fitRouteBounds();
    } else if (pickupCoords) {
      if (lastFittedBoundsKeyRef.current === `pickup_${pKey}`) return;
      lastFittedBoundsKeyRef.current = `pickup_${pKey}`;
      userInteractedRef.current = false;
      map.flyTo({
        center: pickupCoords,
        zoom: 14,
        duration: 750,
      });
    } else if (driverCoords) {
      const drKey = `${driverCoords[0].toFixed(3)},${driverCoords[1].toFixed(3)}`;
      if (lastFittedBoundsKeyRef.current === `driver_${drKey}`) return;
      if (!lastFittedBoundsKeyRef.current) {
        lastFittedBoundsKeyRef.current = `driver_${drKey}`;
        map.flyTo({
          center: driverCoords,
          zoom: 14,
          duration: 750,
        });
      }
    }
  }, [mapLoaded, pickupCoords, dropoffCoords, driverCoords, routeCoordinates, pitch, fitRouteBounds]);

  // Update pickup marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!pickupCoords) {
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.remove();
        pickupMarkerRef.current = null;
      }
      return;
    }

    if (!pickupMarkerRef.current || (pickupMarkerRef.current as any)._map !== map) {
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.remove();
      }
      const el = createMapPinElement('pickup');
      const marker = new maplibregl.Marker({
        element: el,
        draggable: interactivePins,
      })
        .setLngLat(pickupCoords)
        .addTo(map);

      marker.on('dragend', () => {
        const lngLat = marker.getLngLat();
        if (onPickupChange) {
          onPickupChange([parseFloat(lngLat.lng.toFixed(5)), parseFloat(lngLat.lat.toFixed(5))]);
        }
      });

      pickupMarkerRef.current = marker;
    } else {
      pickupMarkerRef.current.setLngLat(pickupCoords);
      pickupMarkerRef.current.setDraggable(interactivePins);
    }
  }, [mapLoaded, pickupCoords, interactivePins, onPickupChange]);

  // Update dropoff marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!dropoffCoords) {
      if (dropoffMarkerRef.current) {
        dropoffMarkerRef.current.remove();
        dropoffMarkerRef.current = null;
      }
      return;
    }

    if (!dropoffMarkerRef.current || (dropoffMarkerRef.current as any)._map !== map) {
      if (dropoffMarkerRef.current) {
        dropoffMarkerRef.current.remove();
      }
      const el = createMapPinElement('dropoff');
      const marker = new maplibregl.Marker({
        element: el,
        draggable: interactivePins,
      })
        .setLngLat(dropoffCoords)
        .addTo(map);

      marker.on('dragend', () => {
        const lngLat = marker.getLngLat();
        if (onDropoffChange) {
          onDropoffChange([parseFloat(lngLat.lng.toFixed(5)), parseFloat(lngLat.lat.toFixed(5))]);
        }
      });

      dropoffMarkerRef.current = marker;
    } else {
      dropoffMarkerRef.current.setLngLat(dropoffCoords);
      dropoffMarkerRef.current.setDraggable(interactivePins);
    }
  }, [mapLoaded, dropoffCoords, interactivePins, onDropoffChange]);

  // Update driver marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!driverCoords) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.remove();
        driverMarkerRef.current = null;
      }
      return;
    }

    if (!driverMarkerRef.current || (driverMarkerRef.current as any)._map !== map) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.remove();
      }
      const el = createMapPinElement('driver');
      const marker = new maplibregl.Marker({
        element: el,
        draggable: draggableDriverPin,
      })
        .setLngLat(driverCoords)
        .addTo(map);

      marker.on('dragend', () => {
        const lngLat = marker.getLngLat();
        if (onDriverCoordsChange) {
          onDriverCoordsChange([
            parseFloat(lngLat.lng.toFixed(5)),
            parseFloat(lngLat.lat.toFixed(5)),
          ]);
        }
      });

      driverMarkerRef.current = marker;
    } else {
      driverMarkerRef.current.setLngLat(driverCoords);
      driverMarkerRef.current.setDraggable(draggableDriverPin);
    }

    if (driverMarkerRef.current) {
      const el = driverMarkerRef.current.getElement();
      const disc = el.querySelector('.uber-map-driver-disc') as HTMLElement;
      if (disc) {
        disc.style.transform = `rotate(${driverBearing}deg)`;
      }
    }
  }, [mapLoaded, driverCoords, driverBearing, draggableDriverPin, onDriverCoordsChange]);

  // Click on map to reposition driver marker when draggableDriverPin is enabled
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !draggableDriverPin || !onDriverCoordsChange) return;

    const handleMapClick = (e: maplibregl.MapMouseEvent) => {
      onDriverCoordsChange([
        parseFloat(e.lngLat.lng.toFixed(5)),
        parseFloat(e.lngLat.lat.toFixed(5)),
      ]);
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [mapLoaded, draggableDriverPin, onDriverCoordsChange]);

  // Update Nearby Drivers Radar Discs (Privacy-Preserving)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Remove existing radar markers
    radarMarkersRef.current.forEach((m) => m.remove());
    radarMarkersRef.current = [];

    if (!nearbySupply || nearbySupply.length === 0) return;

    nearbySupply.forEach((s) => {
      const el = document.createElement('div');
      el.className = 'uber-map-radar-disc';
      el.title = `Available Driver (~500m area)`;

      el.innerHTML = `
        <div class="radar-disc-pulse"></div>
        <div class="radar-disc-point"></div>
      `;

      const marker = new maplibregl.Marker({
        element: el,
        draggable: false,
      })
        .setLngLat([s.approxLng, s.approxLat])
        .addTo(map);

      radarMarkersRef.current.push(marker);
    });
  }, [mapLoaded, nearbySupply]);

  return (
    <div className={`uber-map-container ${className}`} ref={containerRef}>
      <div className="uber-map-canvas" />

      {/* Recenter / Fit Route View Button */}
      {(pickupCoords || driverCoords) && (
        <button
          type="button"
          className="uber-map-recenter-btn"
          title="Recenter route view"
          aria-label="Recenter route view"
          onClick={() => {
            userInteractedRef.current = false;
            fitRouteBounds(true);
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
          </svg>
        </button>
      )}

      {/* Fallback Warning Banner */}
      {isApproximateFallback && (
        <div className="uber-map-fallback-banner">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span>Road routing offline • Using approximate straight-line geodesic estimate</span>
        </div>
      )}
    </div>
  );
};
