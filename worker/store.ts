// 데이터 저장소가 지킬 모양. 실제 앱은 Cloudflare(index.ts), 시험은 메모리(test)로 채웁니다.
export type Value = string | number | null | ArrayBuffer;
export type Statement = [sql: string, ...values: Value[]];
export type Store = {
  /** 같은 저장소인지 알아보는 표시. 표를 한 번만 만들 때 씁니다 */
  key: object;
  all<T>(sql: string, ...values: Value[]): Promise<T[]>;
  /** 모두 성공하거나 모두 취소됩니다. 마지막 문장이 바꾼 줄 수를 돌려줍니다 */
  run(...list: Statement[]): Promise<number>;
  /** 저장소를 통째로 비웁니다. 줄만 지우면 자리가 다 돌아오지 않아 사진 저장소에만 둡니다 */
  clear?(): Promise<void>;
};
