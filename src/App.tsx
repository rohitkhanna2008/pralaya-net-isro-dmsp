import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Layers,
  Menu,
  Radio,
  Satellite,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import { useMissionStore } from './store/useMissionStore';
import { Viewport3D } from './components/Viewport3D';
import { MapLibre3DView } from './components/MapLibre3DView';
import { FallbackMap2D } from './components/FallbackMap2D';
import { UavVideoFeed } from './components/UavVideoFeed';
import { AgentConsole } from './components/AgentConsole';
import { ActionReportPanel } from './components/ActionReportPanel';
import { DataPipelinePanel } from './components/DataPipelinePanel';
import { ExportPanel } from './components/ExportPanel';
import { PerformanceHud } from './components/PerformanceHud';

type MobileTab = 'map' | 'uav' | 'agents' | 'layers' | 'exports';

export const App: React.FC = () => {
  const missionName = useMissionStore((s) => s.missionName);
  const isPlaying = useMissionStore((s) => s.isPlaying);
  const playbackSpeed = useMissionStore((s) => s.playbackSpeed);
  const stepFrame = useMissionStore((s) => s.stepFrame);
  const backend = useMissionStore((s) => s.performance.backend);
  const webglContextLost = useMissionStore((s) => s.performance.webglContextLost);
  const actionReport = useMissionStore((s) => s.actionReport);
  const frames = useMissionStore((s) => s.frames);
  const currentFrameIndex = useMissionStore((s) => s.currentFrameIndex);

  const [mobileTab, setMobileTab] = useState<MobileTab>('map');
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Playback tick (500ms / playbackSpeed) decoupled from 60 FPS WebGL RAF loop
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(150, Math.round(500 / playbackSpeed));
    const id = window.setInterval(() => {
      stepFrame();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, playbackSpeed, stepFrame]);

  const currentTel = frames[currentFrameIndex];

  const renderViewport = () => {
    if (webglContextLost || backend === 'canvas_2d_fallback') {
      return <FallbackMap2D />;
    }
    if (backend === 'maplibre_3d') {
      return <MapLibre3DView />;
    }
    return <Viewport3D />;
  };

  return (
    <div className="min-h-screen bg-[#060b14] text-slate-100 hud-grid-bg flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-cyan-500 focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-slate-950"
      >
        Skip to main dashboard content
      </a>

      {/* Top Command Header */}
      <header className="sticky top-0 z-30 border-b border-cyan-500/20 bg-[#060b14]/95 backdrop-blur px-3 sm:px-5 py-2.5">
        <div className="max-w-[1680px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-500/30 to-indigo-600/30 border border-cyan-400/40 flex items-center justify-center shrink-0" aria-hidden="true">
              <Satellite className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-white truncate">
                  PRALAYA-NET &bull; ISRO DMSP Agentic Command
                </h1>
                <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" /> Mean Err {actionReport.meanPositionalErrorM}m &le; 10m
                </span>
              </div>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                {missionName} &bull; {currentTel?.timestamp.slice(0, 19)}Z &bull; Chalakudy Basin
              </p>
            </div>
          </div>

          <div className="hidden lg:flex items-center gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-cyan-300">
              <Radio className="w-3.5 h-3.5 animate-pulse text-emerald-400" aria-hidden="true" />
              EOS-04 SAR + UAV LIVE
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            aria-label="Toggle Mobile Navigation Drawer"
            className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            {drawerOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {drawerOpen && (
        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile Dashboard Sections"
          className="lg:hidden border-b border-slate-800 bg-slate-950/95 px-4 py-3 flex flex-wrap gap-2"
        >
          {(
            [
              { id: 'map', label: '3D Spatial Twin', icon: Activity },
              { id: 'uav', label: 'UAV Feed', icon: Radio },
              { id: 'agents', label: 'Agents & Plan', icon: Bot },
              { id: 'layers', label: 'Layers & EO', icon: Layers },
              { id: 'exports', label: 'GeoJSON / CSV', icon: Table2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mobileTab === tab.id;
            return (
              <button
                type="button"
                key={tab.id}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setMobileTab(tab.id);
                  setDrawerOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                  active
                    ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                    : 'bg-slate-900 border-slate-800 text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {tab.label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Main Content */}
      <main id="main-content" className="flex-1 max-w-[1680px] w-full mx-auto p-3 sm:p-4 flex flex-col gap-3">
        <PerformanceHud />

        {/* Desktop Multi-Pane Layout (lg+) & Mobile Single-Column Tabbed Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1">
          {/* Left Dockable Column: Layers, ISRO Satellites, Calibration */}
          <section
            className={`lg:col-span-3 flex flex-col gap-3 ${
              mobileTab === 'layers' ? 'block' : 'hidden lg:flex'
            }`}
          >
            <DataPipelinePanel />
          </section>

          {/* Center Primary Column: 3D/Map Viewport + Georeferenced Export Table */}
          <section
            className={`lg:col-span-5 flex flex-col gap-3 ${
              mobileTab === 'map' || mobileTab === 'exports' ? 'block' : 'hidden lg:flex'
            }`}
          >
            <div
              className={`hud-panel rounded-xl overflow-hidden relative h-[380px] sm:h-[460px] lg:h-[510px] ${
                mobileTab === 'exports' ? 'hidden lg:block' : 'block'
              }`}
            >
              {renderViewport()}
            </div>

            <div className={mobileTab === 'map' ? 'hidden lg:block' : 'block'}>
              <ExportPanel />
            </div>
          </section>

          {/* Right Dockable Column: Synchronized UAV Video + Multi-Agent Core + Action Report */}
          <section
            className={`lg:col-span-4 flex flex-col gap-3 ${
              mobileTab === 'uav' || mobileTab === 'agents' ? 'block' : 'hidden lg:flex'
            }`}
          >
            <div className={mobileTab === 'agents' ? 'hidden lg:block' : 'block'}>
              <UavVideoFeed />
            </div>
            <div className={mobileTab === 'uav' ? 'hidden lg:block' : 'flex flex-col gap-3'}>
              <AgentConsole />
              <ActionReportPanel />
            </div>
          </section>
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav aria-label="Mobile Quick Tabs" className="lg:hidden sticky bottom-0 z-30 border-t border-slate-800 bg-[#060b14]/95 backdrop-blur grid grid-cols-5">
        {(
          [
            { id: 'map', label: '3D Map', icon: Activity },
            { id: 'uav', label: 'UAV', icon: Radio },
            { id: 'agents', label: 'Action', icon: Bot },
            { id: 'layers', label: 'Layers', icon: Layers },
            { id: 'exports', label: 'Export', icon: Table2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mobileTab === tab.id;
          return (
            <button
              type="button"
              key={tab.id}
              aria-current={active ? 'page' : undefined}
              onClick={() => setMobileTab(tab.id)}
              className={`py-2 flex flex-col items-center gap-0.5 text-[10px] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-cyan-400 ${
                active ? 'text-cyan-200 bg-cyan-500/15 font-semibold' : 'text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default App;
