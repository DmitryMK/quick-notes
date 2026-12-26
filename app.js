import { BaseApp } from '@zeppos/zml/base-app'

App(
  BaseApp({
    globalData: {
      launchParam: '',
    },
    onCreate(params) {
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
