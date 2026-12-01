import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { useMissionStore } from '../store/useMissionStore';
import { MISSION_ORIGIN } from '../engine/georeferencing';
import { buildDetectionGeoJson } from '../engine/exporters';

/**
 * Token-free, offline-capable MapLibre GL 3D GIS View (Mapbox GL JS API compatible).
 * Renders 3D terrain vector grid, flood inundation polygons, road blockages, rescue corridors,
 * and georeferenced detections without requiring external paid tile servers.
 */
export const MapLibre3DView: React.FC = () => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const detections = useMissionStore((s) => s.detections);
  const frames = useMissionStore((s) => s.frames);
  const currentFrameIndex = useMissionStore((s) => s.currentFrameIndex);
  const roadNodes = useMissionStore((s) => s.roadNodes);
  const roadEdges = useMissionStore((s) => s.roadEdges);
  const actionReport = useMissionStore((s) => s.actionReport);
  const facilities = useMissionStore((s) => s.facilities);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = new maplibregl.Map({
      container,
      center: [MISSION_ORIGIN.longitude, MISSION_ORIGIN.latitude],
      zoom: 14.8,
      pitch: 56,
      bearing: -18,
      style: {
        version: 8,
        name: 'ISRO-DMSP-Offline-Vector',
        sources: {
          'flood-basin': {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: { depth: 2.8 },
                  geometry: {
                    type: 'Polygon',
                    coordinates: [[
                      [76.3302, 10.2975],
                      [76.3338, 10.2975],
                      [76.3342, 10.3035],
                      [76.3305, 10.3035],
                      [76.3302, 10.2975],
                    ]],
                  },
                },
              ],
            },
          },
          roads: {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: roadEdges.map((e) => {
                const a = roadNodes.find((n) => n.id === e.from)!;
                const b = roadNodes.find((n) => n.id === e.to)!;
                return {
                  type: 'Feature',
                  properties: { blocked: e.blocked ? 1 : 0, name: e.name },
                  geometry: {
                    type: 'LineString',
                    coordinates: [
                      [a.coordinates.longitude, a.coordinates.latitude],
                      [b.coordinates.longitude, b.coordinates.latitude],
                    ],
                  },
                };
              }),
            },
          },
          'uav-track': {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'LineString',
                    coordinates: frames.map((f) => [f.gnss.longitude, f.gnss.latitude]),
                  },
                },
              ],
            },
          },
          facilities: {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: facilities.map((f) => ({
                type: 'Feature',
                properties: { name: f.name, height: 22 },
                geometry: {
                  type: 'Polygon',
                  coordinates: [[
                    [f.coordinates.longitude - 0.00014, f.coordinates.latitude - 0.00014],
                    [f.coordinates.longitude + 0.00014, f.coordinates.latitude - 0.00014],
                    [f.coordinates.longitude + 0.00014, f.coordinates.latitude + 0.00014],
                    [f.coordinates.longitude - 0.00014, f.coordinates.latitude + 0.00014],
                    [f.coordinates.longitude - 0.00014, f.coordinates.latitude - 0.00014],
                  ]],
                },
              })),
            },
          },
          detections: {
            type: 'geojson',
            data: buildDetectionGeoJson(detections) as unknown as GeoJSON.FeatureCollection,
          },
          corridors: {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: actionReport.routes.map((r) => ({
                type: 'Feature',
                properties: { urgency: r.urgencyLevel },
                geometry: {
                  type: 'LineString',
                  coordinates: r.routeCoordinates.map((c) => [c.longitude, c.latitude]),
                },
              })),
            },
          },
        },
        layers: [
          {
            id: 'bg',
            type: 'background',
            paint: { 'background-color': '#07101f' },
          },
          {
            id: 'flood-fill',
            type: 'fill',
            source: 'flood-basin',
            paint: { 'fill-color': '#0284c7', 'fill-opacity': 0.42 },
          },
          {
            id: 'roads-line',
            type: 'line',
            source: 'roads',
            paint: {
              'line-color': ['case', ['==', ['get', 'blocked'], 1], '#ef4444', '#64748b'],
              'line-width': 3,
            },
          },
          {
            id: 'corridors-line',
            type: 'line',
            source: 'corridors',
            paint: { 'line-color': '#22c55e', 'line-width': 4.5 },
          },
          {
            id: 'facilities-3d',
            type: 'fill-extrusion',
            source: 'facilities',
            paint: {
              'fill-extrusion-color': '#38bdf8',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-opacity': 0.85,
            },
          },
          {
            id: 'uav-track-line',
            type: 'line',
            source: 'uav-track',
            paint: { 'line-color': '#facc15', 'line-width': 2, 'line-dasharray': [2, 2] },
          },
          {
            id: 'detections-pts',
            type: 'circle',
            source: 'detections',
            paint: {
              'circle-radius': 6,
              'circle-color': [
                'match',
                ['get', 'object_class'],
                'person',
                '#fb7185',
                'vehicle',
                '#fbbf24',
                '#a78bfa',
              ],
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#ffffff',
            },
          },
        ],
      },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [frames, roadNodes, roadEdges, facilities]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const detSrc = map.getSource('detections') as maplibregl.GeoJSONSource | undefined;
    if (detSrc) {
      detSrc.setData(buildDetectionGeoJson(detections) as unknown as GeoJSON.FeatureCollection);
    }
    const corSrc = map.getSource('corridors') as maplibregl.GeoJSONSource | undefined;
    if (corSrc) {
      corSrc.setData({
        type: 'FeatureCollection',
        features: actionReport.routes.map((r) => ({
          type: 'Feature',
          properties: { urgency: r.urgencyLevel },
          geometry: {
            type: 'LineString',
            coordinates: r.routeCoordinates.map((c) => [c.longitude, c.latitude]),
          },
        })),
      });
    }
  }, [detections, actionReport, currentFrameIndex]);

  return (
    <div className="relative w-full h-full">
      <div ref={mapContainerRef} className="w-full h-full" />
      <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-neutral-950/85 border border-white/30 px-2.5 py-1 text-[11px] text-neutral-100">
        MapLibre GL 3D GIS Mode (Offline Vector Extrusions & GeoJSON Overlay)
      </div>
    </div>
  );
};
