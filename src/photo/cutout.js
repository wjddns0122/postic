// 누끼: @imgly/background-removal (AGPL-3.0) 을 브라우저 안에서 돌린다. 사진은 밖으로 나가지 않는다.
// 처음 한 번 모델(약 80MB)을 받고 나면 브라우저에 저장된다.
import { removeBackground } from '@imgly/background-removal';

const MAX = 1600;   // 이보다 큰 사진은 줄여서 처리 (행거에는 충분)
export let device = null;

/** 사진(이미지/캔버스) → 배경이 투명한 캔버스. onProgress(0~1, 글) */
export async function cutout(src, onProgress = () => {}) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const k = Math.min(1, MAX / Math.max(sw, sh));
  const W = Math.round(sw * k), H = Math.round(sh * k);
  const flat = document.createElement('canvas'); flat.width = W; flat.height = H;
  const fx = flat.getContext('2d'); fx.fillStyle = '#fff'; fx.fillRect(0, 0, W, H); fx.drawImage(src, 0, 0, W, H);   // 투명 사진도 흰 바탕 위에서
  const blob = await new Promise((r) => flat.toBlob(r, 'image/png'));
  const config = (dev) => ({ model: 'isnet_fp16', device: dev, output: { format: 'image/png' }, progress: (key, cur, total) => { if (total) onProgress(cur / total, '누끼 모델 받는 중'); } });   // 값을 돌려주면 imgly가 오류를 낸다
  let out;
  for (const dev of device ? [device] : ['gpu', 'cpu']) {
    try { out = await removeBackground(blob, config(dev)); device = dev; break; }
    catch (e) { console.warn('cutout', dev, e); if (dev === 'cpu') throw e; }
  }
  const bmp = await createImageBitmap(out);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').drawImage(bmp, 0, 0, W, H);
  return c;
}
