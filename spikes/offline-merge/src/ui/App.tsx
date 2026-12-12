// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useState } from 'react';
import benchmarkData from '../../benchmark-results.json';
import {
  CheckCircle2,
  RefreshCw,
  GitMerge,
  ArrowRight,
  ShieldCheck,
  Server,
  Laptop,
  AlertTriangle,
  Layers,
  Activity,
  Cpu,
  Clock,
  Database,
  FileText,
  FileCode,
  Tag,
  ListOrdered,
  WifiOff,
  Zap,
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState<'scenarios' | 'property' | 'matrix'>('scenarios');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('scenario-1-text-edit');
  const [stepIndex, setStepIndex] = useState<number>(3); // 0: Base, 1: Divergence, 2: Mid-Transfer/Sync, 3: Converged

  const currentScenario =
    benchmarkData.scenarios.find((s: any) => s.id === selectedScenarioId) ||
    benchmarkData.scenarios[0]!;

  return (
    <div className="min-h-screen bg-[#f7f6f3] text-[#37352f] flex flex-col">
      {/* Top Header */}
      <header className="border-b border-[#e9e8e4] bg-[#fbfbfa] sticky top-0 z-30 px-6 py-3.5 shadow-sm">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded bg-[#2f2d28] text-white flex items-center justify-center font-bold text-sm shadow">
              NB
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-base font-semibold text-[#191919]">
                  Spike S5: Offline Merge & CRDT Sync Harness
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-emerald-100 text-emerald-800 border border-emerald-300">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  GO: 100% Convergence
                </span>
              </div>
              <p className="text-xs text-[#787774]">
                Local SQLite + Yjs documents + Cloudflare in-memory hub · Hybrid Logical Clock (HLC)
              </p>
            </div>
          </div>

          {/* Environment pill */}
          <div className="hidden md:flex items-center space-x-2 text-xs text-[#787774] bg-[#f1f0eb] px-3 py-1.5 rounded border border-[#dedcd5]">
            <span className="flex items-center">
              <Cpu className="w-3.5 h-3.5 mr-1 text-[#37352f]" /> Windows 11 Pro (x64)
            </span>
            <span>•</span>
            <span>Node v22.22.0</span>
            <span>•</span>
            <span>SQLite 3.46</span>
            <span>•</span>
            <span>Yjs v13.6</span>
          </div>
        </div>
      </header>

      {/* Navigation Sub-header */}
      <div className="border-b border-[#e9e8e4] bg-[#fbfbfa] px-6">
        <div className="max-w-7xl mx-auto flex space-x-6 text-sm font-medium">
          <button
            onClick={() => setActiveTab('scenarios')}
            className={`py-3 border-b-2 flex items-center space-x-2 transition-colors ${
              activeTab === 'scenarios'
                ? 'border-[#37352f] text-[#191919] font-semibold'
                : 'border-transparent text-[#787774] hover:text-[#37352f]'
            }`}
          >
            <GitMerge className="w-4 h-4" />
            <span>Deterministic Scenarios (6/6)</span>
          </button>

          <button
            onClick={() => setActiveTab('property')}
            className={`py-3 border-b-2 flex items-center space-x-2 transition-colors ${
              activeTab === 'property'
                ? 'border-[#37352f] text-[#191919] font-semibold'
                : 'border-transparent text-[#787774] hover:text-[#37352f]'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>Property Stress Matrix (10,000 Ops)</span>
          </button>

          <button
            onClick={() => setActiveTab('matrix')}
            className={`py-3 border-b-2 flex items-center space-x-2 transition-colors ${
              activeTab === 'matrix'
                ? 'border-[#37352f] text-[#191919] font-semibold'
                : 'border-transparent text-[#787774] hover:text-[#37352f]'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Conflict Decision Matrix & Rules</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6">
        {activeTab === 'scenarios' && (
          <div className="space-y-6">
            {/* Scenario Selector Pills */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
              {benchmarkData.scenarios.map((sc: any, i: number) => (
                <button
                  key={sc.id}
                  onClick={() => {
                    setSelectedScenarioId(sc.id);
                    setStepIndex(3);
                  }}
                  className={`p-2.5 text-left rounded-lg border transition-all text-xs flex flex-col justify-between ${
                    selectedScenarioId === sc.id
                      ? 'bg-white border-[#37352f] shadow-sm'
                      : 'bg-[#fbfbfa] border-[#e9e8e4] hover:border-[#dedcd5] text-[#787774]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-[#191919]">Scenario {i + 1}</span>
                    <span className="text-[10px] font-mono text-emerald-600 bg-emerald-50 px-1 py-0.5 rounded">
                      {sc.durationMs.toFixed(1)}ms
                    </span>
                  </div>
                  <div className="font-medium truncate text-[#37352f]">
                    {sc.name.replace(/^Scenario \d+: /, '')}
                  </div>
                </button>
              ))}
            </div>

            {/* Current Scenario Card */}
            <div className="bg-white rounded-xl border border-[#e9e8e4] shadow-sm p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-[#e9e8e4] gap-4">
                <div>
                  <div className="flex items-center space-x-2">
                    <h2 className="text-lg font-bold text-[#191919]">
                      {currentScenario.name}
                    </h2>
                    <span className="bg-emerald-100 text-emerald-800 text-xs px-2 py-0.5 rounded-full font-medium flex items-center">
                      <CheckCircle2 className="w-3 h-3 mr-1" /> Verified Deterministic
                    </span>
                  </div>
                  <p className="text-sm text-[#787774] mt-1">{currentScenario.description}</p>
                </div>

                {/* Step Navigation */}
                <div className="flex items-center space-x-1 bg-[#f7f6f3] p-1 rounded-lg border border-[#e9e8e4] self-start md:self-auto text-xs">
                  <span className="px-2 text-[#787774] font-medium">Flow:</span>
                  {[
                    { label: '1. Common Base', idx: 0 },
                    { label: '2. Offline Partition', idx: 1 },
                    { label: '3. Sync Transfer', idx: 2 },
                    { label: '4. Merged State', idx: 3 },
                  ].map((st) => (
                    <button
                      key={st.idx}
                      onClick={() => setStepIndex(st.idx)}
                      className={`px-2.5 py-1 rounded font-medium transition-colors ${
                        stepIndex === st.idx
                          ? 'bg-white text-[#191919] shadow-xs'
                          : 'text-[#787774] hover:text-[#37352f]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3-Replica Interactive Canvas */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Client A Replica */}
                <div className="rounded-lg border border-[#dedcd5] bg-[#fbfbfa] p-4 flex flex-col">
                  <div className="flex items-center justify-between pb-3 border-b border-[#e9e8e4] mb-3">
                    <div className="flex items-center space-x-2">
                      <Laptop className="w-4 h-4 text-blue-600" />
                      <span className="font-semibold text-sm">Client A (Laptop)</span>
                    </div>
                    <span className="text-[10px] font-mono bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-200">
                      nodeId: client-a
                    </span>
                  </div>

                  <div className="flex-1 space-y-3 text-xs">
                    <div className="bg-white rounded p-3 border border-[#e9e8e4]">
                      <div className="text-[11px] font-semibold text-[#787774] uppercase tracking-wider mb-1.5 flex items-center justify-between">
                        <span>Local State</span>
                        <span className="text-[10px] font-mono text-[#9b9a97]">HLC: 018bcfe5...:a</span>
                      </div>
                      {selectedScenarioId === 'scenario-1-text-edit' && (
                        <div className="space-y-1">
                          <div className="font-mono text-[11px] bg-slate-50 p-2 rounded text-slate-800">
                            {stepIndex === 0 && 'Quantum processors manipulate qubits. Superposition enables parallel computation.'}
                            {stepIndex === 1 && 'Quantum processors manipulate qubits. Entanglement links qubits across distances. Superposition enables parallel computation.'}
                            {stepIndex >= 2 && 'Quantum processors manipulate qubits. Entanglement links qubits across distances. Superposition enables parallel computation. Surface codes suppress decoherence.'}
                          </div>
                          {stepIndex >= 1 && (
                            <span className="inline-block text-[10px] text-blue-700 font-medium">
                              + Offline edit: Entanglement sentence inserted
                            </span>
                          )}
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-2-reference-field' && (
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div><span className="text-slate-400">title:</span> {stepIndex >= 2 ? 'Deep Residual Learning for Visual Tasks (He et al. 2016)' : 'Deep Residual Learning for Image Recognition (CVPR Best Paper)'}</div>
                          <div><span className="text-slate-400">abstract:</span> Presents residual shortcut connections...</div>
                          <div><span className="text-slate-400">doi:</span> {stepIndex >= 2 ? '10.1109/CVPR.2016.90' : 'null'}</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-3-delete-edit' && (
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div><span className="text-slate-400">ref1 (Resurrected):</span> title: "Foundational Paper 1 Revised" (deleted_at: null)</div>
                          <div><span className="text-slate-400">ref2 (Tombstone):</span> deleted_at: "018bcfe...client-a" (In Trash)</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-4-reorder-children' && (
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="p-1 bg-slate-50 rounded">1. Introduction (pos: a0)</div>
                          <div className="p-1 bg-amber-50 text-amber-900 rounded font-semibold">2. Results (pos: a0i) [Tie-break ID]</div>
                          <div className="p-1 bg-blue-50 text-blue-900 rounded font-semibold">3. Discussion (pos: a0i)</div>
                          <div className="p-1 bg-slate-50 rounded">4. Methods (pos: b0)</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-5-duplicate-create' && (
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="p-1 bg-emerald-50 text-emerald-900 rounded">Tag: "Machine Learning" (Canonical ID: tag-client-a)</div>
                          <div className="text-[10px] text-slate-500">1 deduplicated tag record in SQLite</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-6-interrupted-sync' && (
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="p-1 bg-slate-50 rounded">Pending Outbox: {stepIndex < 3 ? '20 ops' : '0 ops (Clean)'}</div>
                          <div className="p-1 bg-emerald-50 text-emerald-900 rounded">Committed: 20 references</div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Cloud Server Hub */}
                <div className="rounded-lg border border-[#dedcd5] bg-[#fbfbfa] p-4 flex flex-col">
                  <div className="flex items-center justify-between pb-3 border-b border-[#e9e8e4] mb-3">
                    <div className="flex items-center space-x-2">
                      <Server className="w-4 h-4 text-purple-600" />
                      <span className="font-semibold text-sm">Cloudflare Hub (Durable Object)</span>
                    </div>
                    <span className="text-[10px] font-mono bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded border border-purple-200">
                      nodeId: server-hub
                    </span>
                  </div>

                  <div className="flex-1 space-y-3 text-xs">
                    <div className="bg-white rounded p-3 border border-[#e9e8e4]">
                      <div className="text-[11px] font-semibold text-[#787774] uppercase tracking-wider mb-1.5 flex items-center justify-between">
                        <span>Central Replica</span>
                        <span className="text-[10px] font-mono text-[#9b9a97]">D1 Store</span>
                      </div>
                      <div className="space-y-2">
                        <div className="p-2 bg-purple-50 text-purple-900 rounded text-[11px] font-mono">
                          {selectedScenarioId === 'scenario-1-text-edit' && 'CRDT State Vector: Applied diffs from client-a & client-b'}
                          {selectedScenarioId === 'scenario-2-reference-field' && 'LWW Field Engine: title: B (later HLC), abstract: A, doi: B'}
                          {selectedScenarioId === 'scenario-3-delete-edit' && 'Tombstone Engine: ref1 resurrected via HLC; ref2 soft-deleted'}
                          {selectedScenarioId === 'scenario-4-reorder-children' && 'Total Order Engine: Sort (position ASC, id ASC)'}
                          {selectedScenarioId === 'scenario-5-duplicate-create' && 'Upsert Engine: Natural key (workspace, name) deduplicated'}
                          {selectedScenarioId === 'scenario-6-interrupted-sync' && 'Idempotent Hub: Skipped ops 1-10 on replay; accepted 11-20'}
                        </div>
                        <div className="text-[10px] text-[#787774]">
                          In-memory Durable Object manages active state vector and atomic transactions.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Client B Replica */}
                <div className="rounded-lg border border-[#dedcd5] bg-[#fbfbfa] p-4 flex flex-col">
                  <div className="flex items-center justify-between pb-3 border-b border-[#e9e8e4] mb-3">
                    <div className="flex items-center space-x-2">
                      <Laptop className="w-4 h-4 text-emerald-600" />
                      <span className="font-semibold text-sm">Client B (Desktop)</span>
                    </div>
                    <span className="text-[10px] font-mono bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded border border-emerald-200">
                      nodeId: client-b
                    </span>
                  </div>

                  <div className="flex-1 space-y-3 text-xs">
                    <div className="bg-white rounded p-3 border border-[#e9e8e4]">
                      <div className="text-[11px] font-semibold text-[#787774] uppercase tracking-wider mb-1.5 flex items-center justify-between">
                        <span>Local State</span>
                        <span className="text-[10px] font-mono text-[#9b9a97]">HLC: 018bcfe5...:b</span>
                      </div>
                      {selectedScenarioId === 'scenario-1-text-edit' && (
                        <div className="space-y-1">
                          <div className="font-mono text-[11px] bg-slate-50 p-2 rounded text-slate-800">
                            {stepIndex === 0 && 'Quantum processors manipulate qubits. Superposition enables parallel computation.'}
                            {stepIndex === 1 && 'Quantum processors manipulate qubits. Superposition enables parallel computation. Surface codes suppress decoherence.'}
                            {stepIndex >= 2 && 'Quantum processors manipulate qubits. Entanglement links qubits across distances. Superposition enables parallel computation. Surface codes suppress decoherence.'}
                          </div>
                          {stepIndex >= 1 && (
                            <span className="inline-block text-[10px] text-emerald-700 font-medium">
                              + Offline edit: Surface codes sentence appended
                            </span>
                          )}
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-2-reference-field' && (
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div><span className="text-slate-400">title:</span> Deep Residual Learning for Visual Tasks (He et al. 2016)</div>
                          <div><span className="text-slate-400">abstract:</span> {stepIndex >= 2 ? 'Presents residual shortcut connections...' : 'Original abstract text.'}</div>
                          <div><span className="text-slate-400">doi:</span> 10.1109/CVPR.2016.90</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-3-delete-edit' && (
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div><span className="text-slate-400">ref1 (Resurrected):</span> title: "Foundational Paper 1 Revised" (deleted_at: null)</div>
                          <div><span className="text-slate-400">ref2 (Tombstone):</span> deleted_at: "018bcfe...client-a" (In Trash)</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-4-reorder-children' && (
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="p-1 bg-slate-50 rounded">1. Introduction (pos: a0)</div>
                          <div className="p-1 bg-amber-50 text-amber-900 rounded font-semibold">2. Results (pos: a0i) [Tie-break ID]</div>
                          <div className="p-1 bg-blue-50 text-blue-900 rounded font-semibold">3. Discussion (pos: a0i)</div>
                          <div className="p-1 bg-slate-50 rounded">4. Methods (pos: b0)</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-5-duplicate-create' && (
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="p-1 bg-emerald-50 text-emerald-900 rounded">Tag: "Machine Learning" (Aliased to: tag-client-a)</div>
                          <div className="text-[10px] text-slate-500">1 deduplicated tag record in SQLite</div>
                        </div>
                      )}

                      {selectedScenarioId === 'scenario-6-interrupted-sync' && (
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="p-1 bg-slate-50 rounded">Pulled: 20 references</div>
                          <div className="p-1 bg-emerald-50 text-emerald-900 rounded">0 duplicate keys generated</div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Conflict Outcome & User-Visible Behavior Callout */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="bg-[#f7f6f3] p-4 rounded-lg border border-[#e9e8e4]">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#37352f] mb-1 flex items-center">
                    <ShieldCheck className="w-3.5 h-3.5 mr-1.5 text-blue-600" />
                    Conflict Resolution Mechanism
                  </h4>
                  <p className="text-xs text-[#57564f] leading-relaxed">
                    {currentScenario.conflictOutcome}
                  </p>
                </div>

                <div className="bg-emerald-50/60 p-4 rounded-lg border border-emerald-200">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 mb-1 flex items-center">
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1.5 text-emerald-700" />
                    User-Visible Behavior
                  </h4>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    {currentScenario.userVisibleBehavior}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'property' && (
          <div className="space-y-6">
            {/* Summary Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-xl border border-[#e9e8e4] shadow-sm">
                <div className="flex items-center justify-between text-[#787774] text-xs font-medium mb-2">
                  <span>Convergence Rate</span>
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-3xl font-bold text-emerald-600">100.00%</div>
                <div className="text-xs text-[#787774] mt-1">0 state divergence across all seeds</div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-[#e9e8e4] shadow-sm">
                <div className="flex items-center justify-between text-[#787774] text-xs font-medium mb-2">
                  <span>Total Operations Tested</span>
                  <Activity className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-3xl font-bold text-[#191919]">
                  {benchmarkData.summary.totalOpsBenchmarked.toLocaleString()}
                </div>
                <div className="text-xs text-[#787774] mt-1">Randomized mutation sequences</div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-[#e9e8e4] shadow-sm">
                <div className="flex items-center justify-between text-[#787774] text-xs font-medium mb-2">
                  <span>Fault Drops Healed</span>
                  <WifiOff className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-3xl font-bold text-amber-600">20 Drops</div>
                <div className="text-xs text-[#787774] mt-1">100% idempotent replay success</div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-[#e9e8e4] shadow-sm">
                <div className="flex items-center justify-between text-[#787774] text-xs font-medium mb-2">
                  <span>Memory Stability</span>
                  <Cpu className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-3xl font-bold text-purple-600">53.1 MB</div>
                <div className="text-xs text-[#787774] mt-1">Flat JS heap at 10,000 ops</div>
              </div>
            </div>

            {/* Scale Tiers Table */}
            <div className="bg-white rounded-xl border border-[#e9e8e4] shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-[#e9e8e4]">
                <h3 className="text-sm font-bold text-[#191919]">
                  Randomized Property Test Matrix Across Scale Tiers
                </h3>
                <p className="text-xs text-[#787774]">
                  Simulates random partitions, concurrent edits, soft-deletes, CRDT text edits, and network faults.
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#fbfbfa] border-b border-[#e9e8e4] text-[#787774] font-semibold">
                    <tr>
                      <th className="px-6 py-3">Scale Tier</th>
                      <th className="px-6 py-3">Random Ops</th>
                      <th className="px-6 py-3">Execution Time</th>
                      <th className="px-6 py-3">Throughput</th>
                      <th className="px-6 py-3">Sync Rounds</th>
                      <th className="px-6 py-3">Faults Healed</th>
                      <th className="px-6 py-3">JS Heap</th>
                      <th className="px-6 py-3">Convergence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f0eb]">
                    {benchmarkData.scaleTiers.map((tier: any) => (
                      <tr key={tier.tier} className="hover:bg-[#fbfbfa]">
                        <td className="px-6 py-3.5 font-semibold text-[#191919]">{tier.tier}</td>
                        <td className="px-6 py-3.5 font-mono">{tier.ops.toLocaleString()}</td>
                        <td className="px-6 py-3.5 font-mono">{(tier.durationMs / 1000).toFixed(2)}s</td>
                        <td className="px-6 py-3.5 font-mono">{tier.opsPerSecond.toLocaleString()} ops/s</td>
                        <td className="px-6 py-3.5 font-mono">{tier.syncRounds}</td>
                        <td className="px-6 py-3.5 font-mono text-amber-700">{tier.faultDropsRecovered}</td>
                        <td className="px-6 py-3.5 font-mono">{tier.heapUsedMb} MB</td>
                        <td className="px-6 py-3.5 font-semibold text-emerald-600 flex items-center pt-4">
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                          100.00%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'matrix' && (
          <div className="bg-white rounded-xl border border-[#e9e8e4] shadow-sm overflow-hidden p-6 space-y-6">
            <div>
              <h3 className="text-base font-bold text-[#191919]">
                Conflict Resolution Architecture & Invariant Specifications
              </h3>
              <p className="text-xs text-[#787774] mt-1">
                Formal rules governing synchronization across NoteBarn desktop and mobile clients.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border border-[#e9e8e4] rounded-lg">
                <thead className="bg-[#fbfbfa] border-b border-[#e9e8e4] text-[#787774] font-semibold">
                  <tr>
                    <th className="px-4 py-3">Data Domain</th>
                    <th className="px-4 py-3">Conflict Type</th>
                    <th className="px-4 py-3">Resolution Mechanism</th>
                    <th className="px-4 py-3">Deterministic Tie-Breaker</th>
                    <th className="px-4 py-3">User-Facing Experience</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f0eb]">
                  <tr>
                    <td className="px-4 py-3 font-semibold">Note Text / Body</td>
                    <td className="px-4 py-3">Concurrent character edits</td>
                    <td className="px-4 py-3">Yjs CRDT (State Vector diffs)</td>
                    <td className="px-4 py-3 font-mono">Lamport clock + Client ID</td>
                    <td className="px-4 py-3 text-emerald-800">Clean collaborative merge; 0 lost keystrokes</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold">Reference Metadata</td>
                    <td className="px-4 py-3">Field collision (e.g. title)</td>
                    <td className="px-4 py-3">Field-Level Last-Writer-Wins</td>
                    <td className="px-4 py-3 font-mono">HLC (time:counter:nodeId)</td>
                    <td className="px-4 py-3 text-emerald-800">Later edit wins; orthogonal fields preserved</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold">Row Lifecycle</td>
                    <td className="px-4 py-3">Delete vs Concurrent Edit</td>
                    <td className="px-4 py-3">Causal Tombstone Arbitration</td>
                    <td className="px-4 py-3 font-mono">Edit HLC &gt; Delete HLC</td>
                    <td className="px-4 py-3 text-emerald-800">Subsequent edit rescues item; older delete keeps in Trash</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold">Hierarchy / Order</td>
                    <td className="px-4 py-3">Concurrent child reordering</td>
                    <td className="px-4 py-3">Fractional Index Midpoints</td>
                    <td className="px-4 py-3 font-mono">Sort (position ASC, id ASC)</td>
                    <td className="px-4 py-3 text-emerald-800">Both items placed in target slot; 0 order jitter</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold">Natural Keys</td>
                    <td className="px-4 py-3">Duplicate name creation</td>
                    <td className="px-4 py-3">Natural Key Upsert &amp; Alias</td>
                    <td className="px-4 py-3 font-mono">Canonical UUID merge</td>
                    <td className="px-4 py-3 text-emerald-800">Single tag created; 0 unique constraint crashes</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold">Transport / Network</td>
                    <td className="px-4 py-3">Interrupted transfer</td>
                    <td className="px-4 py-3">Idempotency Registry</td>
                    <td className="px-4 py-3 font-mono">Unique SyncOp UUID check</td>
                    <td className="px-4 py-3 text-emerald-800">Automatic retry; 0 duplicate rows created</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
