import type {
  SnapshotHistoryOptions,
  SnapshotPushInput,
  WebsiteFile,
  WebsiteSnapshot,
} from './types.js';

const cloneFiles = (files: readonly WebsiteFile[]): WebsiteFile[] =>
  files.map((file) => ({
    path: file.path,
    content: file.content,
  }));

const cloneSnapshot = (snapshot: WebsiteSnapshot): WebsiteSnapshot => {
  const cloned: WebsiteSnapshot = {
    id: snapshot.id,
    label: snapshot.label,
    createdAt: snapshot.createdAt,
    files: cloneFiles(snapshot.files),
  };
  if (snapshot.prompt !== undefined) {
    cloned.prompt = snapshot.prompt;
  }
  return cloned;
};

const resolveTimestamp = (now?: () => Date | string): string => {
  if (!now) {
    return new Date().toISOString();
  }
  const value = now();
  return typeof value === 'string' ? value : value.toISOString();
};

/**
 * Immutable linear snapshot history with instant `rollbackTo`, `undo`, and `redo`.
 * All files are deep-cloned on both write and read so caller mutations can never
 * corrupt historical snapshots.
 */
export class SnapshotHistory {
  private snapshots: WebsiteSnapshot[] = [];
  private cursor = -1;
  private sequence = 0;
  private readonly maxSnapshots?: number;
  private readonly now?: () => Date | string;

  constructor(options?: SnapshotHistoryOptions) {
    if (options?.maxSnapshots !== undefined) {
      if (!Number.isInteger(options.maxSnapshots) || options.maxSnapshots < 1) {
        throw new RangeError(
          'SnapshotHistory maxSnapshots must be a positive integer.'
        );
      }
      this.maxSnapshots = options.maxSnapshots;
    }
    if (options?.now !== undefined) {
      this.now = options.now;
    }
  }

  get size(): number {
    return this.snapshots.length;
  }

  get currentIndex(): number {
    return this.cursor;
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor >= 0 && this.cursor < this.snapshots.length - 1;
  }

  push(input: SnapshotPushInput): WebsiteSnapshot {
    if (this.cursor < this.snapshots.length - 1) {
      this.snapshots = this.snapshots.slice(0, this.cursor + 1);
    }

    this.sequence += 1;
    const id =
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : `snap-${this.sequence}`;

    const entry: WebsiteSnapshot = {
      id,
      label: input.label,
      createdAt: input.createdAt ?? resolveTimestamp(this.now),
      files: cloneFiles(input.files),
    };
    if (input.prompt !== undefined) {
      entry.prompt = input.prompt;
    }

    this.snapshots.push(entry);
    this.cursor = this.snapshots.length - 1;

    if (
      this.maxSnapshots !== undefined &&
      this.snapshots.length > this.maxSnapshots
    ) {
      const overflow = this.snapshots.length - this.maxSnapshots;
      this.snapshots = this.snapshots.slice(overflow);
      this.cursor = Math.max(0, this.cursor - overflow);
    }

    return cloneSnapshot(entry);
  }

  current(): WebsiteSnapshot | null {
    if (this.cursor < 0 || this.cursor >= this.snapshots.length) {
      return null;
    }
    const entry = this.snapshots[this.cursor];
    return entry ? cloneSnapshot(entry) : null;
  }

  list(): WebsiteSnapshot[] {
    return this.snapshots.map(cloneSnapshot);
  }

  rollbackTo(id: string): WebsiteSnapshot | null {
    const targetIndex = this.snapshots.findIndex(
      (snapshot) => snapshot.id === id
    );
    if (targetIndex === -1) {
      return null;
    }
    this.cursor = targetIndex;
    const entry = this.snapshots[this.cursor];
    return entry ? cloneSnapshot(entry) : null;
  }

  undo(): WebsiteSnapshot | null {
    if (!this.canUndo()) {
      return null;
    }
    this.cursor -= 1;
    const entry = this.snapshots[this.cursor];
    return entry ? cloneSnapshot(entry) : null;
  }

  redo(): WebsiteSnapshot | null {
    if (!this.canRedo()) {
      return null;
    }
    this.cursor += 1;
    const entry = this.snapshots[this.cursor];
    return entry ? cloneSnapshot(entry) : null;
  }

  clear(): void {
    this.snapshots = [];
    this.cursor = -1;
  }
}
