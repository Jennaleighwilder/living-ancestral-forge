"use client";

import { useState } from "react";

export function LinkedFilm({ src, poster, title }: Readonly<{
  src: string;
  poster: string;
  title: string;
}>) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="status">The supplementary film is unavailable. The verified event and authored still states remain.</p>;
  return (
    <figure className="linked-film">
      <video controls preload="metadata" poster={poster} onError={() => setFailed(true)} aria-label={title}>
        <source src={src} />
      </video>
      <figcaption>{title} · supplementary view; it cannot advance the Forge.</figcaption>
    </figure>
  );
}
