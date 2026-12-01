import React from 'react';
import { Bot, CheckCircle2, AlertCircle, Radar, ShieldAlert } from 'lucide-react';
import { useMissionStore } from '../store/useMissionStore';
import type { AgentRoleId } from '../types/disaster';

const AGENT_BADGE: Record<AgentRoleId, { color: string; short: string }> = {
  perception: { color: 'text-neutral-200 bg-white/15 border-white/30', short: 'PERCEPTION' },
  geospatial: { color: 'text-neutral-200 bg-white/15 border-white/30', short: 'GEOREF' },
  damage_assessor: { color: 'text-neutral-200 bg-white/15 border-white/30', short: 'DAMAGE' },
  action_allocator: { color: 'text-neutral-200 bg-white/15 border-white/30', short: 'ACTION' },
};

export const AgentConsole: React.FC = () => {
  const messages = useMissionStore((s) => s.agentMessages);
  const latestFour = messages.slice(-4);

  return (
    <div className="hud-panel rounded-xl p-3 flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-white" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-200">
            Multi-Agent AI Decision Core
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] text-neutral-200 font-medium">
          <Radar className="w-3 h-3 animate-pulse" /> Autonomous Loop
        </span>
      </div>

      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {latestFour.map((m) => {
          const badge = AGENT_BADGE[m.agent];
          return (
            <div
              key={m.id}
              className="rounded-lg bg-neutral-900/75 border border-neutral-800/90 p-2.5 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badge.color}`}>
                  {badge.short}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400 font-mono">
                  {m.severity === 'verified' ? (
                    <CheckCircle2 className="w-3 h-3 text-white" />
                  ) : m.severity === 'critical' ? (
                    <ShieldAlert className="w-3 h-3 text-white" />
                  ) : (
                    <AlertCircle className="w-3 h-3 text-white" />
                  )}
                  {m.timestamp.slice(11, 19)}Z
                </span>
              </div>
              <div className="font-medium text-neutral-100 leading-snug">{m.summary}</div>
              <div className="text-[11px] text-neutral-400 leading-relaxed">{m.details}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
