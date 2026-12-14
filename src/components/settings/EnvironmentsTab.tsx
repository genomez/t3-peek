import React, { useState } from "react";
import { Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { LimitRing } from "@/components/overlay/MicroGauges";
import { SettingRow, SettingsGroup, ToggleSwitch } from "@/components/ui/Controls";
import { discoverLinkedEnvironmentsIpc, testRemoteVmIpc } from "@/lib/tauri";
import type { RemoteTestResult, RemoteVmConfig } from "@/lib/types";
import {
  cn,
  formatProviderRateLimit,
  formatQuotaPercent,
  formatQuotaWindow,
  formatResetCountdown,
  providerQuotaPercent,
} from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const EnvironmentsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const quotaMode = settings.providerQuotaMode;
  const snapshot = useMonitorStore((s) => s.snapshot);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [dataDirDraft, setDataDirDraft] = useState(settings.t3DataDirOverride ?? "");
  const [discovering, setDiscovering] = useState(false);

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
    <div className="space-y-7">
      {/* Local T3 Code */}
      <SettingsGroup
        title="Local T3 Code"
        action={
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#a1a1aa]">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: snapshot.serverOnline ? "#22c55e" : "#52525b" }}
            />
            {snapshot.serverOnline ? "Online" : "Offline"}
          </span>
        }
      >
        <div className="px-5 py-3.5">
          <div className="text-[13.5px] font-medium text-[#f4f4f5]">Database path</div>
          <div className="font-mono-num text-[11.5px] text-[#71717a] mt-1 truncate">
            {snapshot.dataDir || "~/.t3/userdata"}
          </div>
        </div>

        <div className="px-5 py-3.5 flex items-center gap-2.5">
          <input
            type="text"
            value={dataDirDraft}
            onChange={(e) => setDataDirDraft(e.target.value)}
            placeholder="Custom T3CODE_HOME path (blank for auto-detect)"
            className="flex-1 rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-3 py-1.5 text-[12px] text-[#f4f4f5] placeholder:text-[#52525b] focus:outline-none focus:border-white/25"
          />
          <button
            type="button"
            onClick={handleSaveDataDir}
            className="pressable rounded-lg border border-[rgba(255,255,255,0.10)] bg-[#1d1d21] hover:bg-[#27272a] px-3 py-1.5 text-[12px] font-medium text-[#f4f4f5] cursor-pointer"
          >
            Apply
          </button>
        </div>
      </SettingsGroup>

      {/* Configured T3 Code Providers & Rolling Limits */}
      {snapshot.providerLimits && snapshot.providerLimits.length > 0 && (
        <SettingsGroup
          title="Configured providers"
          action={
            <span className="text-[11.5px] text-[#a1a1aa]">
              {quotaMode === "remaining" ? "Quota remaining" : "Quota used"}
            </span>
          }
        >
          {snapshot.providerLimits.map((prov) => {
            const poolName = prov.windows.find((w) => w.pool)?.pool;
            const resetSummary = prov.windows
              .map((w) => {
                const cd = formatResetCountdown(w.resetsAt);
                return cd ? `${w.label} resets in ${cd}` : null;
              })
              .filter(Boolean)
              .join(" · ");
            const rateLimit = formatProviderRateLimit(prov.rateLimitResetsAt);
            const subtitle = rateLimit ?? (resetSummary
              ? poolName
                ? `${poolName} · ${resetSummary}`
                : resetSummary
              : !prov.windows.some((w) => w.isExact)
                ? prov.windows[0]?.detail ?? "No live limit data yet"
                : poolName
                  ? `${poolName} · Individual quota`
                  : "Individual provider quota");
            const shared = prov.sharedWindows ?? [];
            const sharedPoolName =
              shared.find((w) => w.pool)?.pool ?? "Shared pool";

            return (
              <div key={prov.id} className="px-5 py-3.5 space-y-2">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: prov.quotaReached ? "#ef4444" : prov.accentColor,
                        }}
                      />
                      <span className="text-[13.5px] font-medium text-[#f4f4f5] truncate">
                        {prov.label}
                      </span>
                      <span className="font-mono-num text-[11px] text-[#71717a]">
                        {prov.shortLabel}
                      </span>
                    </div>
                    <div className="text-[12px] text-[#71717a] mt-1 truncate">
                      {subtitle}
                    </div>
                  </div>

                  <div className="flex items-center flex-wrap justify-end gap-x-3.5 gap-y-1.5 max-w-[300px] shrink-0">
                    {prov.windows.map((win) => {
                      const percent = providerQuotaPercent(win, quotaMode);
                      const used = win.usedPercent;
                      const ringColor = !win.isExact
                        ? "rgba(255,255,255,0.12)"
                        : used >= 90
                          ? "#ef4444"
                          : used >= 70
                            ? "#eab308"
                            : prov.accentColor;
                      return (
                        <div
                          key={win.id}
                          title={formatQuotaWindow(win, quotaMode)}
                          className="flex min-w-0 max-w-full items-center gap-1.5"
                        >
                          <LimitRing
                            percent={percent ?? 0}
                            exhausted={win.isExact && used >= 100}
                            size={16}
                            strokeColor={ringColor}
                            trackColor="rgba(255,255,255,0.12)"
                          />
                          <span className="font-mono-num truncate text-[11.5px] text-[#a1a1aa]">
                            {win.label}
                          </span>
                          <span className="font-mono-num shrink-0 text-[12px] font-medium text-[#f4f4f5]">
                            {formatQuotaPercent(percent)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {shared.length > 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-[#141417] border border-[rgba(255,255,255,0.05)] px-3 py-1.5 text-[11.5px]">
                    <span className="text-[#a1a1aa] truncate">{sharedPoolName}</span>
                    <div className="font-mono-num flex min-w-0 flex-wrap justify-end gap-x-3 gap-y-1">
                      {shared.map((sw) => {
                        const percent = providerQuotaPercent(sw, quotaMode);
                        const used = sw.isExact ? sw.usedPercent : 0;
                        return (
                          <span
                            key={sw.id}
                            title={formatQuotaWindow(sw, quotaMode)}
                            className={cn(
                              used >= 90
                                ? "text-[#ef4444]"
                                : used >= 70
                                  ? "text-[#facc15]"
                                  : "text-[#d4d4d8]",
                            )}
                          >
                            <span className="text-[#71717a]">{sw.label}</span>{" "}
                            {formatQuotaPercent(percent)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </SettingsGroup>
      )}

      {/* Linked T3 Environments */}
      <SettingsGroup
        title="Linked environments"
        action={
          <button
            type="button"
            onClick={() => void handleDiscover()}
            disabled={discovering}
            className="pressable inline-flex items-center gap-1.5 text-[11.5px] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn("w-3 h-3", discovering && "animate-spin")} strokeWidth={1.6} />
            Refresh
          </button>
        }
      >
        <SettingRow
          label="Track linked peers"
          control={
            <ToggleSwitch
              checked={settings.includeLinkedEnvironments}
              onCheckedChange={(v) => void updateSettings({ includeLinkedEnvironments: v })}
              ariaLabel="Toggle linked environments tracking"
            />
          }
        />
        <SettingRow
          label="Discover peers over SSH"
          hint="When enabled, T3 Peek attempts SSH logins to hosts in ~/.ssh/config to match linked peers. Each host must already have a trusted host key."
          control={
            <ToggleSwitch
              checked={settings.discoverLinkedPeersOverSsh}
              onCheckedChange={(v) => void updateSettings({ discoverLinkedPeersOverSsh: v })}
              disabled={!settings.includeLinkedEnvironments}
              ariaLabel="Discover peers over SSH"
            />
          }
        />

        {linkedPeers.length > 0 ? (
          linkedPeers.map((env) => (
            <div
              key={env.id}
              className="px-5 py-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[#f4f4f5] truncate">
                  {env.label}
                </div>
                {env.url && (
                  <div className="font-mono-num text-[11.5px] text-[#71717a] truncate mt-0.5">
                    {env.url}
                  </div>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#a1a1aa] shrink-0">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      env.status === "reachable" || env.status === "online"
                        ? "#22c55e"
                        : "#ef4444",
                  }}
                />
                {env.status}
              </span>
            </div>
          ))
        ) : (
          <div className="px-5 py-3 text-[12px] text-[#71717a]">None linked</div>
        )}
      </SettingsGroup>

      {/* Cloud VM SSH Monitors */}
      <SettingsGroup
        title="Cloud VMs (SSH)"
        action={
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="pressable inline-flex items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-[#f4f4f5] hover:opacity-80 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.7} />
            Add VM
          </button>
        }
      >
        {showAddForm && (
          <form onSubmit={handleAddVm} className="p-4 space-y-3 bg-[#131316]">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] text-[#a1a1aa] mb-1">Label</label>
                <input
                  type="text"
                  required
                  value={vmLabel}
                  onChange={(e) => setVmLabel(e.target.value)}
                  placeholder="OCI Cloud VM"
                  className="w-full rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-2.5 py-1.5 text-[12.5px] text-[#f4f4f5] focus:outline-none focus:border-white/25"
                />
              </div>
              <div>
                <label className="block text-[11.5px] text-[#a1a1aa] mb-1">SSH host</label>
                <input
                  type="text"
                  required
                  value={sshTarget}
                  onChange={(e) => setSshTarget(e.target.value)}
                  placeholder="ubuntu@129.150.x.x"
                  className="w-full rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-2.5 py-1.5 text-[12.5px] font-mono-num text-[#f4f4f5] focus:outline-none focus:border-white/25"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11.5px] text-[#a1a1aa] mb-1">Port</label>
                <input
                  type="number"
                  value={sshPort}
                  onChange={(e) => setSshPort(e.target.value)}
                  className="w-full rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-2.5 py-1.5 text-[12.5px] font-mono-num text-[#f4f4f5] focus:outline-none focus:border-white/25"
                />
              </div>
              <div>
                <label className="block text-[11.5px] text-[#a1a1aa] mb-1">Poll (sec)</label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={pollSec}
                  onChange={(e) => setPollSec(e.target.value)}
                  className="w-full rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-2.5 py-1.5 text-[12.5px] font-mono-num text-[#f4f4f5] focus:outline-none focus:border-white/25"
                />
              </div>
              <div>
                <label className="block text-[11.5px] text-[#a1a1aa] mb-1">Remote data dir</label>
                <input
                  type="text"
                  value={remoteT3Dir}
                  onChange={(e) => setRemoteT3Dir(e.target.value)}
                  className="w-full rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-2.5 py-1.5 text-[12.5px] font-mono-num text-[#f4f4f5] focus:outline-none focus:border-white/25"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11.5px] text-[#a1a1aa] mb-1">
                Private key path (optional)
              </label>
              <input
                type="text"
                value={sshKeyPath}
                onChange={(e) => setSshKeyPath(e.target.value)}
                placeholder="Uses default ~/.ssh config when blank"
                className="w-full rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#101012] px-2.5 py-1.5 text-[12.5px] font-mono-num text-[#f4f4f5] placeholder:text-[#52525b] focus:outline-none focus:border-white/25"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="pressable rounded-lg px-3 py-1.5 text-[12px] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="pressable rounded-lg bg-[#f4f4f5] hover:bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#101012] cursor-pointer"
              >
                Save VM
              </button>
            </div>
          </form>
        )}

        {settings.remoteVms.length === 0 && !showAddForm ? (
          <div className="px-5 py-3.5 text-[12.5px] text-[#71717a]">No SSH hosts configured</div>
        ) : (
          settings.remoteVms.map((vm) => {
            const liveEnv = snapshot.environments.find((e) => e.id === vm.id);
            const result = testResults[vm.id];
            return (
              <div key={vm.id} className="px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-1.5 w-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            liveEnv?.status === "online"
                              ? "#22c55e"
                              : liveEnv?.status === "error"
                                ? "#ef4444"
                                : "#52525b",
                        }}
                      />
                      <span className="text-[13px] font-medium text-[#f4f4f5] truncate">
                        {vm.label}
                      </span>
                    </div>
                    <div className="font-mono-num text-[11.5px] text-[#71717a] mt-0.5 truncate">
                      {vm.sshTarget}:{vm.sshPort} · every {vm.pollIntervalSec}s
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTestVm(vm)}
                      disabled={testingId === vm.id}
                      className="pressable inline-flex items-center gap-1 rounded-md border border-[rgba(255,255,255,0.10)] bg-[#1d1d21] hover:bg-[#27272a] px-2.5 py-1 text-[11.5px] font-medium text-[#d4d4d8] cursor-pointer disabled:opacity-50"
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
                      className="pressable rounded-md p-1 text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                  </div>
                </div>

                {result && (
                  <div className="flex items-center justify-between text-[11.5px] text-[#a1a1aa]">
                    <span className="truncate">{result.message}</span>
                    <span className="font-mono-num text-[#71717a] shrink-0 ml-2">
                      {result.latencyMs}ms
                    </span>
                  </div>
                )}

                {liveEnv?.lastError && !result && (
                  <div className="text-[11.5px] text-red-400/90 font-mono-num truncate">
                    {liveEnv.lastError}
                  </div>
                )}
              </div>
            );
          })
        )}
      </SettingsGroup>
    </div>
  );
};
