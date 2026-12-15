import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PageImagePayload } from "../types";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfDocumentHandle {
  fileName: string;
  fileSizeBytes: number;
  numPages: number;
  doc: pdfjsLib.PDFDocumentProxy;
}

export interface PdfExtractionResult {
  text: string;
  images: PageImagePayload[];
  extractedPagesCount: number;
  usedOcrFallback: boolean;
}

export async function loadPdfMetadata(file: File): Promise<PdfDocumentHandle> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });
  const doc = await loadingTask.promise;
  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    numPages: doc.numPages,
    doc,
  };
}

export async function extractPdfRange(
  handle: PdfDocumentHandle,
  fromPage: number,
  toPage: number,
  onProgress?: (current: number, total: number, statusText: string) => void
): Promise<PdfExtractionResult> {
  const start = Math.max(1, Math.min(handle.numPages, Math.floor(fromPage)));
  const end = Math.max(start, Math.min(handle.numPages, Math.floor(toPage)));
  const cappedEnd = Math.min(end, start + 39); // Cap to 40 pages per extraction batch for crisp speed
  const totalToProcess = cappedEnd - start + 1;

  const textChunks: string[] = [];
  let nonWhitespaceChars = 0;

  for (let p = start; p <= cappedEnd; p++) {
    onProgress?.(p - start + 1, totalToProcess, `جاري قراءة صفحة ${p} من ${cappedEnd}...`);
    const page = await handle.doc.getPage(p);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    if (pageText) {
      nonWhitespaceChars += pageText.replace(/\s/g, "").length;
      textChunks.push(`--- صفحة ${p} ---\n${pageText}`);
    }

    // Yield to UI event loop so 500+ page books never freeze the interface
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const combinedText = textChunks.join("\n\n");
  const avgCharsPerPage = nonWhitespaceChars / Math.max(1, totalToProcess);
  const images: PageImagePayload[] = [];
  let usedOcrFallback = false;

  // If the PDF range appears to be scanned images (very sparse text layer), render up to 6 pages as fast-upload images
  if (avgCharsPerPage < 45) {
    usedOcrFallback = true;
    const scanEnd = Math.min(cappedEnd, start + 5);
    const scanTotal = scanEnd - start + 1;

    for (let p = start; p <= scanEnd; p++) {
      onProgress?.(
        p - start + 1,
        scanTotal,
        `تم اكتشاف صفحات مصورة — جاري تجهيز صفحة ${p} للقراءة الذكية...`
      );
      const page = await handle.doc.getPage(p);
      const viewport = page.getViewport({ scale: 1.15 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
        const base64 = dataUrl.split(",")[1] || "";
        if (base64) {
          images.push({
            pageNumber: p,
            mimeType: "image/jpeg",
            data: base64,
          });
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return {
    text: combinedText,
    images,
    extractedPagesCount: totalToProcess,
    usedOcrFallback,
  };
}

export async function readImageFilesAsPayloads(files: FileList | File[]): Promise<PageImagePayload[]> {
  const list = Array.from(files).slice(0, 12);
  const results: PageImagePayload[] = [];

  for (const file of list) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
      reader.readAsDataURL(file);
    });

    // Resize large phone photos cleanly so payload stays fast
    const compressed = await new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.84));
        } else {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });

    const base64 = compressed.split(",")[1] || "";
    if (base64) {
      results.push({
        mimeType: "image/jpeg",
        data: base64,
      });
    }
  }

  return results;
}
