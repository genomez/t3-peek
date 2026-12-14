import React, { useLayoutEffect, useRef, useState } from "react";
import { Ellipsis } from "lucide-react";
import { fitModules, moreWidth } from "@/lib/fitModules";

interface Dock {
  right: boolean;
  upward: boolean;
  pending: boolean;
  open: boolean;
  toggle: () => void;
}

type RowProps = React.HTMLAttributes<HTMLDivElement> & { dock?: Dock };

export function HudRow({ dock, children, ...props }: RowProps) {
  if (!dock) return <div {...props}>{children}</div>;
  return <DockRow {...props} dock={dock}>{children}</DockRow>;
}

function DockRow({ dock, children, style, ...props }: RowProps & { dock: Dock }) {
  const root = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const modules = new Map<string, React.ReactElement>();
  React.Children.forEach(children, child => {
    if (React.isValidElement(child)) modules.set(String(child.key), child);
  });
  const keys = [...modules.keys()];
  const gap = Number(style?.gap);
  const available = Number(style?.maxWidth) - 2 * (Number(style?.padding) + 1);
  const inline = fitModules(keys, widths, available, gap, dock.pending);
  const overflow = keys.filter(key => !inline.has(key));
  const expanded = dock.open && overflow.length > 0;
  const layout = JSON.stringify([keys, overflow]);

  // Measure the actual pills, including ones parked in the collapsed drawer.
  useLayoutEffect(() => {
    const nodes = root.current!.querySelectorAll<HTMLElement>("[data-module]");
    const measure = () => {
      const next: Record<string, number> = {};
      for (const el of nodes) {
        const id = el.dataset.module!;
        if (id !== "now") next[id] = Math.ceil(el.getBoundingClientRect().width);
      }
      setWidths(prev => Object.keys(next).every(k => next[k] === prev[k]) ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    nodes.forEach(el => observer.observe(el));
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [layout]);

  useLayoutEffect(() => {
    if (dock.open && !expanded) dock.toggle();
  }, [dock, expanded]);

  const render = (key: string) => (
    <div key={key} data-module={key}
      className={key === "now" ? "flex min-w-0" : "flex w-max shrink-0"}>
      {modules.get(key)}
    </div>
  );
  const fixed = keys.filter(key => inline.has(key) && key !== "now");
  const ticker = inline.has("now") && render("now");
  const more = overflow.length > 0 && (
    <button type="button" aria-label="More modules" aria-expanded={expanded}
      title="More modules" onClick={dock.toggle}
      className="pressable flex shrink-0 items-center justify-center rounded-full"
      style={{ width: moreWidth, minHeight: 24 }}>
      {inline.size === 0 ? <span className="text-xs font-semibold">Peek</span> : <Ellipsis size={18} />}
    </button>
  );
  return (
    <div ref={root} className={`relative flex ${dock.upward ? "flex-col-reverse" : "flex-col"} ${dock.right ? "items-end" : "items-start"}`}>
      <div {...props} style={style}>
        {dock.right ? ticker : more}
        {fixed.map(render)}
        {dock.right ? more : ticker}
      </div>
      <div aria-hidden={!expanded}
        className={expanded ? "flex flex-col gap-1 overflow-auto p-2" : "absolute invisible size-0 overflow-hidden"}
        style={expanded ? { ...style, borderRadius: 14, maxWidth: 380, marginBlock: 4 } : undefined}
        onMouseLeave={props.onMouseLeave}>
        {overflow.map(render)}
      </div>
    </div>
  );
}
