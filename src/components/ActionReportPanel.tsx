import React from 'react';
import { Navigation, ShieldCheck, FileText, Download } from 'lucide-react';
import { useMissionStore } from '../store/useMissionStore';
import {
  buildExplainableReportMarkdown,
  triggerFileDownload,
} from '../engine/exporters';

export const ActionReportPanel: React.FC = () => {
  const report = useMissionStore((s) => s.actionReport);
  const resources = useMissionStore((s) => s.resources);

  const exportMarkdown = () => {
    const md = buildExplainableReportMarkdown(report);
    triggerFileDownload(`${report.reportId}.md`, md, 'text/markdown');
  };

  return (
    <div className="hud-panel rounded-xl p-3 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-white" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-200">
            Explainable Emergency Action Plan
          </h3>
        </div>
        <button
          onClick={exportMarkdown}
          className="inline-flex items-center gap-1 rounded bg-white/20 hover:bg-white/30 border border-white/40 px-2 py-1 text-[11px] font-medium text-neutral-100"
        >
          <Download className="w-3 h-3" /> Report .MD
        </button>
      </div>

      {/* Accuracy & Flood Change Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2">
          <div className="text-[10px] text-neutral-300">Mean Georef Error</div>
          <div className="font-mono font-semibold text-neutral-200 flex items-center gap-1">
            {report.meanPositionalErrorM} m
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <div className="text-[10px] text-neutral-400">Constraint &le; 10.0 m</div>
        </div>
        <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2">
          <div className="text-[10px] text-neutral-300">SAR Flood Delta</div>
          <div className="font-mono font-semibold text-neutral-200">
            +{report.floodSummary.inundationExpansionPct}%
          </div>
          <div className="text-[10px] text-neutral-400">
            {report.floodSummary.preDisasterFloodAreaKm2} &rarr; {report.floodSummary.postDisasterFloodAreaKm2} km&sup2;
          </div>
        </div>
        <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2">
          <div className="text-[10px] text-neutral-300">Blocked Roads</div>
          <div className="font-mono font-semibold text-neutral-200">
            {report.floodSummary.newlySubmergedRoads} Links
          </div>
          <div className="text-[10px] text-neutral-400">
            {report.floodSummary.isolatedFacilities} isolated facilities
          </div>
        </div>
        <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2">
          <div className="text-[10px] text-neutral-300">Active Units</div>
          <div className="font-mono font-semibold text-neutral-200">
            {resources.filter((r) => r.status === 'en_route').length}/{resources.length}
          </div>
          <div className="text-[10px] text-neutral-400">NDRF / EMRI / IAF</div>
        </div>
      </div>

      <p className="text-xs text-neutral-300 bg-neutral-900/60 border border-neutral-800/80 rounded-lg p-2.5 leading-relaxed">
        {report.executiveBrief}
      </p>

      {/* Prioritized Corridors */}
      <div className="space-y-2.5">
        {report.routes.map((route, idx) => (
          <div
            key={route.id}
            className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2.5 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-white/20 text-neutral-200 text-[11px] font-bold">
                  {idx + 1}
                </span>
                <span className="text-xs font-semibold text-neutral-100">{route.targetName}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    route.urgencyLevel === 'CRITICAL'
                      ? 'bg-white text-black border border-white'
                      : 'bg-white/10 text-neutral-200 border border-white/40'
                  }`}
                >
                  {route.urgencyLevel} &bull; {route.priorityScore}/100
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-100 font-mono">
              <span className="inline-flex items-center gap-1">
                <Navigation className="w-3 h-3 text-white" />
                {route.assignedResourceCallsign}
              </span>
              <span>Dist: {route.totalDistanceM}m</span>
              <span>ETA: {route.estimatedEtaMin} min</span>
              <span>At Risk: {route.estimatedPeopleAtRisk} ppl</span>
            </div>

            <div className="text-[11px] text-neutral-300 leading-relaxed">{route.explanation}</div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              {route.factors.map((f) => (
                <div
                  key={f.factor}
                  className="rounded bg-neutral-950/70 border border-neutral-800/80 px-2 py-1 text-[10px]"
                >
                  <div className="flex justify-between text-neutral-400">
                    <span className="truncate">{f.factor}</span>
                    <span className="text-neutral-200 font-mono">+{f.contributionScore}</span>
                  </div>
                  <div className="text-neutral-200 truncate">{f.value}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
