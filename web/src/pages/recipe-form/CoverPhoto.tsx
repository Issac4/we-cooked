import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ImagePlus } from 'lucide-react';
import { photoUrl } from '@wecooked/shared';
import { formError, uploadPhoto } from '../../lib/api';
import { Alert, Button } from '../../components/ui';

export function CoverPhoto({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Each pick or removal starts a new round; an upload that finishes after a later one is ignored.
  const round = useRef(0);
  const upload = useMutation({
    mutationFn: ({ file }: { file: File; round: number }) => uploadPhoto(file),
    onSuccess: (u, vars) => {
      if (vars.round === round.current) onChange(u.id);
    },
  });
  const uploading = upload.isPending && upload.variables?.round === round.current;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-secondary font-semibold text-ink-2">Cover photo</span>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-[120px] w-[180px] items-center justify-center overflow-hidden rounded-xl border border-dashed border-line-strong bg-page text-muted">
          {value ? <img src={photoUrl(value, 'thumb')} alt="Cover photo preview" className="h-full w-full object-cover" /> : <ImagePlus size={28} aria-hidden="true" />}
        </div>
        <div className="flex flex-col gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate({ file, round: ++round.current });
              e.target.value = '';
            }}
          />
          <Button variant="secondary" busy={uploading} onClick={() => inputRef.current?.click()}>
            {uploading ? 'Uploading…' : value ? 'Replace photo' : 'Choose photo'}
          </Button>
          {value && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                round.current++;
                onChange(null);
              }}
            >
              Remove photo
            </Button>
          )}
        </div>
      </div>
      {upload.isError && upload.variables?.round === round.current && <Alert>{formError(upload.error)}</Alert>}
    </div>
  );
}
