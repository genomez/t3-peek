import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { GripHorizontal, GripVertical } from "lucide-react";
import { dragOverlay } from "@/lib/tauri";
import { cn } from "@/lib/utils";

interface ActiveDrag {
  pointerId: number;
  startX: number;
  startY: number;
  thresholdPx: number;
  started: boolean;
  captureEl: HTMLElement | null;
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

export function useOverlayDrag({
  disabled,
  onDragStart,
}: {
  disabled: boolean;
  onDragStart?: () => void;
}) {
  const active = useRef<ActiveDrag | null>(null);
  const suppressNextClick = useRef(false);
  const suppressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dragging, setDragging] = useState(false);

  const armClickSuppression = useCallback(() => {
    suppressNextClick.current = true;
    if (suppressTimer.current) clearTimeout(suppressTimer.current);
    suppressTimer.current = setTimeout(() => {
      suppressNextClick.current = false;
      suppressTimer.current = null;
    }, 80);
  }, []);

  useEffect(() => {
    // Release a native drag if the webview reloaded before the old grip could cancel it.
    void sendDrag("cancel");
    return () => {
      if (suppressTimer.current) clearTimeout(suppressTimer.current);
      const drag = active.current;
      if (drag && !drag.ending) {
        drag.ending = true;
        if (drag.started) {
          void drag.pending.then(() => sendDrag("cancel"));
        }
      }
    };
  }, []);

  const beginNativeDrag = useCallback(
    (drag: ActiveDrag) => {
      if (drag.started || drag.ending) return;
      drag.started = true;
      onDragStart?.();
      try {
        drag.captureEl?.setPointerCapture(drag.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable on this platform/event.
      }
      drag.pending = sendDrag("start");
      setDragging(true);
    },
    [onDragStart],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>, thresholdPx = 0) => {
      if (disabled || event.button !== 0 || active.current) return;
      if (thresholdPx === 0) {
        event.preventDefault();
      }
      const drag: ActiveDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        thresholdPx,
        started: false,
        captureEl: event.currentTarget,
        pending: Promise.resolve(true),
        moving: false,
        needsMove: false,
        ending: false,
      };
      active.current = drag;
      if (thresholdPx === 0) {
        beginNativeDrag(drag);
      }
    },
    [disabled, beginNativeDrag],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const drag = active.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.ending) return;

      if (!drag.started) {
        const dist = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
        if (dist < drag.thresholdPx) return;
        beginNativeDrag(drag);
      }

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
        .finally(() => {
          drag.moving = false;
        });
    },
    [beginNativeDrag],
  );

  const end = useCallback(
    (event: PointerEvent<HTMLElement>, action: "finish" | "cancel") => {
      const drag = active.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.ending) return;
      drag.ending = true;
      if (!drag.started) {
        active.current = null;
        return;
      }
      armClickSuppression();
      setDragging(false);
      void drag.pending
        .then((ready) => sendDrag(ready ? action : "cancel"))
        .then((saved) => {
          if (!saved) return sendDrag("cancel");
        })
        .finally(() => {
          active.current = null;
        });
    },
    [armClickSuppression],
  );

  const onClickCapture = useCallback((event: React.MouseEvent<HTMLElement>) => {
    if (!suppressNextClick.current) return;
    suppressNextClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  return {
    dragging,
    onPointerDown,
    onPointerMove,
    onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, "finish"),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, "cancel"),
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => end(event, "cancel"),
    onClickCapture,
  };
}

export function OverlayDragHandle({
  horizontal,
  disabled,
  dragging,
}: {
  horizontal: boolean;
  disabled: boolean;
  dragging: boolean;
}) {
  const Grip = horizontal ? GripVertical : GripHorizontal;
  return (
    <div
      data-drag-grip="true"
      className={cn(
        "grid shrink-0 touch-none place-items-center opacity-0 transition-opacity duration-150 motion-reduce:transition-none",
        horizontal ? "w-5" : "h-5",
        !disabled &&
          (dragging
            ? "cursor-grabbing opacity-95"
            : "cursor-grab group-hover/hud:opacity-65 hover:!opacity-95"),
      )}
      data-dragging={dragging || undefined}
      title="Drag to move the HUD"
      aria-hidden="true"
    >
      <Grip size={12} />
    </div>
  );
}
