import { qrLibrary } from './qr-vendor.js';

export function qrSvg(text) {
  const { QrCode } = qrLibrary;
  const code = QrCode.encodeText(text, QrCode.Ecc.MEDIUM);
  const border = 4;
  const size = code.size + border * 2;
  let path = '';
  for (let y = 0; y < code.size; y += 1) {
    for (let x = 0; x < code.size; x += 1) {
      if (code.getModule(x, y)) path += 'M' + (x + border) + ' ' + (y + border) + 'h1v1h-1z';
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size +
    '" role="img" aria-label="Join QR code" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#161326" d="' + path + '"/></svg>';
}
