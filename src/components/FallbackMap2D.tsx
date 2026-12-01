import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useMissionStore, renderLoopRef } from '../store/useMissionStore';
import { geodeticToEnu, getTerrainElevationM } from '../engine/georeferencing';
import { FLOOD_WATER_LEVEL_M } from '../engine/scenarioData';

const WORLD_SPAN_M = 1100; // [-550m, +550m] ENU
const GRID_STEP_M = 28;

/**
 * Lightweight 2D HTML5 Canvas vector map fallback.
 * Precomputes the static terrain elevation grid for high efficiency and activates
 * automatically if WebGL context is lost or mobile GPU limits are reached.
 */
export const FallbackMap2D: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const layers = useMissionStore((s) => s.layers);
  const facilities = useMissionStore((s) => s.facilities);
  const roadNodes = useMissionStore((s) => s.roadNodes);
  const roadEdges = useMissionStore((s) => s.roadEdges);
  const frames = useMissionStore((s) => s.frames);
  const webglContextLost = useMissionStore((s) => s.performance.webglContextLost);
  const triggerWebglFallback = useMissionStore((s) => s.triggerWebglFallback);
  const selectDetection = useMissionStore((s) => s.selectDetection);
  const updatePerfMetrics = useMissionStore((s) => s.updatePerfMetrics);

  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });

  // Precompute static DEM elevation samples once to avoid redundant math inside RAF
  const terrainSamples = useMemo(() => {
    const samples: Array<{ e: number; n: number; elev: number }> = [];
    for (let e = -520; e <= 520; e += GRID_STEP_M) {
      for (let n = -480; n <= 480; n += GRID_STEP_M) {
        samples.push({ e, n, elev: getTerrainElevationM(e, n) });
      }
    }
    return samples;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsAccum = 0;

    const renderFrame = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;
      frameCount++;
      fpsAccum += dt;
      if (fpsAccum >= 500) {
        const fps = Math.round((frameCount * 1000) / fpsAccum);
        updatePerfMetrics({
          fps,
          frameTimeMs: Number((fpsAccum / frameCount).toFixed(1)),
          drawCalls: 1,
          triangles: 0,
        });
        frameCount = 0;
        fpsAccum = 0;
      }

      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;

      ctx.fillStyle = '#07101f';
      ctx.fillRect(0, 0, w, h);

      const scale = (Math.min(w, h) / WORLD_SPAN_M) * zoom;
      const toScreen = (east: number, north: number): [number, number] => [
        w * 0.5 + pan.x + east * scale,
        h * 0.5 + pan.y - north * scale,
      ];

      // Flood contours / SAR grid using precomputed DEM samples
      const waterLevel = FLOOD_WATER_LEVEL_M + renderLoopRef.floodLevelOffsetM;
      const cellPx = GRID_STEP_M * scale + 1;
      for (const sample of terrainSamples) {
        const depth = waterLevel - sample.elev;
        const [sx, sy] = toScreen(sample.e, sample.n);
        if (layers.floodContours && depth > 0) {
          const alpha = Math.min(0.65, 0.16 + depth * 0.1);
          ctx.fillStyle = `rgba(14, 165, 233, ${alpha.toFixed(2)})`;
          ctx.fillRect(sx - cellPx * 0.5, sy - cellPx * 0.5, cellPx, cellPx);
        } else if (layers.sarOverlay) {
          const shade = Math.max(12, Math.min(48, Math.round(sample.elev * 1.1)));
          ctx.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 18})`;
          ctx.fillRect(sx - cellPx * 0.5, sy - cellPx * 0.5, cellPx, cellPx);
        }
      }

      // Grid lines
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 1;
      for (let g = -500; g <= 500; g += 100) {
        const [x1, y1] = toScreen(g, -500);
        const [x2, y2] = toScreen(g, 500);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const [hx1, hy1] = toScreen(-500, g);
        const [hx2, hy2] = toScreen(500, g);
        ctx.beginPath();
        ctx.moveTo(hx1, hy1);
        ctx.lineTo(hx2, hy2);
        ctx.stroke();
      }

      // Road Network
      if (layers.roadNetwork) {
        const nodeById = new Map(roadNodes.map((n) => [n.id, n]));
        for (const edge of roadEdges) {
          const a = nodeById.get(edge.from);
          const b = nodeById.get(edge.to);
          if (!a || !b) continue;
          const ea = geodeticToEnu(a.coordinates);
          const eb = geodeticToEnu(b.coordinates);
          const [ax, ay] = toScreen(ea.x, ea.y);
          const [bx, by] = toScreen(eb.x, eb.y);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.strokeStyle = edge.blocked ? '#ef4444' : '#64748b';
          ctx.lineWidth = edge.blocked ? 3 : 2;
          ctx.setLineDash(edge.blocked ? [6, 4] : []);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Priority Rescue Corridors
      if (layers.rescueCorridors) {
        for (const route of renderLoopRef.activeRoutes) {
          if (route.routeCoordinates.length < 2) continue;
          ctx.beginPath();
          route.routeCoordinates.forEach((coord, idx) => {
            const enu = geodeticToEnu(coord);
            const [sx, sy] = toScreen(enu.x, enu.y);
            if (idx === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.strokeStyle = route.urgencyLevel === 'CRITICAL' ? '#22c55e' : '#f59e0b';
          ctx.lineWidth = 3.5;
          ctx.stroke();
        }
      }

      // Critical Facilities
      if (layers.criticalFacilities) {
        for (const fac of facilities) {
          const enu = geodeticToEnu(fac.coordinates);
          const [sx, sy] = toScreen(enu.x, enu.y);
          ctx.fillStyle =
            fac.operationalStatus === 'operational'
              ? '#38bdf8'
              : fac.operationalStatus === 'offline'
                ? '#ef4444'
                : '#f59e0b';
          ctx.beginPath();
          ctx.arc(sx, sy, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '10px sans-serif';
          ctx.fillText(fac.name.split(' ').slice(0, 2).join(' '), sx + 8, sy + 3);
        }
      }

      // UAV Flight Trajectory
      if (layers.uavTrajectory && frames.length > 1) {
        ctx.beginPath();
        frames.forEach((f, idx) => {
          const enu = geodeticToEnu(f.gnss);
          const [sx, sy] = toScreen(enu.x, enu.y);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const curEnu = geodeticToEnu(renderLoopRef.currentTelemetry.gnss);
        const [ux, uy] = toScreen(curEnu.x, curEnu.y);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(ux, uy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Detections + Heatmap
      for (const det of renderLoopRef.detections) {
        const enu = geodeticToEnu({
          latitude: det.world_coordinates[0],
          longitude: det.world_coordinates[1],
          altitude: det.world_coordinates[2],
        });
        const [sx, sy] = toScreen(enu.x, enu.y);

        if (layers.detectionsHeatmap) {
          const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, 24);
          grad.addColorStop(
            0,
            det.object_class === 'person'
              ? 'rgba(244, 63, 94, 0.55)'
              : 'rgba(245, 158, 11, 0.35)'
          );
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(sx, sy, 24, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle =
          det.object_class === 'person'
            ? '#fb7185'
            : det.object_class === 'vehicle'
              ? '#fbbf24'
              : '#a78bfa';
        ctx.beginPath();
        ctx.arc(
          sx,
          sy,
          det.id === renderLoopRef.selectedDetectionId ? 7 : 4.5,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [layers, facilities, roadNodes, roadEdges, frames, terrainSamples, zoom, pan, updatePerfMetrics]);

  return (
    <div
      ref={containerRef}
      role="application"
      aria-label="2D Canvas Vector Fallback Map. Drag to pan, scroll to zoom, or use keyboard arrows."
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') setPan((p) => ({ ...p, x: p.x + 24 }));
        if (e.key === 'ArrowRight') setPan((p) => ({ ...p, x: p.x - 24 }));
        if (e.key === 'ArrowUp') setPan((p) => ({ ...p, y: p.y + 24 }));
        if (e.key === 'ArrowDown') setPan((p) => ({ ...p, y: p.y - 24 }));
        if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(3.5, z + 0.2));
        if (e.key === '-') setZoom((z) => Math.max(0.5, z - 0.2));
      }}
      className="relative w-full h-full select-none overflow-hidden bg-[#07101f] focus:outline-none focus:ring-2 focus:ring-amber-400"
      onPointerDown={(e) => {
        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.x;
        const dy = e.clientY - dragRef.current.y;
        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
        setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onWheel={(e) => {
        e.preventDefault();
        setZoom((z) => Math.max(0.5, Math.min(3.5, z - e.deltaY * 0.001)));
      }}
      onClick={() => selectDetection(null)}
    >
      <canvas ref={canvasRef} className="w-full h-full block" aria-hidden="true" />
      <div
        role="status"
        aria-live="polite"
        className="absolute top-3 left-3 flex items-center gap-2 rounded-lg bg-amber-950/95 border border-amber-500/50 px-3 py-1.5 text-xs text-amber-100 shadow-lg"
      >
        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
        <span>
          {webglContextLost
            ? 'WebGL Context Lost — 2D Canvas Vector Fallback Active (State Preserved)'
            : '2D Canvas Vector Map Mode Active'}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerWebglFallback(false);
          }}
          className="ml-2 inline-flex items-center gap-1 rounded bg-amber-500/25 hover:bg-amber-500/35 px-2 py-0.5 text-[11px] font-medium text-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-300"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" /> Restore 3D
        </button>
      </div>
    </div>
  );
};
