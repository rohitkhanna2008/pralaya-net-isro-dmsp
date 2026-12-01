import type {
  CameraIntrinsics,
  DamageSeverity,
  GeoPoint,
  GisFacility,
  GisRoadEdge,
  GisRoadNode,
  ObjectClass,
  PopulationZone,
  RescueResource,
  SatellitePassLayer,
  UavTelemetryFrame,
} from '../types/disaster';
import {
  MISSION_ORIGIN,
  enuToGeodetic,
  getTerrainElevationM,
} from './georeferencing';

export interface GroundTargetEntity {
  id: string;
  objectClass: ObjectClass;
  label: string;
  sectorId: string;
  enuEast: number;
  enuNorth: number;
  widthM: number;
  heightM: number;
  damageSeverity: DamageSeverity;
  confidence: number;
  /** Optional subtle motion speed in m/s for vehicles or walking people */
  velocityEnu?: { vx: number; vy: number };
}

export const DEFAULT_UAV_INTRINSICS: CameraIntrinsics = {
  focalLengthMm: 24.0,
  sensorWidthMm: 23.5,
  sensorHeightMm: 15.6,
  imageWidthPx: 1920,
  imageHeightPx: 1080,
  cx: 962.4,
  cy: 538.8,
  k1: -0.042,
  k2: 0.011,
  p1: 0.0004,
  p2: -0.0003,
};

export const FLOOD_WATER_LEVEL_M = 17.6;
export const PRE_DISASTER_WATER_LEVEL_M = 11.4;

export function getFloodDepthAtEnu(east: number, north: number, waterLevelM = FLOOD_WATER_LEVEL_M): number {
  const terrainM = getTerrainElevationM(east, north);
  return Math.max(0, Number((waterLevelM - terrainM).toFixed(2)));
}

export const SATELLITE_PASS_LAYERS: SatellitePassLayer[] = [
  {
    id: 'sat-eos04-sar',
    missionName: 'EOS-04 (RISAT-1A) C-Band SAR',
    sensorType: 'sar',
    resolutionM: 1.0,
    acquisitionTime: '2026-12-01T02:18:00Z',
    cloudPenetration: true,
    nightCapable: true,
    swathCoveragePct: 100,
    preDisasterWaterAreaKm2: 0.42,
    postDisasterWaterAreaKm2: 1.94,
    notes: 'All-weather cloud-penetrating C-band backscatter water mask across Chalakudy flood basin.',
  },
  {
    id: 'sat-cartosat3-opt',
    missionName: 'Cartosat-3 Panchromatic + MX',
    sensorType: 'optical',
    resolutionM: 0.25,
    acquisitionTime: '2026-12-01T05:12:00Z',
    cloudPenetration: false,
    nightCapable: false,
    swathCoveragePct: 84,
    preDisasterWaterAreaKm2: 0.42,
    postDisasterWaterAreaKm2: 1.88,
    notes: 'Sub-meter optical orthomosaic for road blockage & rooftop survivor verification (16% cloud mask).',
  },
  {
    id: 'sat-hysis-hyp',
    missionName: 'HySIS VNIR/SWIR Hyperspectral',
    sensorType: 'hyperspectral',
    resolutionM: 30.0,
    acquisitionTime: '2026-12-01T04:40:00Z',
    cloudPenetration: false,
    nightCapable: false,
    swathCoveragePct: 92,
    preDisasterWaterAreaKm2: 0.42,
    postDisasterWaterAreaKm2: 1.91,
    notes: 'Spectral turbidity & sewage/hydrocarbon contamination plume index for safe triage corridors.',
  },
];

function pt(east: number, north: number, extraAlt = 0): GeoPoint {
  const elev = getTerrainElevationM(east, north);
  return enuToGeodetic({ x: east, y: north, z: elev - MISSION_ORIGIN.altitude + extraAlt });
}

