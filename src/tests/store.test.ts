import { describe, expect, it } from 'vitest';
import { renderLoopRef, useMissionStore } from '../store/useMissionStore';

describe('Mission Store & Isolated Render Loop Integration', () => {
  it('synchronizes isolated renderLoopRef when stepping frames and preserves state across WebGL fallback', () => {
    const store = useMissionStore.getState();
    const initialLogLen = store.missionRecordLog.length;

    store.setFrameIndex(15);
    const updated = useMissionStore.getState();
    expect(updated.currentFrameIndex).toBe(15);
    expect(renderLoopRef.currentTelemetry.frameIndex).toBe(15);
    expect(updated.missionRecordLog.length).toBeGreaterThanOrEqual(initialLogLen);

    // Trigger WebGL context loss fallback and verify state preservation
    updated.triggerWebglFallback(true);
    const fallbackState = useMissionStore.getState();
    expect(fallbackState.performance.webglContextLost).toBe(true);
    expect(fallbackState.performance.backend).toBe('canvas_2d_fallback');
    expect(fallbackState.currentFrameIndex).toBe(15);
    expect(fallbackState.detections.length).toBeGreaterThan(0);

    // Restore 3D backend
    fallbackState.triggerWebglFallback(false);
    expect(useMissionStore.getState().performance.backend).toBe('three_webgl');
  });

  it('updates flood surge offset and runs boresight calibration within 10m constraint', () => {
    const store = useMissionStore.getState();
    store.setFloodSurgeOffsetM(1.4);
    expect(renderLoopRef.floodLevelOffsetM).toBe(1.4);

    const opt = store.runBoresightOptimization();
    expect(opt.afterM).toBeLessThanOrEqual(10.0);
    expect(opt.iterations).toBeGreaterThan(0);
    expect(useMissionStore.getState().actionReport.accuracyConstraintSatisfied).toBe(true);
  });
});
