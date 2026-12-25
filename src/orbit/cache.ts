/** 上限つきの計算結果キャッシュ。値は引数だけで決まるものに限るため、
 * 追い出しの順序は計算結果に影響しない。
 *
 * 2世代で管理し、現世代が満杯になったら前世代をまとめて捨てる。1件ずつ
 * `Map` の先頭を消す方式は、削除済みの枠を毎回読み飛ばすため遅い。
 * 保持件数は最大で `size` の2倍。 */
export class Memo<T> {
  private recent = new Map<string, T>()
  private previous = new Map<string, T>()
  private readonly size: number
  constructor(size: number) {
    this.size = size
  }
  /** 未計算は undefined。解なし（null）も保存できる。 */
  get(key: string): T | undefined {
    const hit = this.recent.get(key)
    if (hit !== undefined) return hit
    const old = this.previous.get(key)
    if (old !== undefined) this.set(key, old)
    return old
  }
  set(key: string, value: T): T {
    if (this.recent.size >= this.size) {
      this.previous = this.recent
      this.recent = new Map()
    }
    this.recent.set(key, value)
    return value
  }
}
