import { describe, expect, it } from 'vitest';
import { parseAndValidateTelemetryJson } from '../engine/validation';
import { buildDetectionCsv } from '../engine/exporters';
import type { DetectionRecord } from '../types/disaster';

describe('Security & Input Validation', () => {
  it('accepts a valid external UAV telemetry JSON payload', () => {
    const payload = JSON.stringify({
      frameIndex: 12,
      gnss: { latitude: 10.301, longitude: 76.333, altitude: 135.5 },
      orientation: {
        yawDeg: 45,
        pitchDeg: -3,
        rollDeg: 2,
        gimbalPitchDeg: -55,
        gimbalYawDeg: 5,
      },
      sensorFeedMode: 'sar',
    });

    const res = parseAndValidateTelemetryJson(payload);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.frameIndex).toBe(12);
      expect(res.data.sensorFeedMode).toBe('sar');
      expect(res.data.gnss.altitude).toBe(135.5);
    }
  });

  it('rejects malformed, oversized, or out-of-bounds WGS84/attitude payloads', () => {
    expect(parseAndValidateTelemetryJson('{bad json').ok).toBe(false);
    expect(parseAndValidateTelemetryJson('[]').ok).toBe(false);
    expect(parseAndValidateTelemetryJson('x'.repeat(70_000)).ok).toBe(false);

    const badLat = JSON.stringify({
      gnss: { latitude: 120, longitude: 76.3, altitude: 100 },
      orientation: { yawDeg: 0, pitchDeg: 0, rollDeg: 0, gimbalPitchDeg: -50, gimbalYawDeg: 0 },
    });
    expect(parseAndValidateTelemetryJson(badLat).ok).toBe(false);

    const badGimbal = JSON.stringify({
      gnss: { latitude: 10.3, longitude: 76.3, altitude: 100 },
      orientation: { yawDeg: 0, pitchDeg: 0, rollDeg: 0, gimbalPitchDeg: 60, gimbalYawDeg: 0 },
    });
    expect(parseAndValidateTelemetryJson(badGimbal).ok).toBe(false);
  });

  it('neutralizes CSV spreadsheet formula injection prefixes', () => {
    const suspiciousRecord: DetectionRecord = {
      id: '=CMD("calc")',
      frameIndex: 0,
      object_class: 'person',
      bounding_box: [10, 20, 30, 50],
      world_coordinates: [10.3005, 76.332, 14.0],
      timestamp: '2026-12-01T05:25:00.000Z',
      positional_error_estimate: 2.1,
      confidence: 0.92,
      damageSeverity: 'submerged',
      floodDepthAtObjectM: 1.5,
      sectorId: '+SUM(1,2)',
    };

    const csv = buildDetectionCsv([suspiciousRecord]);
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+SUM");
  });
});