export const GIS_FACILITIES: GisFacility[] = [
  {
    id: 'fac-hosp-stjames',
    name: 'St. James Trauma & Relief Hospital',
    type: 'hospital',
    coordinates: pt(430, -280),
    capacity: 220,
    operationalStatus: 'operational',
    floodDepthM: getFloodDepthAtEnu(430, -280),
  },
  {
    id: 'fac-shelter-east',
    name: 'Chalakudy Higher Sec. Relief Camp',
    type: 'shelter',
    coordinates: pt(360, 290),
    capacity: 650,
    operationalStatus: 'operational',
    floodDepthM: getFloodDepthAtEnu(360, 290),
  },
  {
    id: 'fac-ndrf-base',
    name: 'NDRF 04-Bn Forward Boat Staging',
    type: 'ndrf_depot',
    coordinates: pt(-420, -260),
    capacity: 45,
    operationalStatus: 'operational',
    floodDepthM: getFloodDepthAtEnu(-420, -260),
  },
  {
    id: 'fac-grid-sub',
    name: 'KSEB 110kV Basin Substation',
    type: 'power_grid',
    coordinates: pt(-95, 195),
    capacity: 110,
    operationalStatus: 'offline',
    floodDepthM: getFloodDepthAtEnu(-95, 195),
  },
  {
    id: 'fac-shelter-west',
    name: 'Potta Community Shelter',
    type: 'shelter',
    coordinates: pt(-360, 210),
    capacity: 420,
    operationalStatus: 'isolated',
    floodDepthM: getFloodDepthAtEnu(-360, 210),
  },
];

export const GIS_ROAD_NODES: GisRoadNode[] = [
  { id: 'N_NDRF', label: 'NDRF Staging Hub', coordinates: pt(-420, -260) },
  { id: 'N_SW_JUNC', label: 'NH-544 South West Junc', coordinates: pt(-270, -240) },
  { id: 'N_BRIDGE_S', label: 'Old River Bridge (South)', coordinates: pt(-40, -190) },
  { id: 'N_SE_JUNC', label: 'Hospital Link South', coordinates: pt(240, -220) },
  { id: 'N_HOSP', label: 'St. James Hospital', coordinates: pt(430, -280) },
  { id: 'N_CENTRAL_W', label: 'Market Cross West', coordinates: pt(-240, 20) },
  { id: 'N_RIVER_C', label: 'Submerged Causeway', coordinates: pt(10, 15) },
  { id: 'N_CENTRAL_E', label: 'East Embankment Rd', coordinates: pt(260, 35) },
  { id: 'N_NW_SHELTER', label: 'Potta Shelter Gate', coordinates: pt(-360, 210) },
  { id: 'N_NORTH_BYPASS', label: 'Elevated Railway Overpass', coordinates: pt(-60, 340) },
  { id: 'N_NE_CAMP', label: 'Relief Camp North', coordinates: pt(360, 290) },
  { id: 'N_GRID', label: '110kV Substation Spur', coordinates: pt(-95, 195) },
];

function makeEdge(
  id: string,
  from: string,
  to: string,
  name: string,
  midEast: number,
  midNorth: number,
  forcedBlocked?: boolean,
  blockageReason?: string
): GisRoadEdge {
  const a = GIS_ROAD_NODES.find((n) => n.id === from)!;
  const b = GIS_ROAD_NODES.find((n) => n.id === to)!;
  const nA = a.coordinates;
  const nB = b.coordinates;
  const dLat = (nB.latitude - nA.latitude) * 111132;
  const dLon = (nB.longitude - nA.longitude) * 111320 * Math.cos((nA.latitude * Math.PI) / 180);
  const lengthM = Math.round(Math.hypot(dLat, dLon));
  const floodDepthM = getFloodDepthAtEnu(midEast, midNorth);
  const blocked = forcedBlocked ?? floodDepthM > 0.75;
  return {
    id,
    from,
    to,
    name,
    lengthM,
    floodDepthM,
    blocked,
    blockageReason:
      blockageReason ?? (blocked ? `Submerged (${floodDepthM.toFixed(1)}m flood depth)` : undefined),
  };
}

