// React ↔ Phaser 이벤트 버스 (ARCHITECTURE §11.2). 점수 변화·결과처럼 가끔 일어나는 일만 주고받는다.
// 프레임마다 바뀌는 값은 여기로 보내지 않는다.

type Handler = (payload?: unknown) => void;

export interface EventBus {
  emit(type: string, payload?: unknown): void;
  /** 구독 해제 함수를 돌려준다 */
  on(type: string, handler: Handler): () => void;
  /** 모든 구독 해제 (씬·컴포넌트 정리용) */
  clear(): void;
}

export function createEventBus(): EventBus {
  const handlers = new Map<string, Set<Handler>>();
  return {
    emit(type, payload) {
      // 핸들러 안에서 구독을 바꿔도 이번 전달 대상은 그대로
      for (const h of [...(handlers.get(type) ?? [])]) h(payload);
    },
    on(type, handler) {
      let set = handlers.get(type);
      if (!set) handlers.set(type, (set = new Set()));
      set.add(handler);
      return () => {
        set.delete(handler);
        if (set.size === 0) handlers.delete(type);
      };
    },
    clear() {
      handlers.clear();
    },
  };
}
