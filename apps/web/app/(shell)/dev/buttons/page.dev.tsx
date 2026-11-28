// M5-25 시안: 앱 UI는 B안(Soft Clay) 확정. 게임 화면에 겹치는 조작부 톤만 3안으로 비교한다.
// 밝은 무대(크림)와 어두운 무대 둘 다에 올려 어느 쪽에서도 묻히거나 튀지 않는지 본다 (M5-22).

/** 앱 UI 확정안 — B안 Soft Clay */
const APP = {
  base: "min-h-11 rounded-3xl px-5 py-2.5 font-bold transition-transform duration-75 active:scale-95",
  primary:
    "bg-gold text-ink shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.6),inset_0_-4px_0_var(--color-gold-deep)]",
  plain:
    "bg-ground-up text-chalk shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.18),inset_0_-4px_0_rgba(0,0,0,0.35)]",
  danger:
    "bg-coral text-ink shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.5),inset_0_-4px_0_var(--color-coral-deep)]",
  disabled: "bg-ground-deep text-chalk-faint shadow-[inset_0_2px_6px_rgba(0,0,0,0.5)]",
};

interface Stage {
  name: string;
  bg: string;
}
const LIGHT: Stage = {
  name: "밝은 무대 — 10초세기·편 가르기·큐브·만국기·순서대로 콕",
  bg: "#e8e2d2",
};
const DARK: Stage = { name: "어두운 무대 — 구구단·여의봉", bg: "#2f3647" };

/** 무대별 조작부 색. pad=A·B 버튼, ring=조이스틱 바깥, knob=조이스틱 손잡이 */
interface Skin {
  pad: string;
  ring: string;
  knob: string;
}
interface Tone {
  id: string;
  name: string;
  note: string;
  light: Skin;
  dark: Skin;
}

/*
 * 클레이 질감 (B안과 같은 문법): 띄우는 그림자 + 위 하이라이트 + 아래 그늘.
 * Tailwind는 소스에서 클래스 문자열을 그대로 찾으므로 **반드시 완성된 리터럴**이어야 한다.
 * 템플릿 리터럴로 조립하면(`shadow-[...${color}]`) 추출되지 않아 그림자가 통째로 빠진다.
 */
const CLAY_CREAM =
  "shadow-[0_6px_14px_rgba(0,0,0,0.35),inset_0_2px_0_rgba(255,255,255,0.95),inset_0_-4px_0_rgba(0,0,0,0.18)]";
const CLAY_NAVY =
  "shadow-[0_6px_14px_rgba(0,0,0,0.35),inset_0_2px_0_rgba(255,255,255,0.3),inset_0_-4px_0_rgba(0,0,0,0.4)]";
const CLAY_GOLD =
  "shadow-[0_6px_14px_rgba(0,0,0,0.35),inset_0_2px_0_rgba(255,255,255,0.6),inset_0_-4px_0_#a87a14]";
/** 조이스틱 바깥 링은 눌린 홈처럼 */
const WELL_LIGHT = "shadow-[inset_0_3px_8px_rgba(0,0,0,0.22)]";
const WELL_DARK = "shadow-[inset_0_3px_8px_rgba(0,0,0,0.6)]";