export const GIS_ROAD_EDGES: GisRoadEdge[] = [
  makeEdge('E1', 'N_NDRF', 'N_SW_JUNC', 'Staging Feeder Rd', -345, -250, false),
  makeEdge('E2', 'N_SW_JUNC', 'N_BRIDGE_S', 'Old Bridge Approach', -155, -215, true, 'Bridge deck washed out & debris jam'),
  makeEdge('E3', 'N_BRIDGE_S', 'N_SE_JUNC', 'South Canal Rd', 100, -205, true, '1.8m floodwater & stranded bus'),
  makeEdge('E4', 'N_SE_JUNC', 'N_HOSP', 'Hospital Access Ave', 335, -250, false),
  makeEdge('E5', 'N_SW_JUNC', 'N_CENTRAL_W', 'West Market Arterial', -255, -110, false),
  makeEdge('E6', 'N_CENTRAL_W', 'N_RIVER_C', 'Central Causeway', -115, 17, true, 'Inundated (>2.4m depth)'),
  makeEdge('E7', 'N_RIVER_C', 'N_CENTRAL_E', 'East Causeway', 135, 25, true, 'Submerged embankment'),
  makeEdge('E8', 'N_CENTRAL_E', 'N_SE_JUNC', 'East Bypass South', 250, -90, false),
  makeEdge('E9', 'N_CENTRAL_W', 'N_NW_SHELTER', 'Potta Link Rd', -300, 115, false),
  makeEdge('E10', 'N_NW_SHELTER', 'N_NORTH_BYPASS', 'North Ridge Viaduct', -210, 275, false),
  makeEdge('E11', 'N_NORTH_BYPASS', 'N_NE_CAMP', 'Elevated Railway Overpass East', 150, 315, false),
  makeEdge('E12', 'N_CENTRAL_E', 'N_NE_CAMP', 'Camp Main Rd', 310, 162, false),
  makeEdge('E13', 'N_CENTRAL_W', 'N_GRID', 'Substation Service Rd', -168, 108, true, 'Downed 11kV lines + 1.1m water'),
  makeEdge('E14', 'N_GRID', 'N_NORTH_BYPASS', 'Substation North Spur', -78, 268, false),
];

export const POPULATION_ZONES: PopulationZone[] = [
  {
    id: 'pop-sector-alpha',
    name: 'Sector Alpha — Riverbend Ward',
    center: pt(-30, 15),
    radiusM: 185,
    populationDensityPerKm2: 6400,
    estimatedResidents: 685,
    vulnerableCount: 94,
  },
  {
    id: 'pop-sector-beta',
    name: 'Sector Beta — West Market Cluster',
    center: pt(-245, 35),
    radiusM: 155,
    populationDensityPerKm2: 5200,
    estimatedResidents: 390,
    vulnerableCount: 48,
  },
  {
    id: 'pop-sector-gamma',
    name: 'Sector Gamma — South Canal Settlement',
    center: pt(75, -185),
    radiusM: 165,
    populationDensityPerKm2: 4700,
    estimatedResidents: 410,
    vulnerableCount: 62,
  },
];

export const RESCUE_RESOURCES: RescueResource[] = [
  {
    id: 'res-boat-1',
    callsign: 'NDRF-BOAT-01',
    type: 'ndrf_boat',
    status: 'standby',
    coordinates: pt(-420, -260),
    capacityPeople: 18,
  },
  {
    id: 'res-boat-2',
    callsign: 'NDRF-BOAT-02',
    type: 'ndrf_boat',
    status: 'standby',
    coordinates: pt(-405, -245),
    capacityPeople: 18,
  },
  {
    id: 'res-amb-1',
    callsign: 'EMRI-AMB-108',
    type: 'ambulance',
    status: 'standby',
    coordinates: pt(430, -280),
    capacityPeople: 6,
  },
  {
    id: 'res-heli-1',
    callsign: 'IAF-GARUD-H1',
    type: 'helicopter',
    status: 'standby',
    coordinates: pt(360, 290),
    capacityPeople: 14,
  },
];

