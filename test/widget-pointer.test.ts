import { describe, expect, it, vi } from 'vitest'
import { resolvePointerInteractive, widgetTooltipText } from '../src/renderer/src/lib/widgetPointer'

const attachWindowToDesktopMock = vi.fn(async () => ({ supported: true, attached: true }))
vi.mock('../src/main/windowsDesktopLayer', () => ({
  attachWindowToDesktop: attachWindowToDesktopMock,
  inspectDesktopAttachment: vi.fn(async () => ({ supported: true, attached: true }))
}))

const mockWindows: Array<{
  setIgnoreMouseEvents: ReturnType<typeof vi.fn>
  setOpacity: ReturnType<typeof vi.fn>
  setAlwaysOnTop: ReturnType<typeof vi.fn>
  setMovable: ReturnType<typeof vi.fn>
  setResizable: ReturnType<typeof vi.fn>
  setBounds: ReturnType<typeof vi.fn>
  setPosition: ReturnType<typeof vi.fn>
  getBounds: ReturnType<typeof vi.fn>
  isDestroyed: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  loadURL: ReturnType<typeof vi.fn>
  loadFile: ReturnType<typeof vi.fn>
  once: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  webContents: { id: number; send: ReturnType<typeof vi.fn> }
}> = []

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(function () {
    const win = {
      setIgnoreMouseEvents: vi.fn(),
      setOpacity: vi.fn(),
      setAlwaysOnTop: vi.fn(),
      setMovable: vi.fn(),
      setResizable: vi.fn(),
      setBounds: vi.fn(),
      setPosition: vi.fn(),
      getBounds: vi.fn(() => ({ x: 100, y: 100, width: 340, height: 218 })),
      isDestroyed: vi.fn(() => false),
      close: vi.fn(),
      loadURL: vi.fn(),
      loadFile: vi.fn(),
      once: vi.fn(),
      on: vi.fn(),
      webContents: { id: 1, send: vi.fn() }
    }
    mockWindows.push(win)
    return win
  }),
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    dipToScreenRect: (_win: unknown, rect: { x: number; y: number; width: number; height: number }) => ({
      x: Math.round(rect.x * 1.25),
      y: Math.round(rect.y * 1.25),
      width: Math.round(rect.width * 1.25),
      height: Math.round(rect.height * 1.25)
    })
  }
}))

describe('锁定摆件的鼠标穿透状态', () => {
  it('指针移到小锁上时让窗口接收鼠标', () => {
    expect(resolvePointerInteractive(true, true, false)).toEqual({ interactive: true, send: true })
  })

  it('指针仍在小锁上时不重复下发', () => {
    expect(resolvePointerInteractive(true, true, true)).toEqual({ interactive: true, send: false })
  })

  it('指针离开小锁后恢复穿透', () => {
    expect(resolvePointerInteractive(true, false, true)).toEqual({ interactive: false, send: true })
  })

  it('指针本来就不在小锁上时保持静默', () => {
    expect(resolvePointerInteractive(true, false, false)).toEqual({ interactive: false, send: false })
  })

  // 指针直接飞出窗口时收不到 mousemove，必须由 mouseleave 兜底，否则窗口会一直抓着鼠标，
  // 「解锁摆件」的系统提示条也会卡在最顶层不消失
  it('指针离开窗口按未悬停处理，把交互状态收回来', () => {
    expect(resolvePointerInteractive(true, false, true)).toEqual({ interactive: false, send: true })
  })

  // 未锁定时窗口整体可交互，由配置同步负责；这里只清本地标记，
  // 若误发 interactive=false 会让没锁的摆件变成鼠标穿透
  it('解锁后只清除本地标记，不下发穿透', () => {
    expect(resolvePointerInteractive(false, false, true)).toEqual({ interactive: false, send: false })
    expect(resolvePointerInteractive(false, true, true)).toEqual({ interactive: false, send: false })
  })
})

describe('锁定摆件的原生提示条', () => {
  // 摆件被其他窗口遮住时，转发的悬停会让 Chromium 为 title 弹提示条，
  // 而窗口收不到真实的离开事件，提示条会一直浮在其他应用上方
  it('锁定后不输出 title，避免提示条卡住', () => {
    expect(widgetTooltipText(true, '解锁摆件')).toBeUndefined()
  })

  it('未锁定时保留原生提示', () => {
    expect(widgetTooltipText(false, '锁定摆件')).toBe('锁定摆件')
  })
})

describe('主进程穿透保护', () => {
  it('未锁定摆件拒绝被滞后的穿透请求关闭交互', async () => {
    const { syncDesktopWidgets, setDesktopWidgetPointerInteractive, closeDesktopWidgets } = await import(
      '../src/main/widget'
    )
    mockWindows.length = 0
    syncDesktopWidgets([{ id: 'w-unlocked', enabled: true, locked: false }])
    const win = mockWindows[0]
    win.setIgnoreMouseEvents.mockClear()

    expect(setDesktopWidgetPointerInteractive('w-unlocked', false)).toBe(true)
    expect(win.setIgnoreMouseEvents).not.toHaveBeenCalled()

    syncDesktopWidgets([{ id: 'w-unlocked', enabled: true, locked: true }])
    win.setIgnoreMouseEvents.mockClear()
    expect(setDesktopWidgetPointerInteractive('w-unlocked', false)).toBe(true)
    expect(win.setIgnoreMouseEvents).toHaveBeenCalledWith(true, { forward: true })

    closeDesktopWidgets()
  })

  it('高 DPI 下拖动锁定权威尺寸并在挂载桌面层时转换为物理像素', async () => {
    const { syncDesktopWidgets, moveDesktopWidget, endDesktopWidgetDrag, closeDesktopWidgets } = await import(
      '../src/main/widget'
    )
    mockWindows.length = 0
    attachWindowToDesktopMock.mockClear()
    const persisted = vi.fn()
    syncDesktopWidgets([{ id: 'w-dpi', enabled: true, locked: false, width: 320, height: 200 }], persisted)
    const win = mockWindows[0]
    // 模拟 Windows 非 100% DPI 下 getBounds 返回 +2 DIP 膨胀值
    win.getBounds.mockReturnValue({ x: 200, y: 160, width: 322, height: 202 })

    expect(moveDesktopWidget('w-dpi', 1, 240, 180)).toBe(true)
    expect(win.setPosition).not.toHaveBeenCalled()
    expect(win.setBounds).toHaveBeenLastCalledWith({ x: 240, y: 180, width: 320, height: 200 })

    expect(await endDesktopWidgetDrag('w-dpi', 1, 240, 180)).toBe(true)
    expect(persisted).toHaveBeenLastCalledWith('w-dpi', { x: 240, y: 180, width: 320, height: 200 })
    if (process.platform === 'win32') {
      expect(attachWindowToDesktopMock).toHaveBeenLastCalledWith(win, { x: 300, y: 225, width: 400, height: 250 })
    }

    closeDesktopWidgets()
  })
})
