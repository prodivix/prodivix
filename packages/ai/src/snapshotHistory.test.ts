import { describe, expect, it } from 'vitest';
import { SnapshotHistory } from './snapshotHistory.js';
import type { WebsiteFile } from './types.js';

describe('SnapshotHistory', () => {
  it('supports push, current, list, undo, redo, and rollbackTo', () => {
    let tick = 0;
    const history = new SnapshotHistory({
      now: () => `2026-06-01T00:00:0${(tick += 1)}.000Z`,
    });

    expect(history.current()).toBeNull();
    expect(history.list()).toEqual([]);
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBeNull();

    const s1 = history.push({
      label: 'Initial generation',
      prompt: 'Build portfolio',
      files: [{ path: 'src/App.tsx', content: 'v1' }],
    });
    const s2 = history.push({
      label: 'Update hero headline',
      prompt: 'Change headline',
      files: [{ path: 'src/App.tsx', content: 'v2' }],
    });
    const s3 = history.push({
      label: 'Eval repair',
      files: [{ path: 'src/App.tsx', content: 'v3' }],
    });

    expect(s1.id).toBe('snap-1');
    expect(s2.id).toBe('snap-2');
    expect(s3.id).toBe('snap-3');
    expect(history.size).toBe(3);
    expect(history.current()?.files[0]?.content).toBe('v3');
    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);

    expect(history.undo()?.id).toBe('snap-2');
    expect(history.current()?.files[0]?.content).toBe('v2');
    expect(history.canRedo()).toBe(true);

    expect(history.undo()?.id).toBe('snap-1');
    expect(history.undo()).toBeNull();
    expect(history.current()?.id).toBe('snap-1');

    expect(history.redo()?.id).toBe('snap-2');
    expect(history.redo()?.id).toBe('snap-3');
    expect(history.redo()).toBeNull();

    const rolled = history.rollbackTo('snap-1');
    expect(rolled?.id).toBe('snap-1');
    expect(rolled?.files[0]?.content).toBe('v1');
    expect(history.current()?.id).toBe('snap-1');
    expect(history.rollbackTo('does-not-exist')).toBeNull();
    expect(history.current()?.id).toBe('snap-1');

    const s4 = history.push({
      label: 'New branch after rollback',
      files: [{ path: 'src/App.tsx', content: 'v4-branched' }],
    });
    expect(s4.id).toBe('snap-4');
    expect(history.list().map((snap) => snap.id)).toEqual(['snap-1', 'snap-4']);
    expect(history.canRedo()).toBe(false);
  });

  it('deep-clones files on input and output so snapshots stay immutable', () => {
    const history = new SnapshotHistory();
    const inputFiles: WebsiteFile[] = [
      { path: 'src/App.tsx', content: 'original' },
    ];

    const pushed = history.push({
      label: 'Baseline',
      files: inputFiles,
    });

    // Mutate caller input after push.
    inputFiles[0]!.content = 'mutated-input';
    inputFiles.push({ path: 'src/Extra.tsx', content: 'extra' });

    // Mutate returned snapshot from push, current, list, rollbackTo.
    pushed.files[0]!.content = 'mutated-push-return';

    const cur = history.current();
    expect(cur?.files).toEqual([{ path: 'src/App.tsx', content: 'original' }]);
    cur!.files[0]!.content = 'mutated-current';

    const listed = history.list();
    expect(listed[0]?.files).toEqual([
      { path: 'src/App.tsx', content: 'original' },
    ]);
    listed[0]!.files[0]!.content = 'mutated-list';

    const rolled = history.rollbackTo(pushed.id);
    expect(rolled?.files).toEqual([
      { path: 'src/App.tsx', content: 'original' },
    ]);
  });

  it('enforces maxSnapshots limit cleanly', () => {
    const history = new SnapshotHistory({ maxSnapshots: 2 });
    history.push({ label: '1', files: [{ path: 'a.html', content: '1' }] });
    history.push({ label: '2', files: [{ path: 'a.html', content: '2' }] });
    history.push({ label: '3', files: [{ path: 'a.html', content: '3' }] });

    expect(history.list().map((snap) => snap.label)).toEqual(['2', '3']);
    expect(history.current()?.label).toBe('3');
    expect(history.undo()?.label).toBe('2');
    expect(history.undo()).toBeNull();
  });
});