const TONES: Tone[] = [
  {
    id: "t1",
    name: "T1 — 무대 적응형",
    note: "밝은 무대에는 크림 버튼 + 네이비 글자, 어두운 무대에는 네이비 버튼 + 흰 글자. 무대마다 가장 자연스럽지만 색을 두 벌 관리한다",
    light: {
      pad: `bg-[#fbf8f0] text-[#3f4860] ${CLAY_CREAM}`,
      ring: `bg-[#d8d1bd] ${WELL_LIGHT}`,
      knob: `bg-[#fbf8f0] ${CLAY_CREAM}`,
    },
    dark: {
      pad: `bg-key text-chalk ${CLAY_NAVY}`,
      ring: `bg-[#262c3b] ${WELL_DARK}`,
      knob: `bg-key ${CLAY_NAVY}`,
    },
  },
  {
    id: "t2",
    name: "T2 — 네이비 하나로 (조이스틱만 고침)",
    note: "A·B는 지금 색 그대로. 10초세기 스톱워치 테두리와 같은 네이비라 이미 어울린다. 검게 뚫려 보이던 조이스틱 링만 무대 쪽으로 끌어올린다",
    light: {
      pad: `bg-key text-chalk ${CLAY_NAVY}`,
      ring: `bg-[#c9c2ad] ${WELL_LIGHT}`,
      knob: `bg-key ${CLAY_NAVY}`,
    },
    dark: {
      pad: `bg-key text-chalk ${CLAY_NAVY}`,
      ring: `bg-[#262c3b] ${WELL_DARK}`,
      knob: `bg-key ${CLAY_NAVY}`,
    },
  },
  {
    id: "t3",
    name: "T3 — 금색 액센트",
    note: "A·B를 여의봉·스톱워치 눈금과 같은 금색으로. 어느 무대에서도 '여기가 조작부'라고 바로 읽히지만, 앱의 주 동작 버튼과 같은 색이다",
    light: {
      pad: `bg-[#e8b030] text-ink ${CLAY_GOLD}`,
      ring: `bg-[#d8d1bd] ${WELL_LIGHT}`,
      knob: `bg-[#fbf8f0] ${CLAY_CREAM}`,
    },
    dark: {
      pad: `bg-[#e8b030] text-ink ${CLAY_GOLD}`,
      ring: `bg-[#262c3b] ${WELL_DARK}`,
      knob: `bg-key ${CLAY_NAVY}`,
    },
  },
];

function StagePanel({ stage, skin }: { stage: Stage; skin: Skin }) {
  return (
    <div className="flex-1">
      <p className="text-chalk-faint mb-1.5 text-[11px]">{stage.name}</p>
      <div
        className="flex items-center justify-between rounded-xl p-4"
        style={{ background: stage.bg }}
      >
        <div
          className={`${skin.ring} flex size-20 items-center justify-center rounded-full`}
          aria-hidden
        >
          <div className={`${skin.knob} size-10 rounded-full`} />
        </div>
        <div className="flex gap-3">
          {["A", "B"].map((label) => (
            <button
              key={label}
              type="button"
              className={`${skin.pad} size-16 rounded-full text-sm font-bold transition-transform duration-75 active:scale-95`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ButtonsDemoPage() {
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">버튼 시안 (M5-25)</h1>
      <p className="text-chalk-dim mb-8 text-sm">
        앱 UI는 B안(Soft Clay) 확정. 아래 게임 조작부 톤 세 가지 중에서 고르세요.
      </p>

      <section className="mb-10">
        <h2 className="mb-3 text-lg font-bold">앱 UI — 확정 (B안)</h2>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <button type="button" className={`${APP.base} ${APP.primary}`}>
            시작하기
          </button>
          <button type="button" className={`${APP.base} ${APP.plain}`}>
            설정
          </button>
          <button type="button" className={`${APP.base} ${APP.danger}`}>
            나가기
          </button>
          <button type="button" disabled className={`${APP.base} ${APP.disabled}`}>
            대기 중
          </button>
        </div>
        <button type="button" className={`${APP.base} ${APP.primary} w-full text-lg`}>
          방 만들기
        </button>
      </section>

      <h2 className="mb-1 text-lg font-bold">게임 조작부 톤 3안</h2>
      <p className="text-chalk-dim mb-5 text-sm">
        지금은 조이스틱 링이 거의 검정(#1e2130)이라 크림색 무대에 구멍처럼 뚫려 보입니다.
      </p>
      {TONES.map((t) => (
        <section className="mb-8" key={t.id} data-testid={`tone-${t.id}`}>
          <h3 className="font-bold">{t.name}</h3>
          <p className="text-chalk-dim mb-3 text-sm">{t.note}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <StagePanel stage={LIGHT} skin={t.light} />
            <StagePanel stage={DARK} skin={t.dark} />
          </div>
        </section>
      ))}
    </>
  );
}
