import { screen, type BrowserWindow } from 'electron'
import type { State } from '../core/store'
import { nearestEdge, dockBounds, pickDisplay } from './dock'
import { registerAppBar, unregisterAppBar } from './appbar'

export interface DockDeps {
  getWindow: () => BrowserWindow | undefined
  getState: () => State
  save: () => void
}

/** Docking the sidebar window to a screen edge, optionally reserving it as a Windows app bar. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export const createDockController = ({ getWindow, getState, save }: DockDeps) => {
  function sendDockState(): void {
    getWindow()?.webContents.send('dock-state', {
      isDocked: getState().dock.isDocked,
      edge: getState().dock.edge
    })
  }

  function releaseAppBar(): void {
    const mainWindow = getWindow()
    if (mainWindow) unregisterAppBar(mainWindow.getNativeWindowHandle())
  }

  function applyDock(): void {
    const mainWindow = getWindow()
    const d = getState().dock
    if (!mainWindow || !d.isDocked) return
    const display = pickDisplay(screen.getAllDisplays(), d.displayId, screen.getPrimaryDisplay().id)
    let bounds = dockBounds(display.workArea, d.edge, d.width)
    const isShown = mainWindow.isVisible() && !mainWindow.isMinimized()
    if (getState().settings.isDockReserving && isShown) {
      const width = dockBounds(display.bounds, d.edge, d.width).width
      const granted = registerAppBar(
        mainWindow.getNativeWindowHandle(),
        d.edge,
        screen.dipToScreenRect(null, display.bounds),
        Math.round(width * display.scaleFactor)
      )
      if (granted) bounds = screen.screenToDipRect(null, granted)
    } else releaseAppBar()
    mainWindow.setAlwaysOnTop(getState().settings.isDockOnTop, 'screen-saver')
    mainWindow.setBounds(bounds)
  }

  function setDocked(isDocked: boolean, atCursor = false): void {
    const mainWindow = getWindow()
    if (!mainWindow) return
    if (isDocked) {
      const b = mainWindow.getBounds()
      const display = screen.getDisplayMatching(b)
      getState().dock = {
        ...getState().dock,
        isDocked: true,
        edge: nearestEdge(b, display.workArea),
        displayId: display.id,
        floating: b
      }
      applyDock()
    } else {
      const f = getState().dock.floating ?? { x: 100, y: 100, width: 360, height: 500 }
      const cursor = screen.getCursorScreenPoint()
      getState().dock = { ...getState().dock, isDocked: false }
      mainWindow.setAlwaysOnTop(getState().settings.alwaysOnTop, 'screen-saver')
      const target = atCursor ? { ...f, x: Math.round(cursor.x - f.width / 2), y: cursor.y - 12 } : f
      mainWindow.setBounds(target)
      releaseAppBar()
    }
    save()
    sendDockState()
  }

  function wireDock(win: BrowserWindow): void {
    win.on('will-resize', (e, _bounds, details) => {
      if (!getState().dock.isDocked) return
      const inner = getState().dock.edge === 'left' ? 'right' : 'left'
      if (details.edge !== inner) e.preventDefault()
    })
    win.on('resized', () => {
      if (!getState().dock.isDocked) return
      getState().dock = { ...getState().dock, width: win.getBounds().width }
      save()
      applyDock()
    })
    win.on('will-move', () => {
      if (getState().dock.isDocked) setDocked(false, true)
    })
    win.on('hide', releaseAppBar)
    win.on('minimize', releaseAppBar)
    win.on('show', applyDock)
    win.on('restore', applyDock)
    let timer: NodeJS.Timeout | null = null
    const redock = (): void => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(applyDock, 300)
    }
    screen.on('display-metrics-changed', redock)
    screen.on('display-added', redock)
    screen.on('display-removed', redock)
    applyDock()
  }

  return { sendDockState, releaseAppBar, applyDock, setDocked, wireDock }
}
