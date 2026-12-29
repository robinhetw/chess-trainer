import { Component, type ReactNode } from 'react'

export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    console.error(error)
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <section role="alert" className="max-w-xl py-6">
        <h1 className="text-2xl font-bold">這一頁顯示不出來</h1>
        <p className="mt-4">程式出錯了。先重新整理一次，多半就會恢復。</p>
        <p className="mt-1">
          存在這個瀏覽器裡的對局和紀錄沒有被刪掉，請先不要清除網站資料。如果重新整理還是一樣，按
          F12 打開 Console，把紅色的錯誤訊息截圖留下來，方便查原因。
        </p>
        <button
          type="button"
          onClick={() => location.reload()}
          className="mt-5 rounded-md bg-board px-4 py-2.5 font-medium text-white hover:bg-board/90"
        >
          重新整理
        </button>
      </section>
    )
  }
}
