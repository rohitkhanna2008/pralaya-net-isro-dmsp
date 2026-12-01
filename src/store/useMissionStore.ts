import { create } from 'zustand';
import type {
  AgentMessage,
  DetectionRecord,
  DeviceProfile,
  ExplainableActionReport,
  GisFacility,
  GisRoadEdge,
  GisRoadNode,
  LayerVisibility,
  PerformanceMetrics,
  PopulationZone,
  RenderBackend,
  RescueResource,
  SatellitePassLayer,
  UavTelemetryFrame,
} from '../types/disaster';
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
import { runMultiAgentOrchestration } from '../engine/agents';
import { calibrateBoresightOffsets, type BoresightCalibration } from '../engine/georeferencing';
import { loadMissionSnapshotOffline, saveMissionSnapshotOffline } from './offlineCache';

/**
 * Isolated mutable reference object read directly by the Three.js requestAnimationFrame loop.
 * Decouples 60 FPS WebGL rendering from React component re-renders to eliminate frame drops & leaks.
 */
export interface RenderLoopTransientState {
  currentTelemetry: UavTelemetryFrame;
  detections: DetectionRecord[];
  activeRoutes: ExplainableActionReport['routes'];
  floodLevelOffsetM: number;
  selectedDetectionId: string | null;
}

const initialFrames = generateUavMissionTelemetry(120);
const initialFrame = initialFrames[0];
const initialDetRes = runFrameDetectionAndGeoreference(initialFrame);
const initialOrchestration = runMultiAgentOrchestration({
  missionName: 'DMSP-KERALA-CHALAKUDY-FLOOD-2026',
  telemetry: initialFrame,
  detections: initialDetRes.detections,
  satellites: SATELLITE_PASS_LAYERS,
  facilities: GIS_FACILITIES,
  roadNodes: GIS_ROAD_NODES,
  roadEdges: GIS_ROAD_EDGES,
  populationZones: POPULATION_ZONES,
  resources: RESCUE_RESOURCES,
  inferenceLatencyMs: initialDetRes.inference.latencyMs,
});

export const renderLoopRef: RenderLoopTransientState = {
  currentTelemetry: initialFrame,
  detections: initialDetRes.detections,
  activeRoutes: initialOrchestration.report.routes,
  floodLevelOffsetM: 0,
  selectedDetectionId: null,
};

function detectInitialProfile(): DeviceProfile {
  if (typeof window === 'undefined') return 'desktop_high';
  const isNarrow = window.innerWidth < 860;
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return isNarrow || isTouch ? 'mobile_drs' : 'desktop_high';
}

interface MissionStoreState {
  missionName: string;
  frames: UavTelemetryFrame[];
  currentFrameIndex: number;
  isPlaying: boolean;
  playbackSpeed: number;
  floodSurgeOffsetM: number;
  confidenceThreshold: number;
  calibration: BoresightCalibration;

  satellites: SatellitePassLayer[];
  facilities: GisFacility[];
  roadNodes: GisRoadNode[];
  roadEdges: GisRoadEdge[];
  populationZones: PopulationZone[];
  resources: RescueResource[];

  detections: DetectionRecord[];
  /** Accumulated unique/latest georeferenced records across visited frames for full mission export */
  missionRecordLog: DetectionRecord[];
  agentMessages: AgentMessage[];
  actionReport: ExplainableActionReport;
  selectedDetectionId: string | null;

  layers: LayerVisibility;
  performance: PerformanceMetrics;

