import { GripHorizontal, GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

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
