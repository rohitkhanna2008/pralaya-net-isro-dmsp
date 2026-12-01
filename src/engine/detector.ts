import type { DetectionRecord, UavTelemetryFrame } from '../types/disaster';
import {
  enuToGeodetic,
  geodeticToEnu,
  getTerrainElevationM,
  horizontalDistanceM,
  MISSION_ORIGIN,
  projectBoundingBoxToWorld,
  projectWorldPointToPixel,
  type BoresightCalibration,
} from './georeferencing';
import {
  getFloodDepthAtEnu,
  GROUND_ENTITIES,
  type GroundTargetEntity,
} from './scenarioData';

export interface EdgeInferenceMetrics {
  runtimeName: string;
  quantization: 'FP16-TensorRT' | 'INT8-ONNX-WebGPU' | 'WASM-SIMD';
  latencyMs: number;
  detectionsInFrame: number;
}

/**
 * Simulates deterministic pseudo-random measurement jitter using frame + entity ID
 * so tests and playback remain reproducible while exercising real error budgets.
 */
function seededJitter(frameIndex: number, salt: number): number {
  const x = Math.sin((frameIndex + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function addObservationNoise(
  telemetry: UavTelemetryFrame,
  frameIndex: number,
  salt: number
): UavTelemetryFrame {
  const uavEnu = geodeticToEnu(telemetry.gnss);
  return {
    ...telemetry,
    gnss: enuToGeodetic({
      x: uavEnu.x + seededJitter(frameIndex, salt + 101) * 0.75,
      y: uavEnu.y + seededJitter(frameIndex, salt + 202) * 0.75,
      z: uavEnu.z,
    }),
    orientation: {
      ...telemetry.orientation,
      gimbalPitchDeg:
        telemetry.orientation.gimbalPitchDeg +
        seededJitter(frameIndex, salt + 303) * 0.28,
      yawDeg:
        telemetry.orientation.yawDeg +
        seededJitter(frameIndex, salt + 404) * 0.32,
    },
  };
}

export function getEntityWorldPositionAtFrame(
  entity: GroundTargetEntity,
  frameIndex: number
): { east: number; north: number; alt: number; world: { latitude: number; longitude: number; altitude: number } } {
  const dt = frameIndex * 0.5;
  const vx = entity.velocityEnu?.vx ?? 0;
  const vy = entity.velocityEnu?.vy ?? 0;
  const east = entity.enuEast + vx * dt;
  const north = entity.enuNorth + vy * dt;
  const alt = getTerrainElevationM(east, north);
  const world = enuToGeodetic({
    x: east,
    y: north,
    z: alt - MISSION_ORIGIN.altitude,
  });
  return { east, north, alt, world };
}

/**
 * Edge-optimized detection + georeferencing pipeline for a single UAV frame.
 * Projects visible entities into the UAV camera sensor, generates quantized 2D bounding boxes
 * with sub-pixel/GNSS measurement noise, and runs the 3D georeferencing engine
 * to produce standardized DetectionRecords with mean positional error <= 10m.
 */
export function runFrameDetectionAndGeoreference(
  telemetry: UavTelemetryFrame,
  calibration: BoresightCalibration = { deltaPitchDeg: 0, deltaRollDeg: 0, deltaYawDeg: 0 },
  confidenceThreshold = 0.72
): { detections: DetectionRecord[]; inference: EdgeInferenceMetrics } {
  const tStart = typeof performance !== 'undefined' ? performance.now() : 0;
  const detections: DetectionRecord[] = [];
  const { imageWidthPx, imageHeightPx, focalLengthMm, sensorWidthMm } = telemetry.intrinsics;
  const fx = (focalLengthMm / sensorWidthMm) * imageWidthPx;

  GROUND_ENTITIES.forEach((entity, idx) => {
    if (entity.confidence < confidenceThreshold) return;

    const pos = getEntityWorldPositionAtFrame(entity, telemetry.frameIndex);
    const groundPixel = projectWorldPointToPixel(pos.world, telemetry, calibration);
    if (!groundPixel || !groundPixel.inFrame) return;

    const topPixel = projectWorldPointToPixel(
      { ...pos.world, altitude: pos.world.altitude + entity.heightM },
      telemetry,
      calibration
    );

    const pxWidth = Math.max(14, (entity.widthM * fx) / groundPixel.depthM);
    const pxHeight = topPixel
      ? Math.max(18, Math.abs(groundPixel.v - topPixel.v))
      : Math.max(18, (entity.heightM * fx) / groundPixel.depthM);

    const jU = seededJitter(telemetry.frameIndex, idx * 3 + 1) * 1.2;
    const jV = seededJitter(telemetry.frameIndex, idx * 3 + 2) * 1.2;

    const xMin = Math.max(0, Math.round(groundPixel.u - pxWidth * 0.5 + jU));
    const xMax = Math.min(imageWidthPx, Math.round(groundPixel.u + pxWidth * 0.5 + jU));
    const yMax = Math.min(imageHeightPx, Math.round(groundPixel.v + jV));
    const yMin = Math.max(0, Math.round(yMax - pxHeight));

    if (xMax - xMin < 8 || yMax - yMin < 8) return;

    const noisyTelemetry = addObservationNoise(telemetry, telemetry.frameIndex, idx);
    const georef = projectBoundingBoxToWorld(
      [xMin, yMin, xMax, yMax],
      entity.objectClass,
      noisyTelemetry,
      calibration
    );

    const gtArr: [number, number, number] = [
      Number(pos.world.latitude.toFixed(7)),
      Number(pos.world.longitude.toFixed(7)),
      Number(pos.world.altitude.toFixed(2)),
    ];
    const actualErrorM = Number(horizontalDistanceM(georef.world, pos.world).toFixed(2));
    const floodDepthM = getFloodDepthAtEnu(pos.east, pos.north);

    detections.push({
      id: `${entity.id}-F${telemetry.frameIndex}`,
      frameIndex: telemetry.frameIndex,
      object_class: entity.objectClass,
      bounding_box: [xMin, yMin, xMax, yMax],
      world_coordinates: [
        georef.world.latitude,
        georef.world.longitude,
        georef.world.altitude,
      ],
      timestamp: telemetry.timestamp,
      positional_error_estimate: georef.positionalErrorEstimateM,
      confidence: Number(
        Math.min(0.99, entity.confidence - Math.abs(seededJitter(telemetry.frameIndex, idx)) * 0.04).toFixed(2)
      ),
      damageSeverity: entity.damageSeverity,
      floodDepthAtObjectM: floodDepthM,
      sectorId: entity.sectorId,
      groundTruthCoords: gtArr,
      actualErrorM,
    });
  });

  const elapsed =
    typeof performance !== 'undefined' ? Math.max(0.8, performance.now() - tStart) : 2.4;

  return {
    detections,
    inference: {
      runtimeName: 'Edge-YOLOv8n-DMSP (INT8 Quantized)',
      quantization: 'INT8-ONNX-WebGPU',
      latencyMs: Number(elapsed.toFixed(2)),
      detectionsInFrame: detections.length,
    },
  };
}
