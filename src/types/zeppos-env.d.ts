/// <reference path="../../node_modules/@zeppos/zml/zml.d.ts" />

declare const console: {
  log(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

// Zepp OS companion (app-side) globals not included in @zeppos/device-types
declare function AppSideService(option: unknown): void

declare const settings:
  | {
      settingsStorage?: {
        getItem(key: string): string | null | undefined
        setItem(key: string, value: string): void
      }
    }
  | undefined

// Zepp OS phone settings page globals
interface SettingsStorage {
  getItem(key: string): string | null | undefined
  setItem(key: string, value: string): void
}

interface AppSettingsProps {
  settingsStorage: SettingsStorage
}

declare function AppSettingsPage(option: {
  build(props: AppSettingsProps): unknown
}): void
declare function Section(props: Record<string, unknown>, children?: unknown[]): unknown
declare function View(props: Record<string, unknown>, children?: unknown[]): unknown
declare function Text(props: Record<string, unknown>, text?: string): unknown
declare function Button(props: Record<string, unknown>): unknown

// Augment @zos/ui for Zepp OS 4.0 exports missing from @zeppos/device-types 4.0.0
declare module '@zos/ui' {
  function deleteWidget(widget: unknown): void
  function setStatusBarVisible(visible: boolean): void
  function createKeyboard(options: {
    inputType?: number
    text?: string
    onComplete?: (ele: unknown, result: { data?: string }) => void
    onCancel?: () => void
  }): void
  function deleteKeyboard(): void
  function getTextLayout(
    text: string,
    options: { text_size: number; text_width: number; wrapped?: number }
  ): { width: number; height: number } | undefined
  const inputType: {
    CHAR: number
    NUM: number
    VOICE?: number
    [key: string]: number | undefined
  }
}
