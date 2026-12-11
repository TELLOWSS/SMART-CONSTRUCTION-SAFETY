import { signaturePlacement } from '../utils/signaturePlacement';
import React from 'react';
import type { SignatureStyle } from '../types';

interface Props { role?: 'manager' | 'safetyManager'; name: string; image?: string; style?: SignatureStyle; }

export function ReportSignature({ name, image, style, role }: Props) {
  const {x,y,degrees,scale} = signaturePlacement(style);
  const Wrap = role ? 'button' : 'span';
  return <Wrap className="report-signature" type={role ? 'button' : undefined} data-signature-role={role} aria-label={role ? name + ' 서명 편집' : undefined}>
    <span>{name}</span><span className="report-stamp">{!image && '(인)'}
      {image && <img src={image} alt={name + ' 서명'} style={{
        transform: 'translate(calc(-50% + ' + x + 'px), calc(-50% + ' + y + 'px)) rotate(' + degrees + 'deg) scale(' + scale + ')'
      }}/>}
    </span>
  </Wrap>;
}

