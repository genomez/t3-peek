import { useEffect, useRef, useState, type PointerEvent } from "react";
import { GripHorizontal, GripVertical } from "lucide-react";
import { dragOverlay } from "@/lib/tauri";
import { cn } from "@/lib/utils";

interface ActiveDrag {
  pointerId: number;
  pending: Promise<boolean>;
  moving: boolean;
  needsMove: boolean;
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
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    // Release a native drag if the webview reloaded before the old grip could cancel it.
    void sendDrag("cancel");
    return () => {
      const drag = active.current;
      if (drag && !drag.ending) {
        drag.ending = true;
        void drag.pending.then(() => sendDrag("cancel"));
      }
    };
  }, []);

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || active.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = {
      pointerId: event.pointerId,
      pending: sendDrag("start"),
      moving: false,
      needsMove: false,
      ending: false,
    };
    setDragging(true);
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const drag = active.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.ending) return;
    drag.needsMove = true;
    if (drag.moving) return;
    drag.moving = true;
    drag.pending = drag.pending
      .then(async (ready) => {
        // Read the latest cursor position again if it moved while a command was in flight.
        while (ready && drag.needsMove && !drag.ending) {
          drag.needsMove = false;
          ready = await sendDrag("move");
        }
        return ready;
      })
      .finally(() => { drag.moving = false; });
  };

  const end = (event: PointerEvent<HTMLDivElement>, action: "finish" | "cancel") => {
    const drag = active.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.ending) return;
    drag.ending = true;
    setDragging(false);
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
        "grid shrink-0 touch-none place-items-center opacity-0 transition-opacity duration-150 motion-reduce:transition-none",
        horizontal ? "w-5" : "h-5",
        !disabled && "peer/drag-grip",
        !disabled && (dragging ? "cursor-grabbing opacity-90" : "cursor-grab hover:opacity-90"),
      )}
      data-dragging={dragging || undefined}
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
