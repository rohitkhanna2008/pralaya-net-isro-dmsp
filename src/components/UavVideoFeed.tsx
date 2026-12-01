import React, { useEffect, useRef } from 'react';
import { Pause, Play, SkipBack, SkipForward, Video } from 'lucide-react';
import { useMissionStore } from '../store/useMissionStore';
import { projectWorldPointToPixel, getTerrainElevationM } from '../engine/georeferencing';
import { FLOOD_WATER_LEVEL_M, GROUND_ENTITIES } from '../engine/scenarioData';
import { getEntityWorldPositionAtFrame } from '../engine/detector';

/**
 * Synchronized UAV Optical / SAR / Hyperspectral Video Feed Canvas.
 * Renders simulated terrain/flood/infrastructure imagery from the exact UAV camera perspective
 * overlaid with real-time 2D bounding boxes, class confidence, and world coordinates.
 */
export const UavVideoFeed: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const frames = useMissionStore((s) => s.frames);
  const currentFrameIndex = useMissionStore((s) => s.currentFrameIndex);
  const isPlaying = useMissionStore((s) => s.isPlaying);
  const detections = useMissionStore((s) => s.detections);
  const selectedDetectionId = useMissionStore((s) => s.selectedDetectionId);
  const floodSurgeOffsetM = useMissionStore((s) => s.floodSurgeOffsetM);
  const setFrameIndex = useMissionStore((s) => s.setFrameIndex);
  const togglePlay = useMissionStore((s) => s.togglePlay);
  const selectDetection = useMissionStore((s) => s.selectDetection);

  const telemetry = frames[currentFrameIndex];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !telemetry) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 640;
    const H = 360;
    const scaleX = W / telemetry.intrinsics.imageWidthPx;
    const scaleY = H / telemetry.intrinsics.imageHeightPx;

    const isSar = telemetry.sensorFeedMode === 'sar';

    // 1. Background terrain / flood simulation from camera view
    ctx.fillStyle = isSar ? '#050505' : '#0a0a0a';
    ctx.fillRect(0, 0, W, H);

    // Draw projected terrain grid & flooded zone
    const waterLevel = FLOOD_WATER_LEVEL_M + floodSurgeOffsetM;
    for (let e = -440; e <= 440; e += 55) {
      for (let n = -400; n <= 400; n += 55) {
        const elev = getTerrainElevationM(e, n);
        const depth = waterLevel - elev;
        const proj = projectWorldPointToPixel(
          {
            latitude: 10.3005 + n / 111132,
            longitude: 76.332 + e / (111320 * Math.cos((10.3005 * Math.PI) / 180)),
            altitude: elev,
          },
          telemetry
        );
        if (!proj || !proj.inFrame) continue;
        const px = proj.u * scaleX;
        const py = proj.v * scaleY;
        const sz = Math.max(8, Math.min(44, 4800 / proj.depthM));

        if (depth > 0) {
          ctx.fillStyle = isSar
            ? 'rgba(23, 23, 23, 0.85)'
            : `rgba(82, 82, 82, ${Math.min(0.75, 0.25 + depth * 0.12)})`;
        } else {
          ctx.fillStyle = isSar
            ? 'rgba(163, 163, 163, 0.22)'
            : 'rgba(64, 64, 64, 0.38)';
        }
        ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
      }
    }

    // 2. Render entities subtly before bounding box overlay
    GROUND_ENTITIES.forEach((ent) => {
      const pos = getEntityWorldPositionAtFrame(ent, telemetry.frameIndex);
      const proj = projectWorldPointToPixel(pos.world, telemetry);
      if (!proj || !proj.inFrame) return;
      const px = proj.u * scaleX;
      const py = proj.v * scaleY;
      ctx.fillStyle =
        ent.objectClass === 'building'
          ? 'rgba(163, 163, 163, 0.5)'
          : ent.objectClass === 'vehicle'
            ? 'rgba(163, 163, 163, 0.55)'
            : 'rgba(255, 255, 255, 0.7)';
      ctx.beginPath();
      ctx.arc(px, py, ent.objectClass === 'building' ? 5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // 3. Draw georeferenced 2D bounding boxes
    for (const det of detections) {
      const [xMin, yMin, xMax, yMax] = det.bounding_box;
      const bx = xMin * scaleX;
      const by = yMin * scaleY;
      const bw = Math.max(10, (xMax - xMin) * scaleX);
      const bh = Math.max(12, (yMax - yMin) * scaleY);

      const isSel = det.id === selectedDetectionId;
      const color =
        det.object_class === 'person'
          ? '#fafafa'
          : det.object_class === 'vehicle'
            ? '#d4d4d4'
            : '#a3a3a3';

      ctx.strokeStyle = isSel ? '#ffffff' : color;
      ctx.lineWidth = isSel ? 2.5 : 1.5;
      ctx.strokeRect(bx, by, bw, bh);

      // Corner ticks & label
      const label = `${det.object_class} ${(det.confidence * 100).toFixed(0)}% | ±${det.positional_error_estimate}m`;
      ctx.font = 'bold 9px monospace';
      const tw = ctx.measureText(label).width + 6;
      ctx.fillStyle = isSel ? 'rgba(255, 255, 255, 0.92)' : 'rgba(10, 10, 10, 0.85)';
      ctx.fillRect(bx, Math.max(0, by - 13), tw, 12);
      ctx.fillStyle = isSel ? '#000000' : color;
      ctx.fillText(label, bx + 3, Math.max(9, by - 4));
    }

    // 4. Reticle & telemetry HUD
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(W * 0.5 - 14, H * 0.5);
    ctx.lineTo(W * 0.5 + 14, H * 0.5);
    ctx.moveTo(W * 0.5, H * 0.5 - 14);
    ctx.lineTo(W * 0.5, H * 0.5 + 14);
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fillRect(8, 8, 250, 34);
    ctx.fillStyle = '#ffffff';
    ctx.font = '10px monospace';
    ctx.fillText(
      `UAV GNSS ${telemetry.gnss.latitude.toFixed(5)}°N ${telemetry.gnss.longitude.toFixed(5)}°E`,
      14,
      21
    );
    ctx.fillStyle = '#d4d4d4';
    ctx.fillText(
      `ALT ${telemetry.gnss.altitude.toFixed(1)}m | YAW ${telemetry.orientation.yawDeg.toFixed(0)}° | GIMBAL ${telemetry.orientation.gimbalPitchDeg.toFixed(0)}°`,
      14,
      35
    );
  }, [telemetry, detections, selectedDetectionId, floodSurgeOffsetM]);

  return (
    <div className="hud-panel rounded-xl p-3 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Video className="w-4 h-4 text-white" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-200">
            UAV Live Payload & Bounding Box Projection
          </h3>
        </div>
        <span
          className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
            telemetry.sensorFeedMode === 'sar'
              ? 'bg-white text-black border border-white'
              : 'bg-white/10 text-neutral-200 border border-white/40'
          }`}
        >
          {telemetry.sensorFeedMode === 'sar' ? 'EOS-04 SAR Cloud-Pen' : 'EO Optical 1080p'}
        </span>
      </div>

      <div className="relative rounded-lg overflow-hidden border border-neutral-800 bg-neutral-950">
        <canvas
          ref={canvasRef}
          width={640}
          height={360}
          role="img"
          aria-label={`UAV live camera feed frame ${currentFrameIndex + 1} showing ${detections.length} georeferenced detections`}
          className="w-full aspect-video block cursor-crosshair"
          onClick={() => selectDetection(detections[0]?.id ?? null)}
        />
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFrameIndex(currentFrameIndex - 1)}
          className="p-1.5 rounded bg-neutral-800/80 hover:bg-neutral-700 text-neutral-100 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Previous UAV Frame"
          title="Previous Frame"
        >
          <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-pressed={isPlaying}
          onClick={togglePlay}
          className="px-2.5 py-1.5 rounded bg-white/20 hover:bg-white/30 border border-white/40 text-white text-xs font-medium inline-flex items-center gap-1 focus:outline-none focus:ring-2 focus:ring-white"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5" aria-hidden="true" />}
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          onClick={() => setFrameIndex(currentFrameIndex + 1)}
          className="p-1.5 rounded bg-neutral-800/80 hover:bg-neutral-700 text-neutral-100 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Next UAV Frame"
          title="Next Frame"
        >
          <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <input
          type="range"
          min={0}
          max={frames.length - 1}
          value={currentFrameIndex}
          onChange={(e) => setFrameIndex(Number(e.target.value))}
          aria-label="UAV Mission Frame Scrubber"
          className="flex-1 accent-white cursor-pointer"
        />
        <span className="text-[11px] font-mono text-neutral-300 w-16 text-right">
          F{currentFrameIndex + 1}/{frames.length}
        </span>
      </div>
    </div>
  );
};
