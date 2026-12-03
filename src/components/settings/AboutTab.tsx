import React, { useState } from "react";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { Download, Loader2, RotateCcw } from "lucide-react";
import { SectionCard } from "@/components/ui/Controls";
import { isTauriRuntime } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const AboutTab: React.FC = () => {
  const appVersion = useMonitorStore((s) => s.appVersion);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const resetSettings = useMonitorStore((s) => s.resetSettings);

  const [updateState, setUpdateState] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const handleCheckUpdates = async () => {
    if (!isTauriRuntime()) {
      setUpdateState("Updater is only active in installed desktop builds.");
      return;
    }
    setChecking(true);
    setUpdateState(null);
    try {
      const update = await check();
      if (!update) {
        setUpdateState(`You are up to date (v${appVersion}).`);
        return;
      }
      setUpdateState(`Downloading v${update.version}…`);
      await update.downloadAndInstall();
      setUpdateState("Update installed. Restarting…");
      await relaunch();
    } catch (err) {
      setUpdateState(
        `Update check unavailable (${err instanceof Error ? err.message : String(err)}).`,
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionCard
        title="T3 Hearth"
        description="A cozy, minimal desktop HUD and taskbar companion for T3 Code."
        action={
          <span className="font-mono-num rounded-full border border-[rgba(255,248,238,0.12)] bg-white/[0.04] px-2.5 py-0.5 text-[11.5px] text-[#e7e2d8]">
            v{appVersion}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2.5 text-[12px]">
          <div className="rounded-xl border border-[rgba(255,248,238,0.07)] bg-[#0e0e11] px-3 py-2.5">
            <div className="text-[11px] text-[#8d8980]">T3 Code Server</div>
            <div className="font-mono-num mt-1 text-[#f5f2eb]">
              {snapshot.serverVersion ? `v${snapshot.serverVersion}` : "Not detected"}
            </div>
          </div>
          <div className="rounded-xl border border-[rgba(255,248,238,0.07)] bg-[#0e0e11] px-3 py-2.5">
            <div className="text-[11px] text-[#8d8980]">License</div>
            <div className="mt-1 text-[#f5f2eb]">MIT Open Source</div>
          </div>
        </div>

        <p className="text-[12px] leading-relaxed text-[#9b978f]">
          Crafted clean-room with Tauri v2, Rust, React, and TypeScript. Designed so you can
          keep an eye on your T3 Code agents without breaking focus — inspired by the frosted
          pill restraint of Cleanmeter.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => void handleCheckUpdates()}
            disabled={checking}
            className="pressable inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 hover:bg-emerald-500/25 px-3 py-1.5 text-[12px] font-medium text-emerald-300 cursor-pointer disabled:opacity-50"
          >
            {checking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Check for Updates
          </button>

          <button
            type="button"
            onClick={() => void resetSettings()}
            className="pressable inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-white/75 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset All Settings
          </button>
        </div>

        {updateState && (
          <div className="rounded-xl border border-white/[0.08] bg-[#0c0e12] px-3 py-2 text-[12px] text-white/75">
            {updateState}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
