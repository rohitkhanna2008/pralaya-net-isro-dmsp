import type { UavTelemetryFrame } from '../types/disaster';
import { DEFAULT_UAV_INTRINSICS } from './scenarioData';

export interface ValidationResult<T> {
  ok: true;
  data: T;
}

export interface ValidationErrorResult {
  ok: false;
  error: string;
}

function isFiniteInRange(val: unknown, min: number, max: number): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Safely parses and validates external UAV telemetry JSON payloads.
 * Guards against prototype pollution, NaN/Infinity, and out-of-range WGS84/attitude values.
 */
export function parseAndValidateTelemetryJson(
  rawJson: string,
  fallbackFrameIndex = 0
): ValidationResult<UavTelemetryFrame> | ValidationErrorResult {
  if (rawJson.length > 64_000) {
    return { ok: false, error: 'Telemetry payload exceeds 64 KB safety limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in telemetry payload.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Telemetry payload must be a JSON object.' };
  }

  const gnss = parsed.gnss;
  const orientation = parsed.orientation;
  if (!isRecord(gnss) || !isRecord(orientation)) {
    return { ok: false, error: 'Missing required "gnss" or "orientation" object.' };
  }

  if (
    !isFiniteInRange(gnss.latitude, -90, 90) ||
    !isFiniteInRange(gnss.longitude, -180, 180) ||
    !isFiniteInRange(gnss.altitude, -400, 20_000)
  ) {
    return { ok: false, error: 'GNSS coordinates out of valid WGS84 bounds.' };
  }

  if (
    !isFiniteInRange(orientation.yawDeg, -360, 360) ||
    !isFiniteInRange(orientation.pitchDeg, -90, 90) ||
    !isFiniteInRange(orientation.rollDeg, -180, 180) ||
    !isFiniteInRange(orientation.gimbalPitchDeg, -90, 15) ||
    !isFiniteInRange(orientation.gimbalYawDeg, -180, 180)
  ) {
    return { ok: false, error: 'UAV/Gimbal orientation angles out of valid range.' };
  }

  const timestamp =
    typeof parsed.timestamp === 'string' && !Number.isNaN(Date.parse(parsed.timestamp))
      ? new Date(parsed.timestamp).toISOString()
      : new Date().toISOString();

  const sensorMode =
    parsed.sensorFeedMode === 'sar' ||
    parsed.sensorFeedMode === 'hyperspectral' ||
    parsed.sensorFeedMode === 'optical'
      ? parsed.sensorFeedMode
      : 'optical';

  return {
    ok: true,
    data: {
      frameIndex: isFiniteInRange(parsed.frameIndex, 0, 1_000_000)
        ? Math.floor(parsed.frameIndex)
        : fallbackFrameIndex,
      timestamp,
      elapsedSec: isFiniteInRange(parsed.elapsedSec, 0, 86_400) ? parsed.elapsedSec : 0,
      gnss: {
        latitude: gnss.latitude,
        longitude: gnss.longitude,
        altitude: gnss.altitude,
      },
      gnssErrorM: isFiniteInRange(parsed.gnssErrorM, 0.01, 50) ? parsed.gnssErrorM : 0.85,
      imuErrorDeg: isFiniteInRange(parsed.imuErrorDeg, 0.01, 10) ? parsed.imuErrorDeg : 0.25,
      orientation: {
        pitchDeg: orientation.pitchDeg,
        rollDeg: orientation.rollDeg,
        yawDeg: ((orientation.yawDeg % 360) + 360) % 360,
        gimbalPitchDeg: orientation.gimbalPitchDeg,
        gimbalYawDeg: orientation.gimbalYawDeg,
      },
      intrinsics: DEFAULT_UAV_INTRINSICS,
      speedMs: isFiniteInRange(parsed.speedMs, 0, 120) ? parsed.speedMs : 14.0,
      batteryPct: isFiniteInRange(parsed.batteryPct, 0, 100) ? parsed.batteryPct : 85,
      linkQualityPct: isFiniteInRange(parsed.linkQualityPct, 0, 100) ? parsed.linkQualityPct : 95,
      sensorFeedMode: sensorMode,
    },
  };
}
