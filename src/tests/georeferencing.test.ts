import { describe, expect, it } from 'vitest';
import {
  calibrateBoresightOffsets,
  distortNormalized,
  enuToGeodetic,
  geodeticToEnu,
  getTerrainElevationM,
  horizontalDistanceM,
  MISSION_ORIGIN,
  projectBoundingBoxToWorld,
  projectWorldPointToPixel,
  undistortPixel,
} from '../engine/georeferencing';
import { generateUavMissionTelemetry, DEFAULT_UAV_INTRINSICS } from '../engine/scenarioData';
import { runFrameDetectionAndGeoreference } from '../engine/detector';

describe('Georeferencing & Calibration Math Engine', () => {
  it('converts WGS84 <-> local ENU with sub-millimeter round-trip fidelity', () => {
    const enuIn = { x: 245.67, y: -183.42, z: 32.15 };
    const geo = enuToGeodetic(enuIn);
    const enuOut = geodeticToEnu(geo);

    expect(Math.abs(enuOut.x - enuIn.x)).toBeLessThan(1e-4);
    expect(Math.abs(enuOut.y - enuIn.y)).toBeLessThan(1e-4);
    expect(Math.abs(enuOut.z - enuIn.z)).toBeLessThan(1e-4);
  });

  it('inverts Brown-Conrady radial and tangential lens distortion accurately', () => {
    const xOrig = 0.24;
    const yOrig = -0.17;
    const { xd, yd } = distortNormalized(xOrig, yOrig, DEFAULT_UAV_INTRINSICS);

    const fx =
      (DEFAULT_UAV_INTRINSICS.focalLengthMm / DEFAULT_UAV_INTRINSICS.sensorWidthMm) *
      DEFAULT_UAV_INTRINSICS.imageWidthPx;
    const fy =
      (DEFAULT_UAV_INTRINSICS.focalLengthMm / DEFAULT_UAV_INTRINSICS.sensorHeightMm) *
      DEFAULT_UAV_INTRINSICS.imageHeightPx;

    const u = DEFAULT_UAV_INTRINSICS.cx + fx * xd;
    const v = DEFAULT_UAV_INTRINSICS.cy + fy * yd;

    const recovered = undistortPixel(u, v, DEFAULT_UAV_INTRINSICS);
    expect(Math.abs(recovered.x - xOrig)).toBeLessThan(1e-6);
    expect(Math.abs(recovered.y - yOrig)).toBeLessThan(1e-6);
  });

  it('round-trips 3D terrain point -> distorted pixel -> 3D DEM ray intersection within 0.05m', () => {
    const frames = generateUavMissionTelemetry(12);
    const telemetry = frames[3];

    const east = 15;
    const north = -10;
    const elev = getTerrainElevationM(east, north);
    const trueWorld = enuToGeodetic({
      x: east,
      y: north,
      z: elev - MISSION_ORIGIN.altitude,
    });

    const px = projectWorldPointToPixel(trueWorld, telemetry);
    expect(px).not.toBeNull();
    expect(px!.inFrame).toBe(true);

    const bbox: [number, number, number, number] = [
      px!.u - 10,
      px!.v - 20,
      px!.u + 10,
      px!.v,
    ];
    const proj = projectBoundingBoxToWorld(bbox, 'person', telemetry);
    const errM = horizontalDistanceM(proj.world, trueWorld);
    expect(errM).toBeLessThan(0.05);
  });

  it('converges Gauss-Newton boresight optimization from >10m misalignment to <= 1m error', () => {
    const frames = generateUavMissionTelemetry(16);
    const telemetry = frames[2];

    const sampleCoords = [
      { east: -35, north: 25 },
      { east: 25, north: -20 },
      { east: -15, north: -45 },
      { east: 45, north: 15 },
      { east: 0, north: 0 },
    ];

    const tiePoints = sampleCoords
      .map((c) => {
        const elev = getTerrainElevationM(c.east, c.north);
        const world = enuToGeodetic({
          x: c.east,
          y: c.north,
          z: elev - MISSION_ORIGIN.altitude,
        });
        const px = projectWorldPointToPixel(world, telemetry);
        if (!px || !px.inFrame) return null;
        return {
          bbox: [px.u - 8, px.v - 16, px.u + 8, px.v] as [number, number, number, number],
          objectClass: 'person' as const,
          telemetry,
          groundTruth: world,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    expect(tiePoints.length).toBeGreaterThanOrEqual(4);

    // Inject uncalibrated mounting bias (~4 deg pitch, ~3 deg yaw) causing >10m initial error
    const result = calibrateBoresightOffsets(tiePoints, {
      deltaPitchDeg: 4.0,
      deltaRollDeg: -2.5,
      deltaYawDeg: 3.5,
    });

    expect(result.initialMeanErrorM).toBeGreaterThan(10.0);
    expect(result.optimizedMeanErrorM).toBeLessThan(0.5);
    expect(result.meets10mConstraint).toBe(true);
  });

  it('enforces mean positional error <= 10.0 meters across the full 120-frame UAV mission', () => {
    const frames = generateUavMissionTelemetry(120);
    const allErrors: number[] = [];

    for (let i = 0; i < frames.length; i += 4) {
      const { detections } = runFrameDetectionAndGeoreference(frames[i]);
      for (const d of detections) {
        if (typeof d.actualErrorM === 'number') {
          allErrors.push(d.actualErrorM);
        }
        expect(d.positional_error_estimate).toBeLessThanOrEqual(10.0);
      }
    }

    expect(allErrors.length).toBeGreaterThan(50);
    const meanErrorM = allErrors.reduce((a, b) => a + b, 0) / allErrors.length;
    const maxErrorM = Math.max(...allErrors);

    expect(meanErrorM).toBeLessThanOrEqual(10.0);
    expect(maxErrorM).toBeLessThanOrEqual(10.0);
  });
});
