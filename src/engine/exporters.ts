import type { DetectionRecord, ExplainableActionReport } from '../types/disaster';

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  name: string;
  crs: {
    type: 'name';
    properties: { name: string };
  };
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: {
      type: 'Point';
      coordinates: [number, number, number]; // GeoJSON standard: [longitude, latitude, altitude]
    };
    properties: {
      object_class: DetectionRecord['object_class'];
      bounding_box: [number, number, number, number];
      world_coordinates: [number, number, number]; // [latitude, longitude, altitude]
      timestamp: string;
      positional_error_estimate: number;
      confidence: number;
      damage_severity: DetectionRecord['damageSeverity'];
      flood_depth_m: number;
      sector_id: string;
      frame_index: number;
    };
  }>;
}

/**
 * Generates standardized RFC 7946 GeoJSON FeatureCollection from DetectionRecords.
 * Note: GeoJSON geometry.coordinates strictly follows [lon, lat, alt], while
 * properties.world_coordinates preserves [latitude, longitude, altitude] as specified.
 */
export function buildDetectionGeoJson(
  detections: DetectionRecord[],
  collectionName = 'isro_dmsp_georeferenced_detections'
): GeoJsonFeatureCollection {
  return {
    type: 'FeatureCollection',
    name: collectionName,
    crs: {
      type: 'name',
      properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' },
    },
    features: detections.map((d) => ({
      type: 'Feature',
      id: d.id,
      geometry: {
        type: 'Point',
        coordinates: [
          d.world_coordinates[1],
          d.world_coordinates[0],
          d.world_coordinates[2],
        ],
      },
      properties: {
        object_class: d.object_class,
        bounding_box: d.bounding_box,
        world_coordinates: d.world_coordinates,
        timestamp: d.timestamp,
        positional_error_estimate: d.positional_error_estimate,
        confidence: d.confidence,
        damage_severity: d.damageSeverity,
        flood_depth_m: d.floodDepthAtObjectM,
        sector_id: d.sectorId,
        frame_index: d.frameIndex,
      },
    })),
  };
}

/**
 * Generates standardized CSV export containing:
 * object_class, bounding_box, world_coordinates, timestamp, positional_error_estimate, plus metadata.
 */
export function buildDetectionCsv(detections: DetectionRecord[]): string {
  const headers = [
    'id',
    'object_class',
    'bounding_box',
    'world_coordinates',
    'timestamp',
    'positional_error_estimate',
    'confidence',
    'damage_severity',
    'flood_depth_m',
    'sector_id',
  ];

  const escapeCsv = (val: string | number): string => {
    let str = String(val);
    // Neutralize spreadsheet formula injection (CWE-1236) on string values
    if (typeof val === 'string' && /^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = detections.map((d) =>
    [
      d.id,
      d.object_class,
      JSON.stringify(d.bounding_box),
      JSON.stringify(d.world_coordinates),
      d.timestamp,
      d.positional_error_estimate.toFixed(2),
      d.confidence.toFixed(2),
      d.damageSeverity,
      d.floodDepthAtObjectM.toFixed(2),
      d.sectorId,
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Builds a human-readable Markdown Explainable Emergency Action Report.
 */
export function buildExplainableReportMarkdown(report: ExplainableActionReport): string {
  const lines: string[] = [
    `# ISRO DMSP Explainable Disaster Response Report (${report.reportId})`,
    `- **Mission**: ${report.missionName}`,
    `- **Generated At**: ${report.generatedAt}`,
    `- **Mean Georeferencing Error**: ${report.meanPositionalErrorM} m (Max: ${report.maxPositionalErrorM} m) — Constraint <= 10m: **${report.accuracyConstraintSatisfied ? 'PASS' : 'FAIL'}**`,
    `- **Flood Extent Change (EOS-04 SAR)**: ${report.floodSummary.preDisasterFloodAreaKm2} km² -> ${report.floodSummary.postDisasterFloodAreaKm2} km² (+${report.floodSummary.inundationExpansionPct}%)`,
    '',
    `## Executive Brief`,
    report.executiveBrief,
    '',
    `## Object Detection Summary (${report.totalDetections} Total)`,
    `- Persons: ${report.countsByClass.person}`,
    `- Vehicles: ${report.countsByClass.vehicle}`,
    `- Buildings: ${report.countsByClass.building}`,
    '',
    `## Prioritized Rescue Corridors & Resource Allocation`,
  ];

  report.routes.forEach((route, i) => {
    lines.push(
      `### ${i + 1}. ${route.targetName} [${route.urgencyLevel} — Score ${route.priorityScore}/100]`,
      `- **Assigned Resource**: ${route.assignedResourceCallsign} (${route.assignedResourceType}) from ${route.originFacilityName}`,
      `- **Route**: ${route.routeNodeIds.join(' -> ') || 'Direct vector'} (${route.totalDistanceM} m, ETA ${route.estimatedEtaMin} min)`,
      `- **Explanation**: ${route.explanation}`,
      `- **Factor Breakdown**:`,
      ...route.factors.map(
        (f) =>
          `  - ${f.factor} (Weight ${(f.weight * 100).toFixed(0)}%): ${f.value} -> +${f.contributionScore} pts`
      ),
      ''
    );
  });

  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
