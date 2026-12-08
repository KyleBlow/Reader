import { Component, ElementRef, HostListener, OnDestroy, effect, input, output, signal, viewChild } from "@angular/core";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { type Block, extractPageBlocks } from "../extraction/page-extractor";

// The worker file is copied to /pdfjs by angular.json; the CSP allows it via `worker-src 'self'`.
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs/pdf.worker.min.mjs", document.baseURI).href;

/** Shows one page of a PDF at a time, fitted to the available width. */
@Component({
  selector: "app-page-view",
  templateUrl: "./page-view.component.html",
  styleUrl: "./page-view.component.css",
})
export class PageViewComponent implements OnDestroy {
  /** The PDF file contents. */
  public readonly bytes = input.required<Uint8Array>();
  /** Page to open on (clamped to the document's range). */
  public readonly startPage = input(1);
  /** Emits the new page number whenever the reader turns the page. */
  public readonly pageChange = output<number>();

  protected readonly pageNumber = signal(1);
  protected readonly pageCount = signal(0);
  protected readonly error = signal<string | null>(null);
  /** Spike: "reader" shows the page's extracted text instead of the PDF page. */
  protected readonly mode = signal<"page" | "reader">("page");
  protected readonly blocks = signal<Block[]>([]);
  private readonly reader = viewChild<ElementRef<HTMLElement>>("reader");

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>("canvas");
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>("stage");

  private task: PDFDocumentLoadingTask | null = null;
  private doc: PDFDocumentProxy | null = null;
  private renderTask: RenderTask | null = null;
  /** Bumped by every render() call so an older, superseded call can tell it should give up. */
  private renderGeneration = 0;
  private resizeObserver: ResizeObserver | null = null;
  private lastWidth = 0;

  public constructor() {
    effect(() => {
      const bytes = this.bytes();
      void this.load(bytes);
    });
  }

  public ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.renderGeneration++; // stops any render() still waiting from drawing after we're gone
    this.renderTask?.cancel();
    void this.task?.destroy();
  }

  @HostListener("window:keydown", ["$event"])
  protected onKey(event: KeyboardEvent): void {
    if (event.key === "ArrowRight" || event.key === "PageDown") this.go(1);
    else if (event.key === "ArrowLeft" || event.key === "PageUp") this.go(-1);
    else return;
    event.preventDefault();
  }

  protected toggleMode(): void {
    this.mode.update((mode) => (mode === "page" ? "reader" : "page"));
    // The canvas was hidden (zero width) while in reader mode, so the resize observer redraws it.
    void this.loadBlocks();
  }

  /** Extracts the current page's text into paragraphs for reader view. */
  private async loadBlocks(): Promise<void> {
    const doc = this.doc;
    if (!doc || this.mode() !== "reader") return;
    const pageNumber = this.pageNumber();
    const page = await doc.getPage(pageNumber);
    const blocks = await extractPageBlocks(page);
    if (pageNumber !== this.pageNumber()) return; // the reader moved on while we were waiting
    this.blocks.set(blocks);
  }

  protected go(delta: number): void {
    const next = this.pageNumber() + delta;
    if (next < 1 || next > this.pageCount()) return;
    this.pageNumber.set(next);
    this.pageChange.emit(next);
    this.stage().nativeElement.scrollTop = 0;
    const reader = this.reader()?.nativeElement;
    if (reader) reader.scrollTop = 0;
    void this.render();
    void this.loadBlocks();
  }

  private async load(bytes: Uint8Array): Promise<void> {
    this.error.set(null);
    try {
      await this.task?.destroy();
      // PDF.js transfers the buffer to its worker, so hand it a copy.
      this.task = pdfjs.getDocument({ data: bytes.slice() });
      this.doc = await this.task.promise;
      this.pageCount.set(this.doc.numPages);
      this.pageNumber.set(Math.min(Math.max(this.startPage(), 1), this.doc.numPages));
      this.watchWidth();
      await this.render();
    } catch (err) {
      this.error.set(`Couldn't read this PDF: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Re-render when the window is resized so the page keeps fitting the width. */
  private watchWidth(): void {
    if (this.resizeObserver) return;
    this.resizeObserver = new ResizeObserver(() => {
      const width = this.stage().nativeElement.clientWidth;
      if (width !== this.lastWidth) void this.render();
    });
    this.resizeObserver.observe(this.stage().nativeElement);
  }

  /**
   * PDF.js allows one render() per canvas at a time, and this is called from overlapping
   * places (load, resize, page turns). So: latest call wins, and await the cancelled task.
   */
  private async render(): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    const generation = ++this.renderGeneration;

    const previous = this.renderTask;
    if (previous) {
      previous.cancel();
      await previous.promise.catch(() => undefined); // cancellation rejects; that's expected
      if (generation !== this.renderGeneration) return;
    }

    const page = await doc.getPage(this.pageNumber());
    if (generation !== this.renderGeneration) return;
    const width = this.stage().nativeElement.clientWidth;
    this.lastWidth = width;
    if (width === 0) return;

    const base = page.getViewport({ scale: 1 });
    const cssScale = width / base.width;
    const outputScale = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: cssScale * outputScale });

    const canvas = this.canvas().nativeElement;
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width / outputScale)}px`;
    canvas.style.height = `${Math.floor(viewport.height / outputScale)}px`;

    const task = page.render({ canvas, viewport });
    this.renderTask = task;
    try {
      await task.promise;
    } catch (err) {
      // A newer render cancelling this one is normal.
      if (!(err instanceof Error && err.name === "RenderingCancelledException")) {
        this.error.set(`Couldn't draw this page: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}
