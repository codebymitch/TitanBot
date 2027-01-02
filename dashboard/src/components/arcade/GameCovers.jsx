import React from 'react';

function CapsuleImg({ src, alt }) {
  return (
    <img
      src={src}
      alt={alt}
      className="fa-cover-svg"
      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      loading="eager"
    />
  );
}

export function FallenAscensionCover() {
  return <CapsuleImg src="/games/covers/fallen-ascension.svg" alt="Fallen Ascension 3D cover" />;
}

export function AstrayCover() {
  return <CapsuleImg src="/games/covers/astray.svg" alt="Astray 3D cover" />;
}

export function HextrisCover() {
  return <CapsuleImg src="/games/covers/hextris.svg" alt="Hextris cover" />;
}

export function ChessCover() {
  return <CapsuleImg src="/games/covers/chess.svg" alt="Chess cover" />;
}

export function Game2048Cover() {
  return <CapsuleImg src="/games/covers/2048.svg" alt="2048 cover" />;
}

export const COVER_BY_ID = {
  'fallen-ascension': FallenAscensionCover,
  astray: AstrayCover,
  hextris: HextrisCover,
  chess: ChessCover,
  '2048': Game2048Cover,
};
