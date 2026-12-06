import { Component, OnInit, inject, signal } from "@angular/core";
import { invoke } from "@tauri-apps/api/core";
import { PageViewComponent } from "./page-view/page-view.component";
import { BookFileService } from "./services/book-file.service";
import { StorageService } from "./services/storage.service";

@Component({
  selector: "app-root",
  imports: [PageViewComponent],
  templateUrl: "./app.component.html",
  styleUrl: "./app.component.css",
})
export class AppComponent implements OnInit {
  private readonly bookFiles = inject(BookFileService);
  private readonly storage = inject(StorageService);
  private currentBookId: number | null = null;

  protected readonly coreStatus = signal("Connecting to app core…");
  protected readonly busy = signal(false);
  /** Contents of the PDF being read, or null on the start page. */
  protected readonly pdfBytes = signal<Uint8Array | null>(null);
  /** Page to open the current PDF on (its saved position). */
  protected readonly startPage = signal(1);
  /** Error from the last open attempt, shown on the start page. */
  protected readonly openResult = signal<{ text: string; isError: boolean } | null>(null);

  public ngOnInit(): void {
    // Round-trip to Rust to confirm the UI ↔ core bridge works.
    invoke<string>("app_version")
      .then((version) => this.coreStatus.set(`Core connected · v${version}`))
      .catch(() => this.coreStatus.set("Core not reachable (running outside Tauri?)"));
  }

  protected onPageChange(page: number): void {
    if (this.currentBookId === null) return;
    this.storage.savePage(this.currentBookId, page).catch((err) => console.error("Couldn't save position", err));
  }

  protected async openPdf(): Promise<void> {
    this.busy.set(true);
    try {
      const book = await this.bookFiles.pickAndImport();
      if (!book) return; // cancelled: keep whatever was shown before
      this.openResult.set(null);
      const stored = await this.storage.registerBook(book);
      const bytes = await this.bookFiles.readStored(book.storedPath);
      this.currentBookId = stored.id;
      this.startPage.set(stored.lastPage);
      this.pdfBytes.set(bytes);
    } catch (err) {
      // Plugin errors arrive as plain strings, our own as Error objects.
      const reason = err instanceof Error ? err.message : String(err);
      this.openResult.set({ text: `Couldn't open that file: ${reason}`, isError: true });
    } finally {
      this.busy.set(false);
    }
  }
}
