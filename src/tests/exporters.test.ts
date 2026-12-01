import { describe, expect, it } from 'vitest';
import {
  buildDetectionCsv,
  buildDetectionGeoJson,
  buildExplainableReportMarkdown,
} from '../engine/exporters';
import { generateUavMissionTelemetry, GIS_FACILITIES, GIS_ROAD_EDGES, GIS_ROAD_NODES, POPULATION_ZONES, RESCUE_RESOURCES, SATELLITE_PASS_LAYERS } from '../engine/scenarioData';
import { runFrameDetectionAndGeoreference } from '../engine/detector';
import { runMultiAgentOrchestration } from '../engine/agents';

describe('GeoJSON, CSV & Action Report Exporters', () => {
  it('exports valid RFC 7946 GeoJSON and CSV with all required georeferencing fields', () => {
    const telemetry = generateUavMissionTelemetry(10)[0];
    const { detections, inference } = runFrameDetectionAndGeoreference(telemetry);
    expect(detections.length).toBeGreaterThan(0);

    const geojson = buildDetectionGeoJson(detections, 'TEST_EXPORT');
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features.length).toBe(detections.length);

    const first = geojson.features[0];
    expect(first.geometry.type).toBe('Point');
    // GeoJSON geometry coordinates are [longitude, latitude, altitude]
    expect(first.geometry.coordinates[0]).toBe(first.properties.world_coordinates[1]);
    expect(first.geometry.coordinates[1]).toBe(first.properties.world_coordinates[0]);
    expect(['person', 'vehicle', 'building']).toContain(first.properties.object_class);
    expect(first.properties.bounding_box).toHaveLength(4);
    expect(first.properties.world_coordinates).toHaveLength(3);
    expect(typeof first.properties.timestamp).toBe('string');
    expect(first.properties.positional_error_estimate).toBeLessThanOrEqual(10);

    const csv = buildDetectionCsv(detections);
    const lines = csv.split('\n');
    expect(lines.length).toBe(detections.length + 1);
    expect(lines[0]).toContain('object_class');
    expect(lines[0]).toContain('bounding_box');
    expect(lines[0]).toContain('world_coordinates');
    expect(lines[0]).toContain('timestamp');
    expect(lines[0]).toContain('positional_error_estimate');

    const orch = runMultiAgentOrchestration({
      missionName: 'TEST_EXPORT',
      telemetry,
      detections,
      satellites: SATELLITE_PASS_LAYERS,
      facilities: GIS_FACILITIES,
      roadNodes: GIS_ROAD_NODES,
      roadEdges: GIS_ROAD_EDGES,
      populationZones: POPULATION_ZONES,
      resources: RESCUE_RESOURCES,
      inferenceLatencyMs: inference.latencyMs,
    });
    const md = buildExplainableReportMarkdown(orch.report);
    expect(md).toContain('ISRO DMSP Explainable Disaster Response Report');
    expect(md).toContain('Prioritized Rescue Corridors');
  });
});
