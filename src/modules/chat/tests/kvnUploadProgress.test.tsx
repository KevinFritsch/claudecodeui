import assert from 'node:assert/strict';

import { render, screen } from '@testing-library/react';
import { afterEach, test, vi } from 'vitest';

import KvnComposerAttachments from '@/modules/chat/composer/KvnComposerAttachments';
import { uploadAttachmentFiles } from '@/modules/chat/utils/uploadAttachmentFiles';

// The shared setup sends uploads through `fetch`; this file tests the real thing.
vi.unmock('@/shared/kvnUploadFetch');

/** Heavy attachments used to leave the composer unchanged while they uploaded. */

const FILES = [new File(['x'.repeat(2048)], 'report.pdf', { type: 'application/pdf' })];

class FakeXhr {
  static last: FakeXhr;
  upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  status = 0;
  statusText = '';
  responseText = '';
  headers: Record<string, string> = {};
  constructor() { FakeXhr.last = this; }
  open() {}
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  getAllResponseHeaders() { return 'content-type: application/json\r\n'; }
  send() {}
}

afterEach(() => vi.unstubAllGlobals());

test('an upload reports its progress and returns what the server stored', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  const seen: number[] = [];
  const upload = uploadAttachmentFiles(FILES, 'request-1', (percent) => seen.push(percent));
  const xhr = FakeXhr.last;
  for (const loaded of [25, 25, 100]) xhr.upload.onprogress?.({ lengthComputable: true, loaded, total: 100 });
  xhr.status = 200;
  xhr.responseText = JSON.stringify({ attachments: [{ name: 'report.pdf' }] });
  xhr.onload?.();

  assert.deepEqual(await upload, [{ name: 'report.pdf' }]);
  assert.deepEqual(seen, [25, 100]);
  assert.equal(xhr.headers['X-Upload-Request-ID'], 'request-1');
  assert.equal('Content-Type' in xhr.headers, false, 'the browser sets the multipart boundary');
});

test('a lost connection is reported like any failed upload', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const upload = uploadAttachmentFiles(FILES, 'request-2', () => undefined);
  FakeXhr.last.onerror?.();
  await assert.rejects(upload, /Upload connection failed/);
});

test('files can be removed until they are being uploaded, then show how far they are', () => {
  const { rerender } = render(<KvnComposerAttachments files={FILES} onRemove={() => undefined} uploadPercent={null} />);
  assert.equal(screen.queryAllByRole('button', { name: 'Remove report.pdf' }).length, 1);
  assert.equal(screen.queryAllByRole('progressbar').length, 0);

  rerender(<KvnComposerAttachments files={FILES} onRemove={() => undefined} uploadPercent={43} />);
  assert.equal(screen.queryAllByRole('button', { name: 'Remove report.pdf' }).length, 0);
  assert.equal(screen.getByRole('progressbar').getAttribute('aria-valuenow'), '43');
  assert.equal(screen.queryAllByText('Uploading file…').length, 1);
});