export const GROUND_ENTITIES: GroundTargetEntity[] = [
  // Stranded people on rooftops & embankments
  { id: 'T-P01', objectClass: 'person', label: 'Stranded Rooftop Group (A1)', sectorId: 'pop-sector-alpha', enuEast: -38, enuNorth: 34, widthM: 1.4, heightM: 1.8, damageSeverity: 'submerged', confidence: 0.94, velocityEnu: { vx: 0.08, vy: 0.04 } },
  { id: 'T-P02', objectClass: 'person', label: 'Child & Elderly Pair (A2)', sectorId: 'pop-sector-alpha', enuEast: -12, enuNorth: 52, widthM: 1.2, heightM: 1.7, damageSeverity: 'submerged', confidence: 0.91, velocityEnu: { vx: -0.05, vy: 0.06 } },
  { id: 'T-P03', objectClass: 'person', label: 'Embankment Evacuee (A3)', sectorId: 'pop-sector-alpha', enuEast: 68, enuNorth: -22, widthM: 0.9, heightM: 1.75, damageSeverity: 'major', confidence: 0.89 },
  { id: 'T-P04', objectClass: 'person', label: 'West Market Volunteer (B1)', sectorId: 'pop-sector-beta', enuEast: -215, enuNorth: 46, widthM: 0.95, heightM: 1.75, damageSeverity: 'minor', confidence: 0.93 },
  { id: 'T-P05', objectClass: 'person', label: 'Stranded Motorist (C1)', sectorId: 'pop-sector-gamma', enuEast: 56, enuNorth: -175, widthM: 0.95, heightM: 1.75, damageSeverity: 'submerged', confidence: 0.92 },
  { id: 'T-P06', objectClass: 'person', label: 'Canal Bund Resident (C2)', sectorId: 'pop-sector-gamma', enuEast: 92, enuNorth: -158, widthM: 1.0, heightM: 1.72, damageSeverity: 'major', confidence: 0.88 },
  { id: 'T-P07', objectClass: 'person', label: 'Substation Technician (N1)', sectorId: 'pop-sector-beta', enuEast: -118, enuNorth: 175, widthM: 0.95, heightM: 1.75, damageSeverity: 'major', confidence: 0.90 },
  { id: 'T-P08', objectClass: 'person', label: 'Shelter Guide (W1)', sectorId: 'pop-sector-beta', enuEast: -325, enuNorth: 188, widthM: 0.9, heightM: 1.75, damageSeverity: 'intact', confidence: 0.95 },

  // Vehicles (submerged buses, stranded cars, rescue trucks)
  { id: 'T-V01', objectClass: 'vehicle', label: 'Submerged KSRTC Bus', sectorId: 'pop-sector-gamma', enuEast: 84, enuNorth: -195, widthM: 3.1, heightM: 3.2, damageSeverity: 'submerged', confidence: 0.96 },
  { id: 'T-V02', objectClass: 'vehicle', label: 'Stranded Ambulance Van', sectorId: 'pop-sector-alpha', enuEast: -78, enuNorth: 8, widthM: 2.4, heightM: 2.5, damageSeverity: 'submerged', confidence: 0.93 },
  { id: 'T-V03', objectClass: 'vehicle', label: 'Flooded Pickup Truck', sectorId: 'pop-sector-alpha', enuEast: 28, enuNorth: 72, widthM: 2.3, heightM: 2.1, damageSeverity: 'major', confidence: 0.91 },
  { id: 'T-V04', objectClass: 'vehicle', label: 'Active Relief Supply Truck', sectorId: 'pop-sector-beta', enuEast: -245, enuNorth: -38, widthM: 2.7, heightM: 2.8, damageSeverity: 'intact', confidence: 0.95, velocityEnu: { vx: 0.15, vy: 1.1 } },
  { id: 'T-V05', objectClass: 'vehicle', label: 'Washed-Out Sedan', sectorId: 'pop-sector-gamma', enuEast: -32, enuNorth: -182, widthM: 2.0, heightM: 1.6, damageSeverity: 'destroyed', confidence: 0.87 },

  // Buildings (critical structures in flood path)
  { id: 'T-B01', objectClass: 'building', label: 'Riverbend Primary School', sectorId: 'pop-sector-alpha', enuEast: -42, enuNorth: 30, widthM: 24, heightM: 9.5, damageSeverity: 'submerged', confidence: 0.97 },
  { id: 'T-B02', objectClass: 'building', label: 'KSEB 110kV Control House', sectorId: 'pop-sector-beta', enuEast: -95, enuNorth: 195, widthM: 18, heightM: 7.5, damageSeverity: 'major', confidence: 0.95 },
  { id: 'T-B03', objectClass: 'building', label: 'South Canal Anganwadi', sectorId: 'pop-sector-gamma', enuEast: 68, enuNorth: -165, widthM: 15, heightM: 6.2, damageSeverity: 'submerged', confidence: 0.93 },
  { id: 'T-B04', objectClass: 'building', label: 'Market Warehouse Block', sectorId: 'pop-sector-beta', enuEast: -230, enuNorth: 55, widthM: 22, heightM: 8.0, damageSeverity: 'minor', confidence: 0.96 },
  { id: 'T-B05', objectClass: 'building', label: 'Old Timber Mill (Collapsed)', sectorId: 'pop-sector-alpha', enuEast: 18, enuNorth: -58, widthM: 19, heightM: 5.5, damageSeverity: 'destroyed', confidence: 0.92 },
  { id: 'T-B06', objectClass: 'building', label: 'East Embankment Clinic', sectorId: 'pop-sector-gamma', enuEast: 245, enuNorth: 42, widthM: 17, heightM: 7.0, damageSeverity: 'intact', confidence: 0.97 },
];

