export type Key = string;
type PageEntry = { key: Key; title: string; group: string; movable?: string[]; noCover?: boolean; ownerOnly?: boolean };
export function pagesFor(session: {owner: boolean}): PageEntry[];
export function sectionPreview(block: Block): {label: string; texts: string[]; flags: string};
export function usesSections(key: Key): boolean;
export type Api = (path: string, options?: { method?: string; data?: unknown }) => Promise<unknown>;
export type Block = {
  showBlock?: boolean; tone?: string; onTap?: string;
  type: string; title?: string; subtitle?: string; text?: string; label?: string;
  all?: string; hosted?: string; joined?: string; emptyTitle?: string; emptyText?: string;
  joinedEmptyTitle?: string; joinedEmptyText?: string; density?: string;
  showTime?: boolean; showMembers?: boolean; showPlace?: boolean;
};
type Spec = { pageKey: Key; schemaVersion: number; blocks: Block[] };
type Revision = { revision: number; cover: string; note: string; author: string; savedAt: number; restoredFrom?: number; spec: Spec };
type Release = { revision: number; releaseId: number; approvedBy: string; publishedAt: number };
export type Studio = {
  key: Key; compareId?: number; selected: Revision; revisions: Revision[]; releases: Release[]; live: Revision;
  image: string; source: string; cover: string; note: string;
};
export type Operation = 'save' | 'publish' | 'restore';
export const pages: PageEntry[];
export function open(api: Api, key: Key, revision?: number, history?: Studio): Promise<Studio>;
export function inspect(view: Studio): {
  old: boolean; dirty: boolean; spec?: Spec; contract?: number; actions: string[];
  error: string; changes: { path: string; before: string; after: string }[];
  canSave: boolean; canPublish: boolean;
};
export function submit(api: Api, view: Studio, operation: Operation): Promise<{revision: number}>;
export function upload(api: Api, key: Key, image: string): Promise<{cover: string; image: string}>;
