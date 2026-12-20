// 사진 깊이: Depth Anything V2 Small (Apache-2.0)을 transformers.js(Apache-2.0)로 브라우저 안에서 돌린다. 사진은 밖으로 나가지 않는다.
// 처음 한 번 모델(약 50MB)을 받고 나면 브라우저에 저장된다. 깊이 지도는 손님 사이트 행거에서 옷 앞판 굴곡(모자 테두리·소매)이 된다.
const MODEL = 'onnx-community/depth-anything-v2-small';
const MAX = 768;   // 모델은 어차피 518px 정도로 줄여 본다
let est = null;

function model(onProgress) {
  if (!est) {
    est = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      const progress_callback = (p) => { if (p.status === 'progress' && p.total) onProgress(p.loaded / p.total); };
      for (const [device, dtype] of [['webgpu', 'fp16'], ['wasm', 'q8']]) {   // GPU가 안 되면 CPU (느리지만 된다)
        try { return await pipeline('depth-estimation', MODEL, { device, dtype, progress_callback }); }
        catch (e) { console.warn('depth', device, e); }
      }
      throw new Error('깊이 모델을 못 돌렸어요');
    })();
    est.catch(() => { est = null; });   // 실패하면 다음에 다시
  }
  return est;
}

/** 누끼 캔버스 → 깊이 지도 캔버스 (흑백, 밝을수록 앞). 크기는 긴 쪽 MAX px로 줄인 것 */
export async function depthOf(src, onProgress = () => {}) {
  const run = await model(onProgress);
  const k = Math.min(1, MAX / Math.max(src.width, src.height)), W = Math.round(src.width * k), H = Math.round(src.height * k);
  const flat = document.createElement('canvas'); flat.width = W; flat.height = H;
  const fx = flat.getContext('2d'); fx.fillStyle = '#fff'; fx.fillRect(0, 0, W, H); fx.drawImage(src, 0, 0, W, H);   // 누끼처럼 흰 바탕 위에서
  const { depth } = await run(flat.toDataURL('image/png'));
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  out.getContext('2d').drawImage(depth.toCanvas(), 0, 0, W, H);
  return out;
}

/** 깊이 지도를 finish()가 옷을 자른 자리(box, 누끼 px)대로 잘라 긴 쪽 max px로. srcW = 누끼 폭 */
export function cropDepth(depth, box, srcW, max = 400) {
  const r = depth.width / srcW, k = Math.min(1, max / Math.max(box.w, box.h));
  const o = document.createElement('canvas'); o.width = Math.max(1, Math.round(box.w * k)); o.height = Math.max(1, Math.round(box.h * k));
  const x = o.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(depth, box.x * r, box.y * r, box.w * r, box.h * r, 0, 0, o.width, o.height);
  return o;
}
