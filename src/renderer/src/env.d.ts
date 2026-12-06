declare module '*.css'
declare const __APP_VERSION__: string
/** Which app this interface is built into. */
declare const __TARGET__: 'desktop' | 'android' | 'web'
/** True only in the static homepage build for GitHub Pages (no server). */
declare const __STATIC__: boolean
