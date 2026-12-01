import { describe, expect, it } from 'vitest';
import { findSafeRescuePath, runMultiAgentOrchestration } from '../engine/agents';
import {
  GIS_FACILITIES,
  GIS_ROAD_EDGES,
  GIS_ROAD_NODES,
  POPULATION_ZONES,
  RESCUE_RESOURCES,
  SATELLITE_PASS_LAYERS,
  generateUavMissionTelemetry,
} from '../engine/scenarioData';
import { runFrameDetectionAndGeoreference } from '../engine/detector';

describe('Multi-Agent AI Decision Core & Flood-Aware Routing', () => {
  it('routes ground rescue vehicles around blocked/submerged roads using Dijkstra', () => {
    // Path from NDRF base to Hospital: direct south bridge E2/E3 are blocked -> must take west/east bypass!
    const safePath = findSafeRescuePath(
      'N_NDRF',
      'N_HOSP',
      GIS_ROAD_NODES,
      GIS_ROAD_EDGES,
      false
    );

    expect(safePath.accessible).toBe(true);
    expect(safePath.nodeIds[0]).toBe('N_NDRF');
    expect(safePath.nodeIds[safePath.nodeIds.length - 1]).toBe('N_HOSP');
    expect(safePath.nodeIds).not.toContain('N_BRIDGE_S');
    expect(safePath.nodeIds).not.toContain('N_RIVER_C');
  });

  it('executes all 4 collaborative agents and produces explainable priority rankings', () => {
    const frames = generateUavMissionTelemetry(20);
    const telemetry = frames[5];
    const detRes = runFrameDetectionAndGeoreference(telemetry);

    const out = runMultiAgentOrchestration({
      missionName: 'TEST-DMSP-MISSION',
      telemetry,
      detections: detRes.detections,
      satellites: SATELLITE_PASS_LAYERS,
      facilities: GIS_FACILITIES,
      roadNodes: GIS_ROAD_NODES,
      roadEdges: GIS_ROAD_EDGES,
      populationZones: POPULATION_ZONES,
      resources: RESCUE_RESOURCES,
      inferenceLatencyMs: detRes.inference.latencyMs,
    });

    expect(out.messages).toHaveLength(4);
    expect(out.messages.map((m) => m.agent)).toEqual([
      'perception',
      'geospatial',
      'damage_assessor',
      'action_allocator',
    ]);

    expect(out.report.accuracyConstraintSatisfied).toBe(true);
    expect(out.report.meanPositionalErrorM).toBeLessThanOrEqual(10.0);
    expect(out.report.floodSummary.inundationExpansionPct).toBeGreaterThan(200);
    expect(out.report.routes.length).toBeGreaterThanOrEqual(3);

    // Routes must be sorted descending by priorityScore and include explainable factors
    for (let i = 0; i < out.report.routes.length - 1; i++) {
      expect(out.report.routes[i].priorityScore).toBeGreaterThanOrEqual(
        out.report.routes[i + 1].priorityScore
      );
      expect(out.report.routes[i].factors.length).toBe(4);
    }
  });
});
