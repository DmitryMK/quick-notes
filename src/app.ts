import { BaseApp } from '@zeppos/zml/base-app'

App(
  BaseApp({
    globalData: {
      launchParam: '',
      notesViewMode: 'notes',
    } as { launchParam: string; notesViewMode: string; messaging: any },
    onCreate(params: unknown) {
      this.globalData.launchParam =
        typeof params === 'string'
          ? params
          : params
            ? JSON.stringify(params)
            : ''
    },
    onDestroy() {},
  })
)
