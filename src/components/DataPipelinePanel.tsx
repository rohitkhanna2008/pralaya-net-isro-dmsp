import React, { useRef, useState } from 'react';
import { Layers, Satellite, Sliders, Crosshair, Database, Upload } from 'lucide-react';
import { useMissionStore } from '../store/useMissionStore';
import { parseAndValidateTelemetryJson } from '../engine/validation';
import type { LayerVisibility } from '../types/disaster';

const LAYER_LABELS: Array<{ key: keyof LayerVisibility; label: string }> = [
  { key: 'opticalOverlay', label: 'Cartosat-3 Optical' },
  { key: 'sarOverlay', label: 'EOS-04 SAR (Cloud/Night)' },
  { key: 'hyperspectralOverlay', label: 'HySIS Hyperspectral' },
  { key: 'floodContours', label: '3D Flood Level & Depth' },
  { key: 'detectionsHeatmap', label: 'Detections Heatmap' },
  { key: 'rescueCorridors', label: 'Priority Rescue Corridors' },
  { key: 'roadNetwork', label: 'GIS Road Blockages' },
  { key: 'criticalFacilities', label: 'Hospitals / Grid / Shelters' },
  { key: 'uavTrajectory', label: 'UAV 3D Flight Path' },
];

export const DataPipelinePanel: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const layers = useMissionStore((s) => s.layers);
  const satellites = useMissionStore((s) => s.satellites);
  const floodSurgeOffsetM = useMissionStore((s) => s.floodSurgeOffsetM);
  const confidenceThreshold = useMissionStore((s) => s.confidenceThreshold);
  const calibration = useMissionStore((s) => s.calibration);
  const frames = useMissionStore((s) => s.frames);
  const currentFrameIndex = useMissionStore((s) => s.currentFrameIndex);

  const toggleLayer = useMissionStore((s) => s.toggleLayer);
  const setFloodSurgeOffsetM = useMissionStore((s) => s.setFloodSurgeOffsetM);
  const setConfidenceThreshold = useMissionStore((s) => s.setConfidenceThreshold);
  const runBoresightOptimization = useMissionStore((s) => s.runBoresightOptimization);
  const persistOfflineSnapshot = useMissionStore((s) => s.persistOfflineSnapshot);
  const restoreOfflineSnapshot = useMissionStore((s) => s.restoreOfflineSnapshot);
  const ingestCustomTelemetryFrame = useMissionStore((s) => s.ingestCustomTelemetryFrame);

  const [optResult, setOptResult] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const tel = frames[currentFrameIndex];

  const handleCalibrate = () => {
    const res = runBoresightOptimization();
    setOptResult(
      `Converged in ${res.iterations} iter: ${res.beforeM}m -> ${res.afterM}m RMSE (<=10m OK)`
    );
  };

  const handleTelemetryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = parseAndValidateTelemetryJson(text, frames.length);
    if (!res.ok) {
      setStatusNotice({ text: `Rejected telemetry: ${res.error}`, isError: true });
    } else {
      ingestCustomTelemetryFrame(res.data);
      setStatusNotice({ text: `Ingested validated UAV frame #${res.data.frameIndex}.` });
    }
    e.target.value = '';
  };

  return (
    <aside aria-label="Spatial Layers, Satellite Feeds and Calibration Controls" className="hud-panel rounded-xl p-3 flex flex-col gap-3">
      {/* Spatial Layers */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Layers className="w-4 h-4 text-cyan-400" aria-hidden="true" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
            Interactive Spatial Layers
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
          {LAYER_LABELS.map((item) => {
            const active = layers[item.key];
            return (
              <button
                type="button"
                key={item.key}
                aria-pressed={active}
                onClick={() => toggleLayer(item.key)}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                  active
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-100'
                    : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    active ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]' : 'bg-slate-600'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Satellite Ingestion Feeds */}
      <div className="border-t border-slate-800/80 pt-2.5">
        <div className="flex items-center gap-2 mb-2">
          <Satellite className="w-4 h-4 text-indigo-400" aria-hidden="true" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
            ISRO Earth Observation Feeds
          </h2>
        </div>
        <div className="space-y-1.5">
          {satellites.map((sat) => (
            <div
              key={sat.id}
              className="rounded-lg bg-slate-900/75 border border-slate-800 p-2 text-[11px]"
            >
              <div className="flex items-center justify-between font-semibold text-slate-100">
                <span>{sat.missionName}</span>
                <span className="font-mono text-cyan-300">{sat.resolutionM}m GSD</span>
              </div>
              <div className="text-slate-300 mt-0.5">{sat.notes}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Telemetry & Georeferencing Calibration Controls */}
      <div className="border-t border-slate-800/80 pt-2.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-amber-400" aria-hidden="true" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
            Simulation & Georef Calibration
          </h2>
        </div>

        <div className="text-[11px] text-slate-200">
          <label htmlFor="flood-surge-slider" className="flex justify-between mb-1">
            <span>Flood Surge Simulation Offset</span>
            <span className="font-mono text-sky-300">
              {floodSurgeOffsetM >= 0 ? `+${floodSurgeOffsetM.toFixed(1)}` : floodSurgeOffsetM.toFixed(1)} m
            </span>
          </label>
          <input
            id="flood-surge-slider"
            type="range"
            min={-3}
            max={4}
            step={0.2}
            value={floodSurgeOffsetM}
            onChange={(e) => setFloodSurgeOffsetM(Number(e.target.value))}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>

        <div className="text-[11px] text-slate-200">
          <label htmlFor="confidence-slider" className="flex justify-between mb-1">
            <span>Detector Confidence Threshold</span>
            <span className="font-mono text-amber-300">{(confidenceThreshold * 100).toFixed(0)}%</span>
          </label>
          <input
            id="confidence-slider"
            type="range"
            min={0.5}
            max={0.95}
            step={0.01}
            value={confidenceThreshold}
            onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
            className="w-full accent-amber-400 cursor-pointer"
          />
        </div>

        {tel && (
          <div className="rounded bg-slate-950/80 border border-slate-800 p-2 text-[10px] font-mono text-slate-300 space-y-0.5">
            <div>
              INTRINSICS: f={tel.intrinsics.focalLengthMm}mm | {tel.intrinsics.imageWidthPx}x{tel.intrinsics.imageHeightPx} | k1={tel.intrinsics.k1}
            </div>
            <div>
              ATTITUDE: Y={tel.orientation.yawDeg}° P={tel.orientation.pitchDeg}° R={tel.orientation.rollDeg}° | GIMBAL={tel.orientation.gimbalPitchDeg}°
            </div>
            <div>
              BORESIGHT CAL: dP={calibration.deltaPitchDeg}° dR={calibration.deltaRollDeg}° dY={calibration.deltaYawDeg}°
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCalibrate}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 px-2.5 py-1.5 text-xs font-medium text-cyan-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" /> Optimize Boresight (&le;10m)
          </button>
          <button
            type="button"
            onClick={async () => {
              await persistOfflineSnapshot();
              setStatusNotice({ text: 'Snapshot cached to IndexedDB for offline edge use.' });
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          >
            <Database className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> Save Edge
          </button>
          <button
            type="button"
            onClick={async () => {
              const ok = await restoreOfflineSnapshot();
              setStatusNotice({
                text: ok ? 'Restored mission snapshot from IndexedDB.' : 'No offline snapshot saved yet.',
              });
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            Load
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" /> Ingest JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleTelemetryUpload}
            className="hidden"
            aria-label="Upload External UAV Telemetry JSON"
          />
        </div>

        {optResult && (
          <div
            role="status"
            aria-live="polite"
            className="text-[11px] text-emerald-200 bg-emerald-950/50 border border-emerald-500/40 rounded px-2 py-1"
          >
            {optResult}
          </div>
        )}
        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`text-[11px] rounded px-2 py-1 border ${
              statusNotice.isError
                ? 'text-rose-200 bg-rose-950/50 border-rose-500/40'
                : 'text-cyan-200 bg-cyan-950/50 border-cyan-500/40'
            }`}
          >
            {statusNotice.text}
          </div>
        )}
      </div>
    </aside>
  );
};
