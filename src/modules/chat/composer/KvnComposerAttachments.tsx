import { useEffect, useState } from 'react';
import { FileIcon, X } from 'lucide-react';

import { ImageLightbox } from '@/modules/chat/transcript/ChatMessageImages';
import { cn } from '@/shared/utils';

type KvnComposerAttachmentsProps = {
  files: File[];
  onRemove: (index: number) => void;
  /** How much of the files has been sent, 0 to 100; null while nothing is being sent. */
  uploadPercent: number | null;
};

const formatSize = (size: number) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

function Attachment({ file, onRemove, isUploading }: { file: File; onRemove: () => void; isUploading: boolean }) {
  // Address of the local image, while this thumbnail is shown.
  const [preview, setPreview] = useState<string>();
  // Whether the image is open full size.
  const [isExpanded, setIsExpanded] = useState(false);
  const isImage = file.type.startsWith('image/');

  useEffect(() => {
    if (!isImage) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);

  return (
    <div className="group/file relative max-w-full">
      <div className={cn('transition-opacity', isUploading && 'opacity-50')}>
        {isImage ? (
          // The whole image on a lighter ground with a clear edge: a dark
          // screenshot cropped to a square was lost in the dark box.
          <button
            type="button"
            onClick={() => preview && setIsExpanded(true)}
            aria-label={`Expand ${file.name}`}
            className="flex h-28 min-w-20 max-w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-xl border border-foreground/25 bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {preview && <img src={preview} alt={file.name} className="max-h-full max-w-[min(20rem,100%)] object-contain" />}
          </button>
        ) : (
          <div className="flex h-14 w-60 max-w-full items-center gap-3 rounded-xl border border-foreground/15 bg-foreground/5 px-3">
            <FileIcon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-foreground" title={file.name}>{file.name}</p>
              <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
            </div>
          </div>
        )}
      </div>
      {!isUploading && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${file.name}`}
          className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-input bg-popover text-foreground transition-opacity hover:bg-accent focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/file:opacity-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
      {isExpanded && preview && (
        <ImageLightbox src={preview} alt={file.name} onClose={() => setIsExpanded(false)} />
      )}
    </div>
  );
}

/**
 * Rendered by chat's ChatComposer above the text: the files going with the
 * message and, once it is sent, how far their upload is. Used instead of
 * upstream's ComposerAttachment, which stays untouched next to it.
 */
export default function KvnComposerAttachments({ files, onRemove, uploadPercent }: KvnComposerAttachmentsProps) {
  const isUploading = uploadPercent !== null;
  const totalSize = files.reduce((total, file) => total + file.size, 0);

  return (
    <div className="px-1 pt-1">
      <div className="flex flex-wrap gap-2.5">
        {files.map((file, index) => (
          <Attachment
            key={`${file.name}-${file.lastModified}-${index}`}
            file={file}
            onRemove={() => onRemove(index)}
            isUploading={isUploading}
          />
        ))}
      </div>

      {isUploading && (
        <div className="mt-3">
          <div className="flex items-center gap-2.5 text-[13px]" role="status">
            <span className="kvn-spinner" aria-hidden />
            <span className="font-medium text-foreground">
              {/* All sent: the server is storing the files and starting the message. */}
              {uploadPercent < 100 ? `Uploading ${files.length === 1 ? 'file' : `${files.length} files`}…` : 'Sending…'}
            </span>
            <span className="text-muted-foreground">{formatSize(totalSize)}</span>
            <span className="ml-auto tabular-nums text-muted-foreground">{uploadPercent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadPercent}
            className="mt-2 h-1 overflow-hidden rounded-full bg-foreground/10"
          >
            <div className="h-full rounded-full bg-foreground transition-[width] duration-200" style={{ width: `${uploadPercent}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
