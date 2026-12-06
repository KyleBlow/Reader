import { Injectable } from "@angular/core";
import { open } from "@tauri-apps/plugin-dialog";
import { BaseDirectory, exists, mkdir, readFile, writeFile } from "@tauri-apps/plugin-fs";

/** Result of importing a PDF into the app's own storage. */
export interface ImportedBook {
  /** SHA-256 of the file contents (hex). Identifies the book regardless of its name or location. */
  hash: string;
  /** Where the copy lives, relative to the app data folder (e.g. "books/<hash>.pdf"). */
  storedPath: string;
  /** File name the user picked, for display until real titles exist. */
  originalName: string;
  sizeBytes: number;
  /** True if this exact file had been imported before, so nothing was written. */
  alreadyImported: boolean;
}

const BOOKS_DIR = "books";
const APP_DATA = { baseDir: BaseDirectory.AppData };

/**
 * All file access for books goes through here (plan section 4), so components
 * never talk to the Tauri fs/dialog plugins directly.
 */
@Injectable({ providedIn: "root" })
export class BookFileService {
  /**
   * Shows the native file picker and copies the chosen PDF into app data,
   * named by its content hash. Returns null if the user cancels.
   */
  public async pickAndImport(): Promise<ImportedBook | null> {
    const picked = await open({
      title: "Open PDF",
      multiple: false,
      directory: false,
      filters: [{ name: "PDF documents", extensions: ["pdf"] }],
    });
    if (!picked) return null;

    // The dialog grants fs access to just this one picked file.
    const bytes = await readFile(picked);
    if (!looksLikePdf(bytes)) {
      throw new Error("That file doesn't look like a PDF.");
    }

    const hash = await sha256Hex(bytes);
    const storedPath = `${BOOKS_DIR}/${hash}.pdf`;

    await mkdir(BOOKS_DIR, { ...APP_DATA, recursive: true });
    const alreadyImported = await exists(storedPath, APP_DATA);
    if (!alreadyImported) {
      await writeFile(storedPath, bytes, APP_DATA);
    }

    return {
      hash,
      storedPath,
      originalName: picked.split(/[\\/]/).pop() ?? picked,
      sizeBytes: bytes.byteLength,
      alreadyImported,
    };
  }

  /** Reads a stored copy (path as in {@link ImportedBook.storedPath}) back from app data. */
  public readStored(storedPath: string): Promise<Uint8Array> {
    return readFile(storedPath, APP_DATA);
  }
}

/** PDFs start with "%PDF-", which the spec allows anywhere in the first 1024 bytes. */
function looksLikePdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
