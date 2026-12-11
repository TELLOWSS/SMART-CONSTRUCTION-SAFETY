import type { PhotoDateOrder } from '../types';

export function comparePhotoDates(a: string, b: string, order: PhotoDateOrder = 'asc') {
  return order === 'desc' ? b.localeCompare(a) : a.localeCompare(b);
}
