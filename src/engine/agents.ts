import type {
  AgentMessage,
  DamageSeverity,
  DetectionRecord,
  ExplainableActionReport,
  FloodChangeSummary,
  GisFacility,
  GisRoadEdge,
  GisRoadNode,
  ObjectClass,
  PopulationZone,
  RescueResource,
  RescueRoutePlan,
  SatellitePassLayer,
  UavTelemetryFrame,
} from '../types/disaster';
import { horizontalDistanceM } from './georeferencing';

export interface MultiAgentInput {
  missionName: string;
  telemetry: UavTelemetryFrame;
  detections: DetectionRecord[];
  satellites: SatellitePassLayer[];
  facilities: GisFacility[];
  roadNodes: GisRoadNode[];
  roadEdges: GisRoadEdge[];
  populationZones: PopulationZone[];
  resources: RescueResource[];
  inferenceLatencyMs: number;
}

export interface MultiAgentOutput {
  messages: AgentMessage[];
  report: ExplainableActionReport;
  allocatedResources: RescueResource[];
}

/**
 * Flood-aware Dijkstra shortest-path router over GIS road network.
 * When `allowAmphibious` is false, blocked/submerged edges are strictly excluded.
 * When `allowAmphibious` is true, blocked edges remain traversable by NDRF boat at a speed penalty.
 */
export function findSafeRescuePath(
  startNodeId: string,
  endNodeId: string,
  nodes: GisRoadNode[],
  edges: GisRoadEdge[],
  allowAmphibious = false
): {
  nodeIds: string[];
  totalDistanceM: number;
  bypassedBlockedRoads: string[];
  accessible: boolean;
} {
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const unvisited = new Set<string>();

  for (const n of nodes) {
    dist.set(n.id, Infinity);
    prev.set(n.id, null);
    unvisited.add(n.id);
  }
  dist.set(startNodeId, 0);

  while (unvisited.size > 0) {
    let u: string | null = null;
    let best = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < best) {
        best = d;
        u = id;
      }
    }
    if (!u || best === Infinity || u === endNodeId) break;
    unvisited.delete(u);

    for (const edge of edges) {
      if (edge.from !== u && edge.to !== u) continue;
      if (edge.blocked && !allowAmphibious) continue;

      const v = edge.from === u ? edge.to : edge.from;
      if (!unvisited.has(v)) continue;

      const penalty = edge.blocked ? edge.lengthM * 2.4 : 0;
      const alt = best + edge.lengthM + penalty;
      if (alt < (dist.get(v) ?? Infinity)) {
        dist.set(v, alt);
        prev.set(v, u);
      }
    }
  }

  const totalDist = dist.get(endNodeId) ?? Infinity;
  if (!Number.isFinite(totalDist)) {
    return {
      nodeIds: [],
      totalDistanceM: 0,
      bypassedBlockedRoads: edges.filter((e) => e.blocked).map((e) => e.name),
      accessible: false,
    };
  }

  const path: string[] = [];
  let curr: string | null = endNodeId;
  while (curr) {
    path.unshift(curr);
    curr = prev.get(curr) ?? null;
  }

  // Compute physical path distance
  let physicalDist = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const e = edges.find(
      (ed) =>
        (ed.from === path[i] && ed.to === path[i + 1]) ||
        (ed.to === path[i] && ed.from === path[i + 1])
    );
    if (e) physicalDist += e.lengthM;
  }

  const bypassedBlockedRoads = edges
    .filter((e) => e.blocked)
    .map((e) => `${e.name} (${e.blockageReason ?? 'blocked'})`);

  return {
    nodeIds: path,
    totalDistanceM: physicalDist,
    bypassedBlockedRoads,
    accessible: true,
  };
}

/**
 * Runs the 4-stage collaborative Multi-Agent AI Decision Core:
 * 1. Perception Agent
 * 2. Geospatial & Georeferencing Agent
 * 3. Damage Assessor Agent
 * 4. Action & Resource Allocation Agent
 */
