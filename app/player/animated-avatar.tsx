"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { PLAYER_AVATAR_FRAME_DURATIONS_MS } from "@/app/player/profile-constants";

export function AnimatedAvatar({
  photos,
  label = "Animated player avatar preview",
}: {
  photos: Array<string | null>;
  label?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [frameState, setFrameState] = useState<{ key: string; frame: number }>({ key: "", frame: 0 });
  const [visible, setVisible] = useState(false);
  const [preloadState, setPreloadState] = useState<{ key: string; failed: boolean } | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const readyPhotos = photos.length === 4 && photos.every((photo) => Boolean(photo));
  const photosKey = readyPhotos ? (photos as string[]).join("|") : "";
  const frame = frameState.key === photosKey ? frameState.frame : 0;
  const loaded = preloadState?.key === photosKey;
  const loadFailed = preloadState?.key === photosKey && preloadState.failed;

  useEffect(() => {
    if (!readyPhotos) return;
    let cancelled = false;
    const urls = photosKey.split("|");
    Promise.all(urls.map((src) => new Promise<boolean>((resolve) => {
      const image = new window.Image();
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = src;
    }))).then((results) => {
      if (cancelled) return;
      setPreloadState({ key: photosKey, failed: results.some((result) => !result) });
    });
    return () => { cancelled = true; };
  }, [photosKey, readyPhotos]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: 0.15 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!readyPhotos || !loaded || loadFailed || !visible || reducedMotion) return;
    const timer = setTimeout(() => setFrameState({ key: photosKey, frame: (frame + 1) % 4 }), PLAYER_AVATAR_FRAME_DURATIONS_MS[frame]);
    return () => clearTimeout(timer);
  }, [frame, loaded, loadFailed, photosKey, readyPhotos, reducedMotion, visible]);

  const currentPhoto = readyPhotos && !loadFailed ? photos[frame] : null;
  return (
    <div ref={rootRef} className="wq-player-avatar" aria-label={label}>
      {currentPhoto ? (
        <Image src={currentPhoto} alt={`${label}, frame ${frame + 1} of 4`} width={400} height={500} unoptimized priority />
      ) : (
        <span className="wq-player-avatar-empty">Upload all four photos to preview your avatar.</span>
      )}
      {readyPhotos && loaded && reducedMotion ? (
        <span className="wq-player-avatar-note">Animation paused for reduced motion.</span>
      ) : null}
    </div>
  );
}

