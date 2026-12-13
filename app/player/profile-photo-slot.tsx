"use client";

import Image from "next/image";
import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import { uploadPlayerPhotoAction, type PlayerPhotoActionState } from "@/app/player/profile-actions";

const EMPTY: PlayerPhotoActionState = {};

function UploadButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Uploading…" : "Save photo"}</button>;
}

export function ProfilePhotoSlot({
  slot,
  initialUrl,
}: {
  slot: number;
  initialUrl: string | null;
}) {
  const [state, action, pending] = useActionState(uploadPlayerPhotoAction, EMPTY);
  const [preview, setPreview] = useState<{ url: string; savedAt: number | undefined } | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const imageUrl = preview && preview.savedAt === state.updatedAt ? preview.url : state.signedUrl ?? initialUrl;

  useEffect(() => {
    if (preview?.savedAt === state.updatedAt) return;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
  }, [preview?.savedAt, state.updatedAt]);
  useEffect(() => () => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
  }, []);

  function previewSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = file ? URL.createObjectURL(file) : null;
    setPreview(objectUrlRef.current ? { url: objectUrlRef.current, savedAt: state.updatedAt } : null);
  }

  return (
    <form action={action} className="wq-player-photo-card">
      <input type="hidden" name="slot" value={slot} />
      <p className="wq-player-photo-title">Photo {slot} <span>Required</span></p>
      <div className="wq-player-photo-preview">
        {imageUrl ? <Image src={imageUrl} alt={`Preview for photo ${slot}`} width={240} height={300} unoptimized /> : <span>No photo saved</span>}
      </div>
      <label className="wq-player-file-label" htmlFor={`player-photo-${slot}`}>
        {initialUrl || state.signedUrl ? "Replace photo" : "Choose photo"}
        <input
          key={state.updatedAt ?? "initial"}
          id={`player-photo-${slot}`}
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={previewSelection}
          required={!initialUrl && !state.signedUrl}
          disabled={pending}
        />
      </label>
      <p className="wq-auth-small">JPEG, PNG, or WebP · up to 5 MB</p>
      {state.error && <p role="alert" className="wq-admin-error">{state.error}</p>}
      {state.notice && <p role="status" className="wq-player-message">{state.notice}</p>}
      <UploadButton />
    </form>
  );
}

