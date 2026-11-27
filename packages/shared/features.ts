// 기능 on/off 플래그. 서버와 웹이 같은 값을 읽으므로 한 곳만 바꿔 배포하면 양쪽이 함께 켜지고 꺼진다.
// 타입을 boolean으로 넓혀 둔다. 리터럴 타입(false)이면 꺼진 쪽 분기가 "닿지 않는 코드"로 좁혀져
// 타입 검사와 린트가 다시 켤 코드를 죽은 코드로 보기 때문이다

export const FEATURES: { readonly reactions: boolean } = {
  /** 이모지 반응 (SPEC Q8·Q30). M2-18에서 껐고, 다시 켤지는 M7-14에서 정한다 */
  reactions: false,
};
