// Assemble a PDF from an ordered list of JPEG byte arrays. Each JPEG becomes
// one page sized to the image. No decode + re-encode — JPEG is embedded directly
// via pdf-lib, which is what keeps the 8-page build inside the 10 ms CPU budget.

import { PDFDocument } from "pdf-lib";

export async function buildPdf(jpegs: ArrayBuffer[]): Promise<ArrayBuffer> {
  const pdf = await PDFDocument.create();
  for (const bytes of jpegs) {
    const img = await pdf.embedJpg(bytes);
    const { width, height } = img.scale(1);
    const page = pdf.addPage([width, height]);
    page.drawImage(img, { x: 0, y: 0, width, height });
  }
  const u8 = await pdf.save();
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}
