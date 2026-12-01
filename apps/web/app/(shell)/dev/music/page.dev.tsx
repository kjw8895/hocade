"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "../../../../components/ui/Button";
import { LOBBY_SONG, playSong, type Playing } from "../../../../lib/music";

// M10-24 청취 페이지: 배경음악(통통 대기실, Q93)을 음소거·음량 설정과 상관없이 틀어 본다.
// 후보 A·B·C·D 중 A로 정했다 (2026-12-01). 실제 화면에서는 홈·로비·최종 결과에서 나온다

export default function MusicDemoPage() {
  const playing = useRef<Playing | null>(null);
  const [on, setOn] = useState(false);

  function stop() {
    playing.current?.stop();
    playing.current = null;
    setOn(false);
  }

  function play() {
    stop();
    playing.current = playSong(LOBBY_SONG);
    setOn(playing.current !== null);
  }

  useEffect(() => () => playing.current?.stop(), []);

  const seconds = Math.round((LOBBY_SONG.bars * 4 * 60) / LOBBY_SONG.bpm);

  return (
    <div className="flex flex-col gap-8" data-page="dev-music">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">배경음악 (M10-24, Q93)</h1>
        <p className="text-chalk-dim text-sm">
          통통 대기실. {LOBBY_SONG.bpm}bpm, {seconds}초마다 처음부터 되풀이한다. 파일 없이 Web
          Audio로 만든 곡이고 겟앰프드 BGM의 분위기만 참고해 새로 지었다. 설정 창의 음소거·음량과
          상관없이 100%로 울린다.
        </p>
      </header>
      <Button block tone={on ? "plain" : "primary"} onClick={on ? stop : play} data-song="lobby">
        {on ? "■ 정지" : "▶ 재생"}
      </Button>
    </div>
  );
}
