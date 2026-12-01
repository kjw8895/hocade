"use client";

import { SOUND_NAMES, type SoundName } from "@hocade/shared";
import { useEffect, useRef } from "react";
import { Button } from "../../../../components/ui/Button";
import { playBed, playRecipe, SOUNDS } from "../../../../lib/sound";

// M10-5 청취 페이지: 효과음을 하나씩, 그리고 실제 쓰이는 흐름대로 이어서 들어 본다 (SPEC Q84).
// 방 화면의 켜고 끄기와 상관없이 울린다

const LABEL: Record<SoundName, { name: string; when: string }> = {
  tick: { name: "카운트다운 틱", when: "설명 화면 5·4·3·2·1, 실시간 게임 3·2·1" },
  go: { name: "시작", when: "플레이가 시작될 때" },
  correct: {
    name: "정답",
    when: "답을 낸 즉시 (구구단·큐브세기·편 가르기·가위바위보·순서대로 콕)",
  },
  wrong: { name: "오답", when: "답을 낸 즉시" },
  stop: { name: "멈춤", when: "10초세기에서 멈춤을 누른 순간 (M10-20)" },
  roundEnd: { name: "라운드 끝", when: "라운드 결과로 넘어갈 때" },
  win: { name: "최종 1위", when: "최종 결과에서 내가 1위일 때 (여럿일 때만)" },
};

/** 실제 흐름: [소리, 시작 시각(ms)] */
const SCENES: { title: string; steps: [SoundName, number][] }[] = [
  {
    title: "카운트다운 → 시작",
    steps: [
      ["tick", 0],
      ["tick", 1000],
      ["tick", 2000],
      ["tick", 3000],
      ["tick", 4000],
      ["go", 5000],
    ],
  },
  {
    title: "빠르게 풀기 (정답·정답·오답·정답·정답)",
    steps: [
      ["correct", 0],
      ["correct", 600],
      ["wrong", 1200],
      ["correct", 1800],
      ["correct", 2300],
    ],
  },
  {
    title: "라운드 끝 → 최종 1위",
    steps: [
      ["roundEnd", 0],
      ["win", 1500],
    ],
  },
];

export default function SoundDemoPage() {
  const timers = useRef<number[]>([]);
  /** 깔고 있는 두근두근을 멈추는 함수 */
  const bed = useRef<(() => void) | null>(null);

  function stop() {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
    bed.current?.();
    bed.current = null;
  }

  /** 10초세기 한 판처럼: 두근두근을 15초(제한시간) 깔다가, 멈추면 그친다. 켜고 끄기를 따른다 */
  function playHeartbeat() {
    stop();
    bed.current = playBed("heartbeat", 15);
    timers.current.push(window.setTimeout(() => (bed.current = null), 15_000));
  }

  function pressStop() {
    stop();
    playRecipe(SOUNDS.stop);
  }

  function playScene(steps: [SoundName, number][]) {
    stop();
    for (const [name, at] of steps) {
      timers.current.push(window.setTimeout(() => playRecipe(SOUNDS[name]), at));
    }
  }

  useEffect(() => stop, []);

  return (
    <div className="flex flex-col gap-8" data-page="dev-sound">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">효과음 (M10-5, Q84)</h1>
        <p className="text-chalk-dim text-sm">
          파일 없이 Web Audio로 만든 소리다. 휴대폰은 무음 모드에서 소리가 나지 않을 수 있다.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="font-bold">하나씩 듣기</h2>
        <ul className="flex flex-col gap-2">
          {SOUND_NAMES.map((name) => (
            <li
              key={name}
              className="bg-ground-up flex flex-wrap items-center gap-3 rounded-2xl p-3"
              data-sound={name}
            >
              <div className="flex min-w-40 flex-1 flex-col">
                <span className="font-bold">{LABEL[name].name}</span>
                <span className="text-chalk-dim text-xs">{LABEL[name].when}</span>
              </div>
              <Button small onClick={() => playRecipe(SOUNDS[name])}>
                ▶ 듣기
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-bold">흐름대로 듣기</h2>
        <ul className="flex flex-col gap-2">
          {SCENES.map((scene) => (
            <li key={scene.title}>
              <Button block onClick={() => playScene(scene.steps)}>
                ▶ {scene.title}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3" data-section="tension">
        <h2 className="font-bold">10초세기 두근두근 (M10-21, Q91)</h2>
        <p className="text-chalk-dim text-sm">
          플레이 15초 동안 깔리고 멈추면 그친다. 시간을 셀 단서가 되지 않게 간격이 0.55~1.45초
          사이에서 매번 무작위다. 깔아 두고 아래 멈춤을 눌러 &quot;찰칵&quot;과 함께 들어 본다.
          효과음을 꺼 두면 나지 않는다.
        </p>
        <Button block onClick={playHeartbeat}>
          ▶ 두근두근 15초 깔기
        </Button>
        <Button block tone="primary" onClick={pressStop}>
          ■ 멈춤 (찰칵)
        </Button>
      </section>
    </div>
  );
}
