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
    perf.fps >= 50 ? 'text-emerald-300' : perf.fps >= 28 ? 'text-amber-300' : 'text-rose-300';

  return (
    <section
      aria-label="Rendering Performance and Viewport Controls"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/90 border border-slate-800 px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5 font-mono" aria-live="off">
          <Activity className={`w-3.5 h-3.5 ${fpsColor}`} aria-hidden="true" />
          <span className={`font-bold ${fpsColor}`}>{perf.fps} FPS</span>
          <span className="text-slate-300">({perf.frameTimeMs}ms)</span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 font-mono text-slate-300">
          <Cpu className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
          <span>DRS {perf.drsScale}x</span>
          <span className="text-slate-500" aria-hidden="true">|</span>
          <span>Calls {perf.drawCalls}</span>
          <span className="text-slate-500" aria-hidden="true">|</span>
          <span>Edge {perf.inferenceLatencyMs}ms</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {/* Device Profile Switcher */}
        <div role="group" aria-label="Device Performance Profile" className="inline-flex rounded-lg bg-slate-900 border border-slate-800 p-0.5">
          <button
            type="button"
            aria-pressed={perf.profile === 'desktop_high'}
            onClick={() => setDeviceProfile('desktop_high')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
              perf.profile === 'desktop_high'
                ? 'bg-cyan-500/20 text-cyan-100 font-medium'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Monitor className="w-3 h-3" aria-hidden="true" /> Laptop
          </button>
          <button
            type="button"
            aria-pressed={perf.profile === 'mobile_drs'}
            onClick={() => setDeviceProfile('mobile_drs')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
              perf.profile === 'mobile_drs'
                ? 'bg-cyan-500/20 text-cyan-100 font-medium'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3 h-3" aria-hidden="true" /> Mobile DRS
          </button>
        </div>

        {/* Render Backend Switcher */}
        <div role="group" aria-label="Map Rendering Backend" className="inline-flex rounded-lg bg-slate-900 border border-slate-800 p-0.5">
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
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                perf.backend === b.id
                  ? 'bg-emerald-500/20 text-emerald-100 font-medium'
                  : 'text-slate-300 hover:text-white'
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
          className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 px-2 py-1 text-[11px] text-rose-100 focus:outline-none focus:ring-2 focus:ring-rose-400"
          title="Test WebGL Context Loss Fallback"
        >
          <AlertOctagon className="w-3 h-3" aria-hidden="true" />
          {perf.webglContextLost ? 'Reset WebGL' : 'Sim Loss'}
        </button>
      </div>
    </section>
  );
};
