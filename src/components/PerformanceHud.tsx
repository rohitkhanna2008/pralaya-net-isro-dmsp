import React from 'react';
import { Activity, Cpu, Monitor, Smartphone, AlertOctagon, Map } from 'lucide-react';
import { useMissionStore } from '../store/useMissionStore';
import type { RenderBackend } from '../types/disaster';

export const PerformanceHud: React.FC = () => {
  const perf = useMissionStore((s) => s.performance);
  const setDeviceProfile = useMissionStore((s) => s.setDeviceProfile);
  const setRenderBackend = useMissionStore((s) => s.setRenderBackend);
  const triggerWebglFallback = useMissionStore((s) => s.triggerWebglFallback);

  const fpsColor =
    perf.fps >= 50 ? 'text-white' : perf.fps >= 28 ? 'text-neutral-300' : 'text-neutral-500 underline';

  return (
    <section
      aria-label="Rendering Performance and Viewport Controls"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-neutral-950/90 border border-neutral-800 px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5 font-mono" aria-live="off">
          <Activity className={`w-3.5 h-3.5 ${fpsColor}`} aria-hidden="true" />
          <span className={`font-bold ${fpsColor}`}>{perf.fps} FPS</span>
          <span className="text-neutral-300">({perf.frameTimeMs}ms)</span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 font-mono text-neutral-300">
          <Cpu className="w-3.5 h-3.5 text-white" aria-hidden="true" />
          <span>DRS {perf.drsScale}x</span>
          <span className="text-neutral-500" aria-hidden="true">|</span>
          <span>Calls {perf.drawCalls}</span>
          <span className="text-neutral-500" aria-hidden="true">|</span>
          <span>Edge {perf.inferenceLatencyMs}ms</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {/* Device Profile Switcher */}
        <div role="group" aria-label="Device Performance Profile" className="inline-flex rounded-lg bg-neutral-900 border border-neutral-800 p-0.5">
          <button
            type="button"
            aria-pressed={perf.profile === 'desktop_high'}
            onClick={() => setDeviceProfile('desktop_high')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] focus:outline-none focus:ring-2 focus:ring-white ${
              perf.profile === 'desktop_high'
                ? 'bg-white/20 text-white font-medium'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Monitor className="w-3 h-3" aria-hidden="true" /> Laptop
          </button>
          <button
            type="button"
            aria-pressed={perf.profile === 'mobile_drs'}
            onClick={() => setDeviceProfile('mobile_drs')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] focus:outline-none focus:ring-2 focus:ring-white ${
              perf.profile === 'mobile_drs'
                ? 'bg-white/20 text-white font-medium'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3 h-3" aria-hidden="true" /> Mobile DRS
          </button>
        </div>

        {/* Render Backend Switcher */}
        <div role="group" aria-label="Map Rendering Backend" className="inline-flex rounded-lg bg-neutral-900 border border-neutral-800 p-0.5">
          {(
            [
              { id: 'three_webgl', label: '3D Terrain' },
              { id: 'maplibre_3d', label: 'MapLibre 3D' },
              { id: 'canvas_2d_fallback', label: '2D Fallback' },
            ] as Array<{ id: RenderBackend; label: string }>
          ).map((b) => (
            <button
              type="button"
              key={b.id}
              aria-pressed={perf.backend === b.id}
              onClick={() => setRenderBackend(b.id)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] focus:outline-none focus:ring-2 focus:ring-white ${
                perf.backend === b.id
                  ? 'bg-white/20 text-white font-medium'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Map className="w-3 h-3" aria-hidden="true" /> {b.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-pressed={perf.webglContextLost}
          onClick={() => triggerWebglFallback(!perf.webglContextLost)}
          className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/35 px-2 py-1 text-[11px] text-white focus:outline-none focus:ring-2 focus:ring-white"
          title="Test WebGL Context Loss Fallback"
        >
          <AlertOctagon className="w-3 h-3" aria-hidden="true" />
          {perf.webglContextLost ? 'Reset WebGL' : 'Sim Loss'}
        </button>
      </div>
    </section>
  );
};
