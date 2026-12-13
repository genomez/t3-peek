import { useEffect, useRef, type PointerEvent } from "react";
import { GripHorizontal, GripVertical } from "lucide-react";
import { dragOverlay } from "@/lib/tauri";
import { cn } from "@/lib/utils";

interface ActiveDrag {
  pointerId: number;
  pending: Promise<boolean>;
  moving: boolean;
  ending: boolean;
}

async function sendDrag(action: Parameters<typeof dragOverlay>[0]): Promise<boolean> {
  try {
    await dragOverlay(action);
    return true;
  } catch (error) {
    console.warn("Could not move the HUD", error);
    return false;
  }
}

export function OverlayDragHandle({
  horizontal,
  disabled,
}: {
  horizontal: boolean;
  disabled: boolean;
}) {
  const active = useRef<ActiveDrag | null>(null);

  useEffect(() => () => {
    const drag = active.current;
    if (drag && !drag.ending) {
      void drag.pending.then(() => sendDrag("cancel"));
    }
  }, []);

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || active.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = {
      pointerId: event.pointerId,
      pending: sendDrag("start"),
      moving: false,
      ending: false,
    };
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const drag = active.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.moving || drag.ending) return;
    // Coalesce pointer events while the native window is catching up.
    drag.moving = true;
    drag.pending = drag.pending
      .then((ready) => ready && sendDrag("move"))
      .finally(() => { drag.moving = false; });
  };

  const end = (event: PointerEvent<HTMLDivElement>, action: "finish" | "cancel") => {
    const drag = active.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.ending) return;
    drag.ending = true;
    void drag.pending
      .then((ready) => sendDrag(ready ? action : "cancel"))
      .then((saved) => {
        if (!saved) return sendDrag("cancel");
      })
      .finally(() => { active.current = null; });
  };

  const Grip = horizontal ? GripVertical : GripHorizontal;
  return (
    <div
      className={cn(
        "grid shrink-0 touch-none place-items-center opacity-45",
        horizontal ? "w-4" : "h-4",
        disabled ? "opacity-25" : "cursor-grab hover:opacity-90 active:cursor-grabbing",
      )}
      title="Drag to move the HUD"
      aria-hidden="true"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(event) => end(event, "finish")}
      onPointerCancel={(event) => end(event, "cancel")}
      onLostPointerCapture={(event) => end(event, "cancel")}
    >
      <Grip size={12} />
    </div>
  );
}
