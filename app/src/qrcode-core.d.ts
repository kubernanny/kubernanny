/** qrcode's encoder without its renderers, which need Node (see src/app/core/qr-path.ts); the types are those of `qrcode`. */
declare module 'qrcode/lib/core/qrcode' {
  export { create } from 'qrcode';
}
