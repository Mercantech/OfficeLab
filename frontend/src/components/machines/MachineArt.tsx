import { useEffect, useRef } from "react";
import type { Machine } from "./models";

export default function MachineArt({ type }: { type: Machine }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const motion = matchMedia("(prefers-reduced-motion: no-preference) and (any-hover: hover)");
    let active = true;
    let dispose: (() => void) | undefined;
    function update() {
      if (!motion.matches) {
        dispose?.();
        dispose = undefined;
        return;
      }
      import("./studio").then(({ attach }) => {
        if (active && !dispose && motion.matches) dispose = attach(canvas, type);
      }).catch(() => { /* Keep the rendered preview when WebGL is unavailable. */ });
    }
    update();
    motion.addEventListener("change", update);
    return () => {
      active = false;
      motion.removeEventListener("change", update);
      dispose?.();
    };
  }, [type]);

  return (
    <span className="host-art" aria-hidden="true">
      <canvas ref={ref} />
      <img src={"/machines/" + type + ".webp"} alt="" />
    </span>
  );
}
