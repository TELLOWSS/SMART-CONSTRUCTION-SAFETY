import { comparePhotoDates } from '../utils/photoOrder';
import type { PhotoDateOrder } from '../types';
import React from 'react';
import type { PhotoEvidence } from '../types';

interface Props { order?: PhotoDateOrder; photos: PhotoEvidence[]; title: string; site: string; month: string; }

export function EvidenceSheets({ photos, title, order }: Props) {
  const ordered = React.useMemo(() => [...photos].sort((a,b) => comparePhotoDates(a.date,b.date,order)), [photos,order]);
  return <div data-section="photos" data-title={title}>
    {ordered.map((photo, i) => <figure className="photo-card" key={photo.id}>
      <div className="photo-frame"><img src={photo.fileUrl} alt={photo.category} /></div>
      <figcaption><strong>{String(i + 1).padStart(2,'0')}　{photo.category}</strong>
        <p>{photo.description || '작업내용 미입력'}</p>
        <small>{[photo.location, photo.date].filter(Boolean).join(' · ')}</small>
      </figcaption>
    </figure>)}
  </div>;
}

