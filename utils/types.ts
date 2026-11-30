export interface Note {
  id: string;
  pageKey: string;
  quote: string;
  prefix: string;
  suffix: string;
  note: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  title: string;
}

export interface Settings {
  highlightColor: string;
  showBadge: boolean;
}

export interface ExportFile {
  version: 1;
  exportedAt: number;
  notes: Note[];
}
