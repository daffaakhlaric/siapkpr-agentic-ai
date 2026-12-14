/** Keep the PDF parser's worker resolution in its installed Node package. OCR lokal (tesseract.js) memakai worker thread dan modul native. */
export default {
  serverExternalPackages: ['pdfjs-dist', 'tesseract.js', '@napi-rs/canvas', 'sharp'],
  // Portal rumah demo Bank BRI: halaman statis di public/portalbri.html, dibuka di /portalbri.
  async rewrites() {
    return [{ source: '/portalbri', destination: '/portalbri.html' }, { source: '/portalbri/:path*', destination: '/portalbri.html' }];
  },
};