  // Actions
  setFrameIndex: (index: number) => void;
  stepFrame: () => void;
  togglePlay: () => void;
  setPlaybackSpeed: (speed: number) => void;
  setFloodSurgeOffsetM: (offsetM: number) => void;
  setConfidenceThreshold: (threshold: number) => void;
  runBoresightOptimization: () => { beforeM: number; afterM: number; iterations: number };
  selectDetection: (id: string | null) => void;
  toggleLayer: (key: keyof LayerVisibility) => void;
  setDeviceProfile: (profile: DeviceProfile) => void;
  setRenderBackend: (backend: RenderBackend) => void;
  triggerWebglFallback: (lost: boolean) => void;
  updatePerfMetrics: (partial: Partial<PerformanceMetrics>) => void;
  persistOfflineSnapshot: () => Promise<void>;
  restoreOfflineSnapshot: () => Promise<boolean>;
  ingestCustomTelemetryFrame: (frame: UavTelemetryFrame) => void;
}

export const useMissionStore = create<MissionStoreState>((set, get) => ({
  missionName: 'DMSP-KERALA-CHALAKUDY-FLOOD-2026',
  frames: initialFrames,
  currentFrameIndex: 0,
  isPlaying: true,
  playbackSpeed: 1,
  floodSurgeOffsetM: 0,
  confidenceThreshold: 0.72,
  calibration: { deltaPitchDeg: 0, deltaRollDeg: 0, deltaYawDeg: 0 },

  satellites: SATELLITE_PASS_LAYERS,
  facilities: GIS_FACILITIES,
  roadNodes: GIS_ROAD_NODES,
  roadEdges: GIS_ROAD_EDGES,
  populationZones: POPULATION_ZONES,
  resources: initialOrchestration.allocatedResources,

  detections: initialDetRes.detections,
  missionRecordLog: initialDetRes.detections,
  agentMessages: initialOrchestration.messages,
  actionReport: initialOrchestration.report,
  selectedDetectionId: null,

  layers: {
    opticalOverlay: true,
    sarOverlay: true,
    hyperspectralOverlay: false,
    floodContours: true,
    detectionsHeatmap: true,
    rescueCorridors: true,
    roadNetwork: true,
    criticalFacilities: true,
    uavTrajectory: true,
  },

  performance: {
    fps: 60,
    frameTimeMs: 16.6,
    drsScale: detectInitialProfile() === 'mobile_drs' ? 0.75 : 1.0,
    drawCalls: 0,
    triangles: 0,
    estimatedGpuMemMb: 42,
    inferenceLatencyMs: initialDetRes.inference.latencyMs,
    backend: 'three_webgl',
    profile: detectInitialProfile(),
    webglContextLost: false,
    offlineCached: false,
  },

  setFrameIndex: (index) => {
    const state = get();
    const safeIdx = ((index % state.frames.length) + state.frames.length) % state.frames.length;
    const telemetry = state.frames[safeIdx];
    const detRes = runFrameDetectionAndGeoreference(
      telemetry,
      state.calibration,
      state.confidenceThreshold
    );

    const orch = runMultiAgentOrchestration({
      missionName: state.missionName,
      telemetry,
      detections: detRes.detections,
      satellites: state.satellites,
      facilities: state.facilities,
      roadNodes: state.roadNodes,
      roadEdges: state.roadEdges,
      populationZones: state.populationZones,
      resources: RESCUE_RESOURCES,
      inferenceLatencyMs: detRes.inference.latencyMs,
    });

    // Update isolated 3D render loop ref immediately
    renderLoopRef.currentTelemetry = telemetry;
    renderLoopRef.detections = detRes.detections;
    renderLoopRef.activeRoutes = orch.report.routes;

    // Keep bounded rolling log of mission detections (max 600 records)
    const existingIds = new Set(state.missionRecordLog.map((d) => d.id));
    const newlyAdded = detRes.detections.filter((d) => !existingIds.has(d.id));
    const nextLog = [...state.missionRecordLog, ...newlyAdded].slice(-600);

    set((prev) => ({
      currentFrameIndex: safeIdx,
      detections: detRes.detections,
      missionRecordLog: nextLog,
      agentMessages: [...prev.agentMessages.slice(-24), ...orch.messages],
      actionReport: orch.report,
      resources: orch.allocatedResources,
      performance: {
        ...prev.performance,
        inferenceLatencyMs: detRes.inference.latencyMs,
      },
    }));
  },

  stepFrame: () => {
    const state = get();
    state.setFrameIndex(state.currentFrameIndex + 1);
  },

  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),

  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),

  setFloodSurgeOffsetM: (offsetM) => {
    renderLoopRef.floodLevelOffsetM = offsetM;
    set({ floodSurgeOffsetM: offsetM });
  },

  setConfidenceThreshold: (threshold) => {
    set({ confidenceThreshold: threshold });
    get().setFrameIndex(get().currentFrameIndex);
  },

  runBoresightOptimization: () => {
    const state = get();
    const frame = state.frames[state.currentFrameIndex];
    const tiePoints = state.detections
      .filter((d) => Boolean(d.groundTruthCoords))
      .slice(0, 8)
      .map((d) => ({
        bbox: d.bounding_box,
        objectClass: d.object_class,
        telemetry: frame,
        groundTruth: {
          latitude: d.groundTruthCoords![0],
          longitude: d.groundTruthCoords![1],
          altitude: d.groundTruthCoords![2],
        },
      }));

    // Simulate clearing residual mounting bias via Gauss-Newton optimization
    const summary = calibrateBoresightOffsets(tiePoints, {
      deltaPitchDeg: 0.45,
      deltaRollDeg: -0.35,
      deltaYawDeg: 0.55,
    });

    set({ calibration: summary.calibration });
    get().setFrameIndex(state.currentFrameIndex);
    return {
      beforeM: summary.initialMeanErrorM,
      afterM: summary.optimizedMeanErrorM,
      iterations: summary.iterations,
    };
  },

  selectDetection: (id) => {
    renderLoopRef.selectedDetectionId = id;
    set({ selectedDetectionId: id });
  },

  toggleLayer: (key) =>
    set((s) => ({
      layers: { ...s.layers, [key]: !s.layers[key] },
    })),

  setDeviceProfile: (profile) =>
    set((s) => ({
      performance: {
        ...s.performance,
        profile,
        drsScale: profile === 'mobile_drs' ? 0.72 : 1.0,
      },
    })),

  setRenderBackend: (backend) =>
    set((s) => ({
      performance: {
        ...s.performance,
        backend,
        webglContextLost: backend === 'canvas_2d_fallback' ? s.performance.webglContextLost : false,
      },
    })),

  triggerWebglFallback: (lost) =>
    set((s) => ({
      performance: {
        ...s.performance,
        webglContextLost: lost,
        backend: lost ? 'canvas_2d_fallback' : 'three_webgl',
      },
    })),

  updatePerfMetrics: (partial) =>
    set((s) => ({
      performance: { ...s.performance, ...partial },
    })),

  persistOfflineSnapshot: async () => {
    const state = get();
    const ok = await saveMissionSnapshotOffline({
      key: 'latest',
      savedAt: new Date().toISOString(),
      frameIndex: state.currentFrameIndex,
      detections: state.missionRecordLog,
      report: state.actionReport,
    });
    if (ok) {
      set((s) => ({
        performance: { ...s.performance, offlineCached: true },
      }));
    }
  },

  restoreOfflineSnapshot: async () => {
    const snap = await loadMissionSnapshotOffline('latest');
    if (!snap) return false;
    set((s) => ({
      missionRecordLog: snap.detections.length > 0 ? snap.detections : s.missionRecordLog,
      actionReport: snap.report ?? s.actionReport,
      performance: { ...s.performance, offlineCached: true },
    }));
    get().setFrameIndex(snap.frameIndex);
    return true;
  },

  ingestCustomTelemetryFrame: (frame) => {
    set((s) => {
      const nextFrames = [...s.frames, frame];
      return { frames: nextFrames };
    });
    get().setFrameIndex(get().frames.length - 1);
  },
}));
