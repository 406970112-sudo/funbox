import { default as QRCode } from '../../miniprogram/libs/qrcode/index.js';
import { default as jsQR } from 'jsqr';

// The QR and link carry the same random invitation, never a player's details.
export function newInvite() {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(12)),
    n => n.toString(16).padStart(2,'0')).join('');
  return token;
}

export function inviteUrl(token, base = location.href) {
  const url = new URL(base);
  url.search = '';
  url.hash = 'join=' + token;
  return url.href;
}

export function invitationToken(value) {
  return /^#join=([a-f0-9]{24})$/.exec(value)?.[1];
}

export async function shareInvitation(room, browser = navigator, base = location.href) {
  const url = inviteUrl(room.invite,base);
  const data = {title:'你的功能盒 · 中国象棋',text:'来「'+room.form.title+'」和我下盘象棋吧',url};
  if (browser.share && /^https?:/.test(url)) {
    try {
      await browser.share(data);
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  return url;
}

export function findInvite(rooms, data) {
  if (!data) return;
  return [...rooms.values()].find(room => room.invite === data && !room.kind);
}

export function drawInvite(canvas, data) {
  const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M);
  qr.addData(data);
  qr.make();
  const n = qr.getModuleCount();
  const unit = 12;
  canvas.width = canvas.height = (n + 8) * unit;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#172139';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (qr.isDark(y,x)) ctx.fillRect((x + 4)*unit,(y + 4)*unit,unit,unit);
  }
}

export function readInvite(canvas) {
  const {width, height} = canvas;
  const {data} = canvas.getContext('2d').getImageData(0,0,width,height);
  return jsQR(data,width,height)?.data;
}

export async function readInviteFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return readInvite(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}