/**
 * Generates a realistic 120-frame (60s @ 2 Hz telemetry) ISRO-DMSP UAV reconnaissance flight path
 * sweeping an elliptical/figure-8 corridor over the Chalakudy flood zone at ~125m AGL.
 */
export function generateUavMissionTelemetry(totalFrames = 120): UavTelemetryFrame[] {
  const frames: UavTelemetryFrame[] = [];
  const baseTimeMs = Date.parse('2026-12-01T05:25:00.000Z');

  for (let i = 0; i < totalFrames; i++) {
    const t = i / totalFrames;
    const angle = t * Math.PI * 2;

    // Sweeping reconnaissance loop covering South Canal -> Riverbend -> West Market -> North Spur
    const east = 175 * Math.sin(angle) - 25 * Math.cos(2 * angle);
    const north = 195 * Math.cos(angle) - 20;
    const terrainM = getTerrainElevationM(east, north);
    const aglM = 115 + 10 * Math.sin(angle * 2);
    const altM = terrainM + aglM;

    // Velocity tangent for heading
    const dEast = 175 * Math.cos(angle) + 50 * Math.sin(2 * angle);
    const dNorth = -195 * Math.sin(angle);
    const headingDeg = ((Math.atan2(dEast, dNorth) * 180) / Math.PI + 360) % 360;

    // Point gimbal inward toward the flooded river corridor near (0, -20)
    const lookEast = -10 - east;
    const lookNorth = -20 - north;
    const horizDist = Math.hypot(lookEast, lookNorth) || 1;
    const targetHeadingDeg = ((Math.atan2(lookEast, lookNorth) * 180) / Math.PI + 360) % 360;
    let gimbalYawDeg = targetHeadingDeg - headingDeg;
    while (gimbalYawDeg > 180) gimbalYawDeg -= 360;
    while (gimbalYawDeg < -180) gimbalYawDeg += 360;

    const gimbalPitchDeg = -Math.atan2(aglM, horizDist) * (180 / Math.PI);

    // Subtle deterministic wind gusts + RTK-GNSS uncertainty (<= 0.85m) + tactical IMU (<= 0.28 deg)
    const pitchDeg = -4.2 + 1.1 * Math.sin(i * 0.37);
    const rollDeg = 8.5 * Math.cos(angle) + 0.9 * Math.sin(i * 0.53);

    const gnss = enuToGeodetic({
      x: east,
      y: north,
      z: altM - MISSION_ORIGIN.altitude,
    });

    frames.push({
      frameIndex: i,
      timestamp: new Date(baseTimeMs + i * 500).toISOString(),
      elapsedSec: i * 0.5,
      gnss,
      gnssErrorM: 0.65 + 0.18 * Math.abs(Math.sin(i * 0.29)),
      imuErrorDeg: 0.22 + 0.05 * Math.abs(Math.cos(i * 0.41)),
      orientation: {
        pitchDeg: Number(pitchDeg.toFixed(2)),
        rollDeg: Number(rollDeg.toFixed(2)),
        yawDeg: Number(headingDeg.toFixed(2)),
        gimbalPitchDeg: Number(Math.min(-40, Math.max(-78, gimbalPitchDeg)).toFixed(2)),
        gimbalYawDeg: Number(gimbalYawDeg.toFixed(2)),
      },
      intrinsics: DEFAULT_UAV_INTRINSICS,
      speedMs: Number((14.2 + 1.6 * Math.sin(angle * 2)).toFixed(1)),
      batteryPct: Number((92 - (i / totalFrames) * 18).toFixed(1)),
      linkQualityPct: Math.round(96 - 4 * Math.abs(Math.sin(i * 0.21))),
      sensorFeedMode: i % 40 >= 30 ? 'sar' : 'optical',
    });
  }

  return frames;
}
