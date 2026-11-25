"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { activeGameCount, GameCanvas } from "../../../components/GameCanvas";
import { createEventBus } from "../../../lib/events";

// M1-6 데모: Phaser 생성·파괴와 React ↔ Phaser 이벤트 왕복
const bus = createEventBus();

declare global {
  interface Window {
    __hocade?: { activeGameCount: () => number };
  }
}

export default function CanvasDemoPage() {
  const [ready, setReady] = useState(false);
  const [pong, setPong] = useState<number | null>(null);
  const [sent, setSent] = useState(0);

  useEffect(() => {
    window.__hocade = { activeGameCount };
    const offReady = bus.on("ready", () => setReady(true));
    const offPong = bus.on("pong", (n) => setPong(n as number));
    return () => {
      offReady();
      offPong();
    };
  }, []);

  return (
    <>
      <h1 className="mb-4 text-xl font-bold">GameCanvas 데모</h1>
      <div className="mb-4 flex items-center gap-4">
        <button
          type="button"
          className="rounded bg-slate-900 px-3 py-1 text-white disabled:opacity-40"
          disabled={!ready}
          onClick={() => {
            const n = sent + 1;
            setSent(n);
            bus.emit("ping", n);
          }}
        >
          ping 보내기
        </button>
        <span data-testid="pong">{pong === null ? "-" : `pong ${pong}`}</span>
        <Link href="/dev/input" className="ml-auto underline">
          입력 데모로 이동
        </Link>
      </div>
      <GameCanvas
        width={480}
        height={270}
        className="aspect-video w-full rounded border border-slate-300 bg-white"
        scenes={(P) => [
          class DemoScene extends P.Scene {
            create() {
              const label = this.add.text(16, 16, "ready", { color: "#0f172a", fontSize: "20px" });
              const off = bus.on("ping", (n) => {
                label.setText(`ping ${n as number}`);
                bus.emit("pong", n);
              });
              this.events.once(P.Scenes.Events.DESTROY, off);
              this.events.once(P.Scenes.Events.SHUTDOWN, off);
              bus.emit("ready");
            }
          },
        ]}
      />
    </>
  );
}
