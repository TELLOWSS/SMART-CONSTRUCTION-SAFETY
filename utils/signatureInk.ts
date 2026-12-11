// Keep the original ink pixels available for subsequent non-destructive adjustments.
export function signatureCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export async function readInk(source: string): Promise<ImageData> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const ratio = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = signatureCanvas(Math.max(1, Math.round(image.naturalWidth * ratio)), Math.max(1, Math.round(image.naturalHeight * ratio)));
  const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const {data} = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
  for (let i = 0; i < data.length; i += 4) {
    const coverage = (255 - Math.min(data[i], data[i+1], data[i+2])) * data[i+3] / 255;
    if (coverage < 2) continue;
    const pixel = i / 4, x = pixel % canvas.width, y = Math.floor(pixel / canvas.width);
    left = Math.min(left,x); top = Math.min(top,y); right = Math.max(right,x); bottom = Math.max(bottom,y);
  }
  if (right < left) throw new Error('서명 획이 보이지 않습니다. 다시 그리거나 다른 이미지를 선택하세요.');
  return ctx.getImageData(left, top, right-left+1, bottom-top+1);
}

export function encodeInk(source: ImageData, strength: number) {
  const canvas = signatureCanvas(source.width,source.height);
  const ctx = canvas.getContext('2d')!;
  const out = ctx.createImageData(source.width,source.height);
  const input = source.data, pixels = out.data;
  for (let i=0; i<input.length; i+=4) {
    const maxInk = 255 - Math.min(input[i],input[i+1],input[i+2]);
    if (!maxInk || !input[i+3]) continue;
    for (let k=0; k<3; k++) pixels[i+k] = 255 - (255-input[i+k])*255/maxInk;
    pixels[i+3] = Math.min(255, maxInk*input[i+3]/255 * strength/100);
  }
  ctx.putImageData(out,0,0);
  return canvas.toDataURL('image/png');
}