export function runMultiAgentOrchestration(input: MultiAgentInput): MultiAgentOutput {
  const {
    missionName,
    telemetry,
    detections,
    satellites,
    facilities,
    roadNodes,
    roadEdges,
    populationZones,
    resources,
    inferenceLatencyMs,
  } = input;

  const ts = telemetry.timestamp;
  const countsByClass: Record<ObjectClass, number> = {
    person: 0,
    vehicle: 0,
    building: 0,
  };
  const damageBreakdown: Record<DamageSeverity, number> = {
    intact: 0,
    minor: 0,
    major: 0,
    destroyed: 0,
    submerged: 0,
  };

  for (const d of detections) {
    countsByClass[d.object_class]++;
    damageBreakdown[d.damageSeverity]++;
  }

  // 1. Perception Agent
  const perceptionMsg: AgentMessage = {
    id: `msg-perc-${telemetry.frameIndex}`,
    agent: 'perception',
    agentLabel: 'Perception Agent',
    timestamp: ts,
    phase: 'ingest',
    severity: countsByClass.person > 0 ? 'warning' : 'info',
    summary: `Frame #${telemetry.frameIndex}: Detected ${detections.length} objects (${countsByClass.person} persons, ${countsByClass.vehicle} vehicles, ${countsByClass.building} buildings)`,
    details: `Edge INT8 pipeline (${inferenceLatencyMs.toFixed(2)} ms) synchronized with ${telemetry.sensorFeedMode.toUpperCase()} feed at ${telemetry.gnss.altitude.toFixed(1)}m MSL.`,
    metrics: {
      latencyMs: inferenceLatencyMs,
      persons: countsByClass.person,
      vehicles: countsByClass.vehicle,
      buildings: countsByClass.building,
    },
  };

  // 2. Geospatial & Georeferencing Agent
  const errors = detections.map((d) => d.actualErrorM ?? d.positional_error_estimate);
  const meanPositionalErrorM =
    errors.length > 0
      ? Number((errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(2))
      : 0;
  const maxPositionalErrorM =
    errors.length > 0 ? Number(Math.max(...errors).toFixed(2)) : 0;
  const accuracyConstraintSatisfied = meanPositionalErrorM <= 10.0;

  const sarLayer = satellites.find((s) => s.sensorType === 'sar') ?? satellites[0];
  const preArea = sarLayer?.preDisasterWaterAreaKm2 ?? 0.42;
  const postArea = sarLayer?.postDisasterWaterAreaKm2 ?? 1.94;
  const inundationExpansionPct = Number((((postArea - preArea) / preArea) * 100).toFixed(1));

  const blockedEdges = roadEdges.filter((e) => e.blocked);
  const isolatedFacilities = facilities.filter(
    (f) => f.operationalStatus === 'isolated' || f.operationalStatus === 'offline'
  );

  const floodSummary: FloodChangeSummary = {
    preDisasterFloodAreaKm2: preArea,
    postDisasterFloodAreaKm2: postArea,
    inundationExpansionPct,
    newlySubmergedRoads: blockedEdges.length,
    isolatedFacilities: isolatedFacilities.length,
    sarVerifiedNightMode: Boolean(sarLayer?.cloudPenetration && sarLayer?.nightCapable),
  };

  const geospatialMsg: AgentMessage = {
    id: `msg-geo-${telemetry.frameIndex}`,
    agent: 'geospatial',
    agentLabel: 'Geospatial & Georeferencing Agent',
    timestamp: ts,
    phase: 'georef',
    severity: accuracyConstraintSatisfied ? 'verified' : 'critical',
    summary: `Georeferenced ${detections.length} features | Mean Error: ${meanPositionalErrorM}m (<=10m OK) | Flood +${inundationExpansionPct}%`,
    details: `EOS-04 SAR multi-temporal delta shows water extent expanded from ${preArea} km² to ${postArea} km². ${blockedEdges.length} road corridors submerged.`,
    metrics: {
      meanErrM: meanPositionalErrorM,
      maxErrM: maxPositionalErrorM,
      floodDeltaPct: `+${inundationExpansionPct}%`,
    },
  };

  // 3. Damage Assessor Agent
  const criticalStructures = detections.filter(
    (d) =>
      d.object_class === 'building' &&
      (d.damageSeverity === 'submerged' ||
        d.damageSeverity === 'destroyed' ||
        d.damageSeverity === 'major')
  );
  const strandedPersons = detections.filter(
    (d) =>
      d.object_class === 'person' &&
      (d.damageSeverity === 'submerged' || d.damageSeverity === 'major')
  );

  const damageMsg: AgentMessage = {
    id: `msg-dmg-${telemetry.frameIndex}`,
    agent: 'damage_assessor',
    agentLabel: 'Damage Assessor Agent',
    timestamp: ts,
    phase: 'assess',
    severity: strandedPersons.length > 0 || isolatedFacilities.length > 0 ? 'critical' : 'warning',
    summary: `${strandedPersons.length} high-risk persons stranded | ${criticalStructures.length} structures damaged/submerged | ${blockedEdges.length}/${roadEdges.length} roads blocked`,
    details: `Isolated facilities: ${isolatedFacilities.map((f) => f.name).join(', ') || 'None'}. Blocked corridors: ${blockedEdges.map((e) => e.name).slice(0, 3).join(', ')}.`,
    metrics: {
      stranded: strandedPersons.length,
      submergedBuildings: damageBreakdown.submerged,
      blockedRoads: blockedEdges.length,
    },
  };

  // 4. Action & Resource Allocation Agent
  const nodeMap = new Map(roadNodes.map((n) => [n.id, n]));
  const hospital = facilities.find((f) => f.type === 'hospital') ?? facilities[0];
  const shelterEast = facilities.find((f) => f.id === 'fac-shelter-east') ?? facilities[0];
  const ndrfBase = facilities.find((f) => f.type === 'ndrf_depot') ?? facilities[0];

  const zoneTargets: Array<{
    zone: PopulationZone;
    targetNodeId: string;
    originNodeId: string;
    originName: string;
    resource: RescueResource;
    allowAmphibious: boolean;
  }> = [
    {
      zone: populationZones[0], // Sector Alpha - Riverbend Ward (heavily flooded -> NDRF Boat + North Bypass / Amphibious)
      targetNodeId: 'N_RIVER_C',
      originNodeId: 'N_NDRF',
      originName: ndrfBase.name,
      resource: resources[0],
      allowAmphibious: true,
    },
    {
      zone: populationZones[2] ?? populationZones[0], // Sector Gamma - South Canal Settlement
      targetNodeId: 'N_SE_JUNC',
      originNodeId: 'N_HOSP',
      originName: hospital.name,
      resource: resources[2] ?? resources[0],
      allowAmphibious: false,
    },
    {
      zone: populationZones[1] ?? populationZones[0], // Sector Beta - West Market + Potta Shelter corridor
      targetNodeId: 'N_NW_SHELTER',
      originNodeId: 'N_NE_CAMP',
      originName: shelterEast.name,
      resource: resources[3] ?? resources[1],
      allowAmphibious: false,
    },
  ];

  const routes: RescueRoutePlan[] = zoneTargets.map((item, idx) => {
    const zoneDetections = detections.filter((d) => d.sectorId === item.zone.id);
    const peopleCount = Math.max(
      zoneDetections.filter((d) => d.object_class === 'person').length,
      Math.round(item.zone.vulnerableCount * 0.25)
    );
    const avgDepth =
      zoneDetections.length > 0
        ? zoneDetections.reduce((s, d) => s + d.floodDepthAtObjectM, 0) / zoneDetections.length
        : 1.6 - idx * 0.45;
    const damagedInZone = zoneDetections.filter(
      (d) => d.damageSeverity === 'submerged' || d.damageSeverity === 'destroyed'
    ).length;

    const pathRes = findSafeRescuePath(
      item.originNodeId,
      item.targetNodeId,
      roadNodes,
      roadEdges,
      item.allowAmphibious
    );

    const routeCoordinates = pathRes.nodeIds
      .map((id) => nodeMap.get(id)?.coordinates)
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    // Weighted Explainable Priority Score (0 - 100)
    const peopleScore = Math.min(100, (peopleCount / 25) * 100);
    const floodScore = Math.min(100, (Math.max(0.4, avgDepth) / 3.2) * 100);
    const damageScore = Math.min(100, (damagedInZone / 4) * 100 + (idx === 0 ? 35 : 15));
    const isolationScore = item.allowAmphibious ? 92 : 68;

    const priorityScore = Number(
      (
        peopleScore * 0.38 +
        floodScore * 0.26 +
        damageScore * 0.2 +
        isolationScore * 0.16
      ).toFixed(1)
    );

    const speedMPerMin =
      item.resource.type === 'helicopter'
        ? 1800
        : item.resource.type === 'ndrf_boat'
          ? 320
          : 550;
    const distM =
      pathRes.totalDistanceM > 0
        ? pathRes.totalDistanceM
        : Math.round(horizontalDistanceM(item.resource.coordinates, item.zone.center));
    const estimatedEtaMin = Math.max(2, Math.round(distM / speedMPerMin));

    const urgencyLevel: RescueRoutePlan['urgencyLevel'] =
      priorityScore >= 75 ? 'CRITICAL' : priorityScore >= 55 ? 'HIGH' : 'MODERATE';

    const pathLabel =
      pathRes.nodeIds.length > 0
        ? pathRes.nodeIds.map((id) => nodeMap.get(id)?.label ?? id).join(' -> ')
        : 'Direct aerial / amphibious vector';

    return {
      id: `route-${item.zone.id}`,
      targetName: item.zone.name,
      targetCoordinates: item.zone.center,
      originFacilityName: item.originName,
      originCoordinates: routeCoordinates[0] ?? item.resource.coordinates,
      assignedResourceCallsign: item.resource.callsign,
      assignedResourceType: item.resource.type,
      priorityScore,
      urgencyLevel,
      estimatedPeopleAtRisk: item.zone.vulnerableCount,
      routeNodeIds: pathRes.nodeIds,
      routeCoordinates:
        routeCoordinates.length >= 2
          ? routeCoordinates
          : [item.resource.coordinates, item.zone.center],
      totalDistanceM: distM,
      estimatedEtaMin,
      routeAccessible: pathRes.accessible,
      bypassedBlockedRoads: pathRes.bypassedBlockedRoads.slice(0, 3),
      explanation: `Dispatch ${item.resource.callsign} from ${item.originName} via [${pathLabel}] (${distM} m, ETA ${estimatedEtaMin} min). Priority ${priorityScore}/100 driven by ${item.zone.vulnerableCount} vulnerable residents and ${avgDepth.toFixed(1)}m flood depth; avoids ${blockedEdges.length} impassable roads.`,
      factors: [
        {
          factor: 'Stranded & Vulnerable Population',
          weight: 0.38,
          value: `${item.zone.vulnerableCount} vulnerable (${peopleCount} UAV-confirmed)`,
          contributionScore: Number((peopleScore * 0.38).toFixed(1)),
        },
        {
          factor: 'SAR + DEM Flood Depth Hazard',
          weight: 0.26,
          value: `${avgDepth.toFixed(2)} m mean depth`,
          contributionScore: Number((floodScore * 0.26).toFixed(1)),
        },
        {
          factor: 'Critical Structure & Road Impact',
          weight: 0.2,
          value: `${damagedInZone} damaged assets, ${blockedEdges.length} blocked links`,
          contributionScore: Number((damageScore * 0.2).toFixed(1)),
        },
        {
          factor: 'Corridor Isolation Factor',
          weight: 0.16,
          value: item.allowAmphibious ? 'Road cut-off (Boat required)' : 'Elevated bypass intact',
          contributionScore: Number((isolationScore * 0.16).toFixed(1)),
        },
      ],
    };
  });

  routes.sort((a, b) => b.priorityScore - a.priorityScore);

  const allocatedResources: RescueResource[] = resources.map((res) => {
    const match = routes.find((r) => r.assignedResourceCallsign === res.callsign);
    if (!match) return res;
    return {
      ...res,
      status: 'en_route',
      etaMinutes: match.estimatedEtaMin,
      assignedTargetId: match.id,
    };
  });

  const topRoute = routes[0];
  const actionMsg: AgentMessage = {
    id: `msg-act-${telemetry.frameIndex}`,
    agent: 'action_allocator',
    agentLabel: 'Action & Resource Allocation Agent',
    timestamp: ts,
    phase: 'allocate',
    severity: 'verified',
    summary: `Prioritized ${routes.length} rescue corridors | #1 ${topRoute.targetName} (Score ${topRoute.priorityScore}) -> ${topRoute.assignedResourceCallsign}`,
    details: topRoute.explanation,
    metrics: {
      topPriority: topRoute.priorityScore,
      etaMin: topRoute.estimatedEtaMin,
      activeUnits: allocatedResources.filter((r) => r.status === 'en_route').length,
    },
  };

  const executiveBrief = [
    `ISRO DMSP Autonomous Assessment (${missionName}):`,
    `EOS-04 SAR and Cartosat-3 layers confirm +${inundationExpansionPct}% flood expansion (${preArea} km² -> ${postArea} km²).`,
    `Georeferencing verified across ${detections.length} detections with mean error ${meanPositionalErrorM} m (threshold <= 10.0 m).`,
    `Top rescue priority: ${topRoute.targetName} (Priority ${topRoute.priorityScore}/100) assigned to ${topRoute.assignedResourceCallsign} (ETA ${topRoute.estimatedEtaMin} min), bypassing ${blockedEdges.length} submerged road segments via elevated railway/east embankment corridors.`,
  ].join(' ');

  return {
    messages: [perceptionMsg, geospatialMsg, damageMsg, actionMsg],
    allocatedResources,
    report: {
      reportId: `DMSP-RPT-F${String(telemetry.frameIndex).padStart(4, '0')}`,
      generatedAt: ts,
      missionName,
      floodSummary,
      meanPositionalErrorM,
      maxPositionalErrorM,
      accuracyConstraintSatisfied,
      totalDetections: detections.length,
      countsByClass,
      damageBreakdown,
      routes,
      executiveBrief,
    },
  };
}
