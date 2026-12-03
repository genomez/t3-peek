import React, { useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  XCircle,
} from "lucide-react";
import { SectionCard, SettingRow, ToggleSwitch } from "@/components/ui/Controls";
import { discoverLinkedEnvironmentsIpc, testRemoteVmIpc } from "@/lib/tauri";
import type { RemoteTestResult, RemoteVmConfig } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const EnvironmentsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [dataDirDraft, setDataDirDraft] = useState(settings.t3DataDirOverride ?? "");
  const [discovering, setDiscovering] = useState(false);

  // Add Cloud VM form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [vmLabel, setVmLabel] = useState("OCI Cloud VM");
  const [sshTarget, setSshTarget] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshKeyPath, setSshKeyPath] = useState("");
  const [remoteT3Dir, setRemoteT3Dir] = useState("~/.t3/userdata");
  const [pollSec, setPollSec] = useState("5");

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, RemoteTestResult>>({});

  const linkedPeers = snapshot.environments.filter((e) => e.kind === "linked_peer");

  const handleSaveDataDir = () => {
    const trimmed = dataDirDraft.trim();
    void updateSettings({ t3DataDirOverride: trimmed.length > 0 ? trimmed : null });
  };

  const handleAddVm = (e: React.FormEvent) => {
    e.preventDefault();
    const target = sshTarget.trim();
    if (!target) return;

    const newVm: RemoteVmConfig = {
      id: `vm-${Date.now()}`,
      label: vmLabel.trim() || target,
      sshTarget: target,
      sshPort: Math.max(1, Math.min(65535, Number(sshPort) || 22)),
      sshKeyPath: sshKeyPath.trim() || null,
      remoteT3DataDir: remoteT3Dir.trim() || "~/.t3/userdata",
      enabled: true,
      pollIntervalSec: Math.max(3, Math.min(60, Number(pollSec) || 5)),
    };

    void updateSettings({ remoteVms: [...settings.remoteVms, newVm] });
    setSshTarget("");
    setSshKeyPath("");
    setShowAddForm(false);
  };

  const handleToggleVm = (id: string, enabled: boolean) => {
    const next = settings.remoteVms.map((v) => (v.id === id ? { ...v, enabled } : v));
    void updateSettings({ remoteVms: next });
  };

  const handleRemoveVm = (id: string) => {
    const next = settings.remoteVms.filter((v) => v.id !== id);
    void updateSettings({ remoteVms: next });
  };

  const handleTestVm = async (vm: RemoteVmConfig) => {
    setTestingId(vm.id);
    try {
      const res = await testRemoteVmIpc(vm);
      setTestResults((prev) => ({ ...prev, [vm.id]: res }));
    } finally {
      setTestingId(null);
    }
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      await discoverLinkedEnvironmentsIpc();
    } finally {
      setDiscovering(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Local T3 Code Source */}
      <SectionCard
        title="Local T3 Code"
        description="Read-only SQLite WAL watch against your local T3 Code userdata directory."
        action={
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
              snapshot.serverOnline
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-white/[0.07] text-white/55",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                snapshot.serverOnline ? "bg-emerald-400" : "bg-zinc-500",
              )}
            />
            {snapshot.serverOnline ? "Server Online" : "Server Offline"}
          </span>
        }
      >
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-[#0c0d11] px-3 py-2 text-[12px]">
          <Database className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-mono-num text-white/70 truncate">
            {snapshot.dataDir || "~/.t3/userdata"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={dataDirDraft}
            onChange={(e) => setDataDirDraft(e.target.value)}
            placeholder="Optional custom T3CODE_HOME / userdata path (leave blank for auto-detect)"
            className="flex-1 rounded-lg border border-white/[0.09] bg-[#0d0f14] px-3 py-1.5 text-[12px] text-white/90 placeholder:text-white/30 focus:outline-none focus:border-emerald-400/50"
          />
          <button
            type="button"
            onClick={handleSaveDataDir}
            className="pressable rounded-lg border border-white/[0.10] bg-white/[0.06] hover:bg-white/[0.10] px-3 py-1.5 text-[12px] font-medium text-white/90 cursor-pointer"
          >
            Apply
          </button>
        </div>
      </SectionCard>

      {/* Auto-discovered Linked T3 Environments */}
      <SectionCard
        title="Linked T3 Environments"
        description="Automatically detects remote machines linked in T3 Code (e.g. Oracle Cloud OCI connectors)."
        action={
          <button
            type="button"
            onClick={() => void handleDiscover()}
            disabled={discovering}
            className="pressable inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-white/[0.05] hover:bg-white/[0.09] px-2.5 py-1 text-[11.5px] font-medium text-white/80 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn("w-3 h-3", discovering && "animate-spin")} />
            Refresh
          </button>
        }
      >
        <SettingRow
          label="Track Linked Environments"
          hint="Reads peer_environment_links & t3 environment list to show remote reachability."
          control={
            <ToggleSwitch
              checked={settings.includeLinkedEnvironments}
              onCheckedChange={(v) => void updateSettings({ includeLinkedEnvironments: v })}
              ariaLabel="Toggle linked environments tracking"
            />
          }
        />

        {linkedPeers.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            {linkedPeers.map((env) => (
              <div
                key={env.id}
                className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#0d0f14] px-3 py-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Cloud className="w-4 h-4 text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-white/90 truncate">
                      {env.label}
                    </div>
                    {env.url && (
                      <div className="font-mono-num text-[10.5px] text-white/45 truncate">
                        {env.url}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10.5px] font-medium shrink-0",
                    env.status === "reachable" || env.status === "online"
                      ? "bg-sky-500/15 text-sky-300"
                      : "bg-rose-500/15 text-rose-300",
                  )}
                >
                  {env.status}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-white/45">
            No linked peer environments detected yet. Link one inside T3 Code or add a Cloud VM SSH monitor below.
          </p>
        )}
      </SectionCard>

      {/* Cloud VM SSH Monitors (Full live thread polling for OCI / VPS / Tailscale) */}
      <SectionCard
        title="Cloud VM Thread Monitors (SSH)"
        description="Optional live thread, subagent, and approval monitoring for Oracle Cloud (OCI) or any remote VM running T3 Code."
        action={
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="pressable inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-emerald-500/15 border border-emerald-400/35 hover:bg-emerald-500/25 px-2.5 py-1 text-[11.5px] font-medium text-emerald-300 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            Add Cloud VM
          </button>
        }
      >
        {showAddForm && (
          <form
            onSubmit={handleAddVm}
            className="rounded-xl border border-emerald-400/25 bg-[#0c0e13] p-3.5 space-y-3"
          >
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-white/65 mb-1">
                  Display Label
                </label>
                <input
                  type="text"
                  required
                  value={vmLabel}
                  onChange={(e) => setVmLabel(e.target.value)}
                  placeholder="OCI · t3-code-connector"
                  className="w-full rounded-lg border border-white/[0.10] bg-[#13151b] px-2.5 py-1.5 text-[12px] text-white/95 focus:outline-none focus:border-emerald-400/60"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-white/65 mb-1">
                  SSH Target (user@host or SSH alias)
                </label>
                <input
                  type="text"
                  required
                  value={sshTarget}
                  onChange={(e) => setSshTarget(e.target.value)}
                  placeholder="ubuntu@129.150.x.x"
                  className="w-full rounded-lg border border-white/[0.10] bg-[#13151b] px-2.5 py-1.5 text-[12px] font-mono-num text-white/95 focus:outline-none focus:border-emerald-400/60"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-white/65 mb-1">
                  SSH Port
                </label>
                <input
                  type="number"
                  value={sshPort}
                  onChange={(e) => setSshPort(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.10] bg-[#13151b] px-2.5 py-1.5 text-[12px] font-mono-num text-white/95 focus:outline-none focus:border-emerald-400/60"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-white/65 mb-1">
                  Poll Every (sec)
                </label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={pollSec}
                  onChange={(e) => setPollSec(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.10] bg-[#13151b] px-2.5 py-1.5 text-[12px] font-mono-num text-white/95 focus:outline-none focus:border-emerald-400/60"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-white/65 mb-1">
                  Remote T3 Dir
                </label>
                <input
                  type="text"
                  value={remoteT3Dir}
                  onChange={(e) => setRemoteT3Dir(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.10] bg-[#13151b] px-2.5 py-1.5 text-[12px] font-mono-num text-white/95 focus:outline-none focus:border-emerald-400/60"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-white/65 mb-1">
                Private Key Path (optional — uses default ~/.ssh config if blank)
              </label>
              <input
                type="text"
                value={sshKeyPath}
                onChange={(e) => setSshKeyPath(e.target.value)}
                placeholder="C:\Users\Dr.C\.ssh\oci_key"
                className="w-full rounded-lg border border-white/[0.10] bg-[#13151b] px-2.5 py-1.5 text-[12px] font-mono-num text-white/95 focus:outline-none focus:border-emerald-400/60"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="pressable rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="pressable rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3.5 py-1.5 text-[12px] font-semibold text-black cursor-pointer"
              >
                Save Cloud VM
              </button>
            </div>
          </form>
        )}

        {settings.remoteVms.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.10] px-4 py-5 text-center">
            <Server className="w-5 h-5 text-white/30 mx-auto mb-1.5" />
            <p className="text-[12.5px] text-white/60">
              No Cloud VMs configured yet.
            </p>
            <p className="text-[11.5px] text-white/40 mt-0.5">
              Add your Oracle Cloud (OCI) VM via SSH to merge remote threads directly into the HUD and thread drawer.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {settings.remoteVms.map((vm) => {
              const liveEnv = snapshot.environments.find((e) => e.id === vm.id);
              const result = testResults[vm.id];
              return (
                <div
                  key={vm.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0d0f14] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-white/95 truncate">
                          {vm.label}
                        </span>
                        {liveEnv && (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-medium",
                              liveEnv.status === "online"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : liveEnv.status === "error"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-white/[0.07] text-white/55",
                            )}
                          >
                            {liveEnv.status}
                            {liveEnv.workingCount > 0 ? ` · ${liveEnv.workingCount} run` : ""}
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num text-[11px] text-white/45 mt-0.5 truncate">
                        ssh -p {vm.sshPort} {vm.sshTarget} · every {vm.pollIntervalSec}s
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTestVm(vm)}
                        disabled={testingId === vm.id}
                        className="pressable inline-flex items-center gap-1 rounded-lg border border-white/[0.10] bg-white/[0.05] hover:bg-white/[0.10] px-2.5 py-1 text-[11px] font-medium text-white/80 cursor-pointer disabled:opacity-50"
                      >
                        {testingId === vm.id && <Loader2 className="w-3 h-3 animate-spin" />}
                        Test
                      </button>
                      <ToggleSwitch
                        checked={vm.enabled}
                        onCheckedChange={(v) => handleToggleVm(vm.id, v)}
                        ariaLabel={`Toggle ${vm.label}`}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveVm(vm.id)}
                        aria-label={`Remove ${vm.label}`}
                        className="pressable rounded-lg p-1.5 text-white/40 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {result && (
                    <div
                      className={cn(
                        "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]",
                        result.ok
                          ? "bg-emerald-500/10 text-emerald-300"
                          : "bg-rose-500/10 text-rose-300",
                      )}
                    >
                      {result.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate flex-1">{result.message}</span>
                      <span className="font-mono-num text-[10.5px] opacity-75 shrink-0">
                        {result.latencyMs}ms
                      </span>
                    </div>
                  )}

                  {liveEnv?.lastError && !result && (
                    <div className="text-[11px] text-rose-300/80 font-mono-num truncate">
                      {liveEnv.lastError}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
