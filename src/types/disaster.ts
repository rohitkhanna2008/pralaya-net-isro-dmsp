export type ObjectClass = 'person' | 'vehicle' | 'building';

export type SatelliteSensorMode = 'optical' | 'sar' | 'hyperspectral';

export type DamageSeverity = 'intact' | 'minor' | 'major' | 'destroyed' | 'submerged';

export type AgentRoleId =
  | 'perception'
  | 'geospatial'
  | 'damage_assessor'
  | 'action_allocator';

export type DeviceProfile = 'desktop_high' | 'mobile_drs';

export type RenderBackend = 'three_webgl' | 'maplibre_3d' | 'canvas_2d_fallback';

export interface GeoPoint {
  latitude: number;
  longitude: number;
  altitude: number;
}

export interface CameraIntrinsics {
  focalLengthMm: number;
  sensorWidthMm: number;
  sensorHeightMm: number;
  imageWidthPx: number;
  imageHeightPx: number;
  cx: number;
  cy: number;
  /** Brown-Conrady radial distortion coefficients */
  k1: number;
  k2: number;
  /** Brown-Conrady tangential distortion coefficients */
  p1: number;
  p2: number;
}

export interface UavOrientation {
  /** Degrees, nose up positive */
  pitchDeg: number;
  /** Degrees, right wing down positive */
  rollDeg: number;
  /** Degrees, clockwise from True North (0 = North, 90 = East) */
  yawDeg: number;
  /** Gimbal depression angle in degrees relative to horizon (e.g. -52 deg) */
  gimbalPitchDeg: number;
  /** Gimbal yaw offset relative to airframe in degrees */
  gimbalYawDeg: number;
}

export interface UavTelemetryFrame {
  frameIndex: number;
  timestamp: string;
  elapsedSec: number;
  gnss: GeoPoint;
  /** GNSS horizontal/vertical uncertainty in meters (1-sigma) */
  gnssErrorM: number;
  /** IMU attitude uncertainty in degrees (1-sigma) */
  imuErrorDeg: number;
  orientation: UavOrientation;
  intrinsics: CameraIntrinsics;
  speedMs: number;
  batteryPct: number;
  linkQualityPct: number;
  sensorFeedMode: SatelliteSensorMode;
}

export interface SatellitePassLayer {
  id: string;
  missionName: string;
  sensorType: SatelliteSensorMode;
  resolutionM: number;
  acquisitionTime: string;
  cloudPenetration: boolean;
  nightCapable: boolean;
  swathCoveragePct: number;
  /** Pre-disaster baseline vs post-disaster flood extent km^2 */
  preDisasterWaterAreaKm2: number;
  postDisasterWaterAreaKm2: number;
  notes: string;
}

export interface GisFacility {
  id: string;
  name: string;
  type: 'hospital' | 'power_grid' | 'shelter' | 'ndrf_depot';
  coordinates: GeoPoint;
  capacity: number;
  operationalStatus: 'operational' | 'degraded' | 'offline' | 'isolated';
  floodDepthM: number;
}

export interface GisRoadNode {
  id: string;
  label: string;
  coordinates: GeoPoint;
}

export interface GisRoadEdge {
  id: string;
  from: string;
  to: string;
  name: string;
  lengthM: number;
  floodDepthM: number;
  blocked: boolean;
  blockageReason?: string;
}

export interface PopulationZone {
  id: string;
  name: string;
  center: GeoPoint;
  radiusM: number;
  populationDensityPerKm2: number;
  estimatedResidents: number;
  vulnerableCount: number;
}

export interface RescueResource {
  id: string;
  callsign: string;
  type: 'ndrf_boat' | 'ambulance' | 'rescue_uav' | 'helicopter';
  status: 'standby' | 'en_route' | 'engaged';
  coordinates: GeoPoint;
  capacityPeople: number;
  etaMinutes?: number;
  assignedTargetId?: string;
}

export interface DetectionRecord {
  id: string;
  frameIndex: number;
  object_class: ObjectClass;
  /** [x_min, y_min, x_max, y_max] in image pixels */
  bounding_box: [number, number, number, number];
  /** [latitude, longitude, altitude] in WGS84 */
  world_coordinates: [number, number, number];
  timestamp: string;
  /** Estimated 1-sigma / 95% radial positional error in meters */
  positional_error_estimate: number;
  confidence: number;
  damageSeverity: DamageSeverity;
  floodDepthAtObjectM: number;
  sectorId: string;
  /** Optional reference ground truth for accuracy validation */
  groundTruthCoords?: [number, number, number];
  actualErrorM?: number;
}

export interface AgentMessage {
  id: string;
  agent: AgentRoleId;
  agentLabel: string;
  timestamp: string;
  phase: 'ingest' | 'georef' | 'assess' | 'allocate';
  severity: 'info' | 'warning' | 'critical' | 'verified';
  summary: string;
  details: string;
  metrics?: Record<string, string | number>;
}

export interface FloodChangeSummary {
  preDisasterFloodAreaKm2: number;
  postDisasterFloodAreaKm2: number;
  inundationExpansionPct: number;
  newlySubmergedRoads: number;
  isolatedFacilities: number;
  sarVerifiedNightMode: boolean;
}

export interface ExplainableFactor {
  factor: string;
  weight: number;
  value: string;
  contributionScore: number;
}

export interface RescueRoutePlan {
  id: string;
  targetName: string;
  targetCoordinates: GeoPoint;
  originFacilityName: string;
  originCoordinates: GeoPoint;
  assignedResourceCallsign: string;
  assignedResourceType: RescueResource['type'];
  priorityScore: number;
  urgencyLevel: 'CRITICAL' | 'HIGH' | 'MODERATE';
  estimatedPeopleAtRisk: number;
  routeNodeIds: string[];
  routeCoordinates: GeoPoint[];
  totalDistanceM: number;
  estimatedEtaMin: number;
  routeAccessible: boolean;
  bypassedBlockedRoads: string[];
  explanation: string;
  factors: ExplainableFactor[];
}

export interface ExplainableActionReport {
  reportId: string;
  generatedAt: string;
  missionName: string;
  floodSummary: FloodChangeSummary;
  meanPositionalErrorM: number;
  maxPositionalErrorM: number;
  accuracyConstraintSatisfied: boolean;
  totalDetections: number;
  countsByClass: Record<ObjectClass, number>;
  damageBreakdown: Record<DamageSeverity, number>;
  routes: RescueRoutePlan[];
  executiveBrief: string;
}

export interface LayerVisibility {
  opticalOverlay: boolean;
  sarOverlay: boolean;
  hyperspectralOverlay: boolean;
  floodContours: boolean;
  detectionsHeatmap: boolean;
  rescueCorridors: boolean;
  roadNetwork: boolean;
  criticalFacilities: boolean;
  uavTrajectory: boolean;
}

export interface PerformanceMetrics {
  fps: number;
  frameTimeMs: number;
  drsScale: number;
  drawCalls: number;
  triangles: number;
  estimatedGpuMemMb: number;
  inferenceLatencyMs: number;
  backend: RenderBackend;
  profile: DeviceProfile;
  webglContextLost: boolean;
  offlineCached: boolean;
}
