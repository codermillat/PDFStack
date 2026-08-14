// Assertion-only check: N JPEGs in -> PDF with N pages out. No test framework.
// Run with: node tests/pdf.test.mjs
//
// Uses a hand-encoded 1x1 white JPEG blob. Tiny, deterministic, no native deps.

import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";

// 1x1 white JPEG, base64. ~125 bytes decoded.
const TINY_JPEG_B64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAr/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+AB//Z";

function b64ToArrayBuffer(b64) {
  const bin = Buffer.from(b64, "base64");
  return bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
}

async function buildPdf(jpegs) {
  const pdf = await PDFDocument.create();
  for (const bytes of jpegs) {
    const img = await pdf.embedJpg(bytes);
    const { width, height } = img.scale(1);
    const page = pdf.addPage([width, height]);
    page.drawImage(img, { x: 0, y: 0, width, height });
  }
  const u8 = await pdf.save();
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

const jpeg = b64ToArrayBuffer(TINY_JPEG_B64);

for (const n of [1, 3, 8]) {
  const inputs = Array.from({ length: n }, () => jpeg);
  const out = await buildPdf(inputs);
  const reloaded = await PDFDocument.load(out);
  assert.equal(reloaded.getPageCount(), n, `expected ${n} pages, got ${reloaded.getPageCount()}`);
  assert.ok(out.byteLength > 0, "PDF bytes must be non-empty");
  assert.equal(out.byteLength < 1024 * 1024, true, `PDF for ${n} pages should be < 1 MB`);
  console.log(`ok: ${n} jpeg(s) -> ${out.byteLength} bytes, ${reloaded.getPageCount()} pages`);
}

console.log("all pdf asserts passed");
