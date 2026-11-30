// 개발용 진단 수집 서버 (SPEC M5-53·M5-52 실기기 진단). 폰에서 ?diag=1로 연 페이지가 진단 기록을 1초마다 보내면
// 받은 순서대로 파일에 한 줄씩 붙인다 — 화면을 캡처해 옮기지 않아도 된다. 로컬 개발 전용이고 배포하지 않는다.
//
//   node scripts/diag-collector.mjs [기록 파일] [포트]     # 기본: .diag/diag.log, 8790
//
// 같은 Wi-Fi의 폰이 맥 IP:8790으로 보낸다 (페이지와 같은 호스트, 포트만 다르다 — lib/devDiagSink.ts).
// 처음 실행하면 macOS가 들어오는 연결을 허용할지 물을 수 있다
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";

const file = resolve(process.argv[2] ?? ".diag/diag.log");
const port = Number(process.argv[3] ?? 8790);
/** 한 요청 크기 상한 (진단 기록 1초 분량이면 넉넉하다) */
const MAX_BODY = 256 * 1024;

mkdirSync(dirname(file), { recursive: true });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

createServer((req, res) => {
  if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
  if (req.method !== "POST" || req.url !== "/log") return res.writeHead(404, cors).end();
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY) req.destroy();
  });
  req.on("end", () => {
    try {
      // { source, lines: string[] } — 보낸 페이지(기기 구분용 짧은 id 포함)와 그 사이 쌓인 줄들
      const { source, lines } = JSON.parse(body);
      const at = new Date().toISOString().slice(11, 23);
      const out = (Array.isArray(lines) ? lines : [])
        .map((l) => `${at} [${String(source).slice(0, 60)}] ${String(l).slice(0, 2000)}`)
        .join("\n");
      if (out) appendFileSync(file, out + "\n");
      res.writeHead(204, cors).end();
    } catch {
      res.writeHead(400, cors).end();
    }
  });
}).listen(port, "0.0.0.0", () => {
  console.log(`진단 수집: 0.0.0.0:${port}/log → ${file}`);
});
