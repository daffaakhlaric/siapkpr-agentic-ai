/** Keep the PDF parser's worker resolution in its installed Node package. OCR lokal (tesseract.js) memakai worker thread dan modul native. */
export default {
  serverExternalPackages: ['pdfjs-dist', 'tesseract.js', '@napi-rs/canvas', 'sharp'],
  // Portal rumah demo Bank BRI dan BTN: halaman statis di public/portalbri.html dan portalbtn.html (dibuat scripts/make-portalbtn.mjs), dibuka di /portalbri dan /portalbtn.
  async rewrites() {
    return [{ source: '/portalbri', destination: '/portalbri.html' }, { source: '/portalbri/:path*', destination: '/portalbri.html' }, { source: '/portalbtn', destination: '/portalbtn.html' }, { source: '/portalbtn/:path*', destination: '/portalbtn.html' }];
  },
};
