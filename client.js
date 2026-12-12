/**
 * Client half of the desktop-quit-guard bundle.
 *
 * Two surfaces:
 * - a row in Settings → General that stores what the Desktop close button asks;
 * - the question itself, rendered inside the page so it uses the application's
 *   own theme, typography, and controls. The patched Electron shell dispatches
 *   a `dsh-quit-guard` window event and reads the answer back from
 *   `window.__dshQuitGuardAnswer`.
 */
window.__ModuleLoader__.load({
  id: '@local/desktop-quit-guard',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'desktopQuitGuard'
    const STATE_ROUTE = '/plugins/desktop-quit-guard/state'

    const zh = {
      'title': '彻底关闭 DeepSeek Harness',
      'failed.read': '无法读取退出设置。',
      'failed.write': '退出设置没有保存，请重试。',
      'hideTitle': '关闭 DeepSeek Harness？',
      'hideMessage': '要最小化到系统托盘，还是完全关闭？',
      'hideDetail': '最小化到托盘后，应用会继续在后台运行，任务不会中断。\n完全关闭会退出应用，正在运行的任务会被中断。',
      'quitTitle': '是否完全关闭 DeepSeek Harness？',
      'quitDetail': '完全关闭会退出应用，正在运行的任务会被中断。',
      'tray': '最小化到托盘',
      'quit': '完全关闭',
      'close': '关闭',
    }

    const en = {
      'title': 'Fully close DeepSeek Harness',
      'failed.read': 'Could not read the exit preference.',
      'failed.write': 'The exit preference was not saved. Try again.',
      'hideTitle': 'Close DeepSeek Harness?',
      'hideMessage': 'Minimize to the system tray, or quit completely?',
      'hideDetail': 'Minimizing keeps the application and its tasks running in the background.\nQuitting completely stops the application and interrupts running tasks.',
      'quitTitle': 'Quit DeepSeek Harness completely?',
      'quitDetail': 'Quitting completely stops the application and interrupts running tasks.',
      'tray': 'Minimize to tray',
      'quit': 'Quit completely',
      'close': 'Close',
    }

    const CSS = `
.dqg-row {
  display: flex; align-items: center; justify-content: space-between; gap: 24px;
  padding: 16px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}
.dqg-text { min-width: 0; }
.dqg-title { font-size: 14px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dqg-error { margin-top: 4px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }

/* Same geometry, colors, and states as the shipped Switch primitive. */
.dqg-switch {
  box-sizing: border-box; position: relative; flex: 0 0 auto;
  width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px;
  corner-shape: round; background: var(--dsw-alias-border-l3); cursor: pointer;
}
.dqg-switch[aria-checked=true] { background: var(--dsw-alias-brand-primary); }
.dqg-switch:disabled { cursor: default; opacity: 0.5; }
.dqg-switch:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dqg-thumb {
  display: block; width: 16px; height: 16px; border-radius: 50%; corner-shape: round;
  background: var(--dsw-alias-label-primary-foreground); transition: transform 0.12s ease;
}
.dqg-switch[aria-checked=false] .dqg-thumb { background: var(--dsw-alias-switch-thumb); }
.dqg-switch[aria-checked=true] .dqg-thumb { transform: translate(16px); }

/* The close-button question: the application's modal surface and tokens. */
.dqg-modal-root {
  position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center;
  justify-content: center; padding: 24px;
}
.dqg-modal-mask {
  position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1);
  backdrop-filter: var(--dsw-mask-blur);
}
.dqg-modal {
  position: relative; z-index: 1; display: flex; flex-direction: column;
  width: min(420px, 100%); padding: 20px 24px; border-radius: 16px;
  background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-prominent);
  outline: none;
}
.dqg-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.dqg-modal-title {
  margin: 0; font-size: 16px; line-height: 24px; font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
.dqg-modal-close {
  flex: none; width: 24px; height: 24px; padding: 0; border: none; border-radius: 6px;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-family: inherit; font-size: 14px; line-height: 24px; cursor: pointer;
}
@media (hover: hover) {
  .dqg-modal-close:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}
.dqg-modal-close:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.dqg-modal-message {
  margin: 12px 0 0; font-size: 14px; line-height: 22px;
  color: var(--dsw-alias-label-primary);
}
.dqg-modal-detail {
  margin: 8px 0 0; font-size: 12px; line-height: 20px;
  color: var(--dsw-alias-label-secondary); white-space: pre-line;
}
.dqg-modal-actions {
  display: flex; align-items: center; justify-content: flex-end; gap: 8px;
  margin-top: 20px;
}
.dqg-button {
  display: inline-flex; align-items: center; justify-content: center;
  height: 30px; padding: 0 12px; border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary);
  font-family: inherit; font-size: 13px; line-height: 18px; cursor: pointer;
}
@media (hover: hover) {
  .dqg-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dqg-button:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dqg-button-primary {
  border-color: transparent; background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground);
}
@media (hover: hover) {
  .dqg-button-primary:hover { background: var(--dsw-alias-brand-primary); filter: brightness(1.08); }
}
`

    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next) => {
          value = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function describe(error) {
      return error instanceof Error ? error.message : String(error)
    }

    /** The General settings row: one label and the one switch. */
    function QuitGuardRow({ store, setFullQuit, t }) {
      const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      const [busy, setBusy] = React.useState(false)
      const disabled = busy || state.phase === 'loading' || state.phase === 'saving'
      const checked = state.fullQuit === true
      const change = (next) => {
        if (disabled) return
        setBusy(true)
        void setFullQuit(next).finally(() => { setBusy(false) })
      }
      return h('div', { className: 'dqg-row', role: 'group', 'aria-label': t('title') },
        h('div', { className: 'dqg-text' },
          h('div', { className: 'dqg-title' }, t('title')),
          state.error === 'read' ? h('div', { className: 'dqg-error', role: 'alert' }, t('failed.read')) : null,
          state.error === 'write' ? h('div', { className: 'dqg-error', role: 'alert' }, t('failed.write')) : null),
        h('button', {
          type: 'button',
          className: 'dqg-switch',
          role: 'switch',
          'aria-checked': checked,
          'aria-label': t('title'),
          disabled,
          onClick: () => { change(!checked) },
        }, h('span', { className: 'dqg-thumb' })))
    }

    /** The close-button question, framed like the application's own dialogs. */
    function QuitGuardDialog({ dialog, answer, t }) {
      const state = React.useSyncExternalStore(dialog.subscribe, dialog.getSnapshot, dialog.getSnapshot)
      const card = React.useRef(null)
      const open = state.open === true

      React.useEffect(() => {
        if (open) window.__dshQuitGuardMounted = true
      }, [open])

      React.useEffect(() => {
        if (open && card.current !== null) card.current.focus()
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          answer('cancel')
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => { window.removeEventListener('keydown', onKeyDown, true) }
      }, [open, answer])

      if (!open) return null
      const fullQuitOnly = state.fullQuitOnly === true
      const title = fullQuitOnly ? t('quitTitle') : t('hideTitle')
      return h('div', { className: 'dqg-modal-root' },
        h('div', { className: 'dqg-modal-mask', onClick: () => answer('cancel') }),
        h('div', {
          ref: card,
          className: 'dqg-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title,
          tabIndex: -1,
        },
        h('div', { className: 'dqg-modal-head' },
          h('h2', { className: 'dqg-modal-title' }, title),
          h('button', {
            type: 'button',
            className: 'dqg-modal-close',
            'aria-label': t('close'),
            onClick: () => answer('cancel'),
          }, '✕')),
        fullQuitOnly ? null : h('p', { className: 'dqg-modal-message' }, t('hideMessage')),
        h('p', { className: 'dqg-modal-detail' }, fullQuitOnly ? t('quitDetail') : t('hideDetail')),
        h('div', { className: 'dqg-modal-actions' },
          fullQuitOnly ? null : h('button', {
            type: 'button',
            className: 'dqg-button',
            onClick: () => answer('tray'),
          }, t('tray')),
          h('button', {
            type: 'button',
            className: 'dqg-button dqg-button-primary',
            onClick: () => answer('quit'),
          }, t('quit')))))
    }

    function apply(ctx) {
      const store = createStore({ phase: 'loading', fullQuit: false, error: null })
      const publish = (next) => { store.set({ ...store.getSnapshot(), ...next }) }

      const load = async () => {
        try {
          const response = await fetch(STATE_ROUTE, { headers: { accept: 'application/json' } })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(typeof payload.message === 'string' ? payload.message : `HTTP ${String(response.status)}`)
          publish({ phase: 'ready', fullQuit: payload.fullQuit === true, error: null })
        } catch (error) {
          publish({ phase: 'ready', error: 'read' })
          console.warn(`desktop-quit-guard: could not read the preference: ${describe(error)}`)
        }
      }

      const setFullQuit = async (next) => {
        const previous = store.getSnapshot().fullQuit
        publish({ phase: 'saving', fullQuit: next, error: null })
        try {
          const response = await fetch(STATE_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ fullQuit: next === true }),
          })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(typeof payload.message === 'string' ? payload.message : `HTTP ${String(response.status)}`)
          publish({ phase: 'ready', fullQuit: payload.fullQuit === true, error: null })
          return true
        } catch (error) {
          publish({ phase: 'ready', fullQuit: previous, error: 'write' })
          console.warn(`desktop-quit-guard: could not save the preference: ${describe(error)}`)
          return false
        }
      }

      const dialog = createStore({ open: false, fullQuitOnly: false })
      const answer = (value) => {
        window.__dshQuitGuardAnswer = value
        window.__dshQuitGuardMounted = false
        dialog.set({ open: false, fullQuitOnly: false })
      }
      const onQuitGuardRequest = (event) => {
        const detail = event !== null && typeof event === 'object' && event.detail !== null && typeof event.detail === 'object'
          ? event.detail
          : {}
        window.__dshQuitGuardAnswer = undefined
        window.__dshQuitGuardMounted = false
        dialog.set({ open: true, fullQuitOnly: detail.fullQuitOnly === true })
      }
      window.addEventListener('dsh-quit-guard', onQuitGuardRequest)
      ctx.effect(() => () => {
        window.removeEventListener('dsh-quit-guard', onQuitGuardRequest)
        window.__dshQuitGuardMounted = false
      }, 'desktop-quit-guard: quit request')

      ctx.effect(() => {
        const tag = document.createElement('style')
        tag.dataset.plugin = '@local/desktop-quit-guard'
        tag.textContent = CSS
        document.head.appendChild(tag)
        return () => { tag.remove() }
      }, 'desktop-quit-guard: styles')

      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'desktop-quit-guard: dictionaries')

      ctx.slots.inject('settings.general.item', () => ctx.slots.register({
        name: 'settings.general.item',
        id: 'desktop-quit-guard',
        order: 18,
        locale: NS,
        inject: () => ({ store, setFullQuit }),
      }, QuitGuardRow))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'desktop-quit-guard.dialog',
        order: 1200,
        locale: NS,
        inject: () => ({ dialog, answer }),
      }, QuitGuardDialog))

      void load()
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    }
  },
})
