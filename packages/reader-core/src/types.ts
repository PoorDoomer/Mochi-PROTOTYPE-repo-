/** Framework-free contracts shared by every Mochi reader surface. */

export type ReaderMode = "paged" | "vertical" | "webtoon";
export type ReadingDirection = "rtl" | "ltr";
export type ReaderKind = "manga" | "comic" | "epub" | "pdf" | "text";

export interface ReaderPageInfo {
  index: number;
  url?: string;
  width?: number;
  height?: number;
}

export interface PageRequestOptions {
  width?: number;
  spread?: boolean;
  signal?: AbortSignal;
}

/**
 * Uniform document contract implemented by remote manga, local CBZ/EPUB/PDF
 * and offline OPFS sources. UI shells depend only on this interface so a fork
 * can embed the engine with its own transport.
 */
export interface DocumentSource {
  readonly id: string;
  readonly kind: ReaderKind;
  pageCount(): number;
  pageUrl(index: number, options?: PageRequestOptions): string | undefined;
  pageInfo?(index: number): ReaderPageInfo | undefined;
  dispose?(): void;
}

export interface ReaderSessionSnapshot {
  page: number;
  pageCount: number;
  mode: ReaderMode;
  direction: ReadingDirection;
  spread: boolean;
  spreadOffset: boolean;
}
