/** Data model for Notebooks: source-grounded chat over the user's own material. */

export type SourceKind = 'text' | 'file' | 'pdf' | 'url';

export interface Notebook {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Id of the matching notebook on a self-hosted Open Notebook, once synced. */
  remoteId?: string;
}

export interface Source {
  id: string;
  notebookId: string;
  title: string;
  kind: SourceKind;
  /** File name or URL the text came from. */
  origin?: string;
  /** Full extracted text. Chunk offsets index into this string. */
  text: string;
  /** Offset in `text` where each PDF page starts (index 0 = page 1). */
  pageStarts?: number[];
  /** Disabled sources stay in the notebook but are ignored by chat. */
  enabled: boolean;
  chunkCount: number;
  createdAt: number;
}

export interface Chunk {
  id: string;
  sourceId: string;
  index: number;
  /** `source.text.slice(start, end) === text` */
  start: number;
  end: number;
  text: string;
  page?: number;
}

/** A passage handed to the model; `n` is the number it can cite as [n]. */
export interface Passage {
  n: number;
  chunk: Chunk;
  sourceTitle: string;
}

export interface Citation {
  /** Display number, renumbered by order of first appearance in the answer. */
  n: number;
  sourceId: string;
  sourceTitle: string;
  chunkId: string;
  start: number;
  end: number;
  page?: number;
  /** The cited passage text, kept so the citation still works if the source is later deleted. */
  quote: string;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  /** Assistant turn produced without the model (AI unavailable): raw retrieved passages. */
  retrievalOnly?: boolean;
  createdAt: number;
}

export interface NotebookChat {
  notebookId: string;
  turns: ChatTurn[];
}
