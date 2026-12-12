import { jsPDF } from 'jspdf';
import type { Sale } from '../types/pos';
import { STORE_LOGO_URL } from '../data/seed';
import {
  formatCurrency,
  formatReceiptFilenameTimestamp,
  formatWeightDisplay,
} from './posLogic';

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [text];
}

function resolveUnifiedReceiptHeader(storeInfo: {
  storeName: string;
  storeAddress: string;
  storePhone: string;
}): { title: string; subtitle: string | null } {
  const rawName = (storeInfo.storeName || 'Tharushi Pet Mart').trim();
  const title = rawName.replace(/\s+POS$/i, '').trim() || 'Tharushi Pet Mart';
  const contactParts = [
    storeInfo.storeAddress &&
    storeInfo.storeAddress.trim().toLowerCase() !== title.toLowerCase() &&
    storeInfo.storeAddress.trim().toLowerCase() !== rawName.toLowerCase()
      ? storeInfo.storeAddress.trim()
      : '',
    storeInfo.storePhone ? storeInfo.storePhone.trim() : '',
  ].filter(Boolean);

  return {
    title: title.toUpperCase(),
    subtitle: contactParts.length > 0 ? contactParts.join(' · ') : null,
  };
}

export async function downloadReceiptJpg(
  sale: Sale,
  storeInfo: { storeName: string; storeAddress: string; storePhone: string },
  logoUrl = STORE_LOGO_URL,
): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const logoImg = await loadImageElement(logoUrl);
    const { title, subtitle } = resolveUnifiedReceiptHeader(storeInfo);

    const width = 560;
    const padX = 32;
    const contentW = width - padX * 2;

    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    let itemLinesCount = 0;
    if (mCtx) {
      mCtx.font = 'bold 18px "JetBrains Mono", monospace';
      for (const item of sale.items) {
        const lines = wrapTextLines(mCtx, item.name, contentW - 165);
        itemLinesCount += lines.length + 1;
      }
    } else {
      itemLinesCount = sale.items.length * 2;
    }

    const headerHeight = (logoImg ? 186 : 82) + (subtitle ? 20 : 0);
    const metaHeight = 104;
    const itemsHeight = Math.max(60, itemLinesCount * 24 + 24);
    const totalsHeight = 165;
    const footerHeight = 64;
    const totalHeight = headerHeight + metaHeight + itemsHeight + totalsHeight + footerHeight;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, totalHeight);

    let y = 24;

    if (logoImg) {
      const logoSize = 90;
      ctx.drawImage(logoImg, (width - logoSize) / 2, y, logoSize, logoSize);
      y += logoSize + 24;
    }

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(title, width / 2, y);
    y += 22;

    if (subtitle) {
      ctx.fillStyle = '#475569';
      ctx.font = '600 13px "DM Sans", sans-serif';
      ctx.fillText(subtitle, width / 2, y);
      y += 20;
    }

    const drawDivider = (atY: number) => {
      ctx.save();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(padX, atY);
      ctx.lineTo(width - padX, atY);
      ctx.stroke();
      ctx.restore();
    };

    drawDivider(y);
    y += 24;

    const formattedDate = new Date(sale.createdAt).toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const drawPair = (
      left: string,
      right: string,
      font = '15px "JetBrains Mono", monospace',
      color = '#1e293b',
    ) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.fillText(left, padX, y);
      ctx.textAlign = 'right';
      ctx.fillText(right, width - padX, y);
      y += 24;
    };

    drawPair('Receipt #', sale.receiptNumber, 'bold 15px "JetBrains Mono", monospace');
    drawPair('Date', formattedDate);
    drawPair('Cashier', sale.cashierName);

    y += 2;
    drawDivider(y);
    y += 26;

    for (const item of sale.items) {
      ctx.font = 'bold 17px "DM Sans", sans-serif';
      const nameLines = wrapTextLines(ctx, item.name, contentW - 165);
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(nameLines[0], padX, y);
      ctx.font = 'bold 17px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(formatCurrency(item.lineTotal), width - padX, y);
      y += 22;

      for (let i = 1; i < nameLines.length; i++) {
        ctx.font = 'bold 17px "DM Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(nameLines[i], padX, y);
        y += 21;
      }

      const qtyText = item.isCustomQuantity
        ? `${formatWeightDisplay(item.quantity)} × ${formatCurrency(item.unitPrice)}/kg`
        : `${item.quantity} × ${formatCurrency(item.unitPrice)}`;
      ctx.font = '14px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText(qtyText, padX, y);
      y += 26;
    }

    drawDivider(y - 4);
    y += 26;

    drawPair(
      'TOTAL',
      formatCurrency(sale.total),
      'bold 24px "JetBrains Mono", monospace',
      '#020617',
    );
    y += 6;
    drawPair(
      'Payment',
      sale.paymentMethod === 'online' ? 'ONLINE' : 'CASH',
      'bold 15px "JetBrains Mono", monospace',
    );
    drawPair('Cash Collected', formatCurrency(sale.amountTendered));
    drawPair(
      'Return Cash',
      formatCurrency(sale.changeDue),
      'bold 17px "JetBrains Mono", monospace',
      '#0284c7',
    );

    y += 6;
    drawDivider(y);
    y += 28;

    ctx.textAlign = 'center';
    ctx.font = '600 14px "DM Sans", sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText('Thank you for shopping with us', width / 2, y);

    const jpgUrl = canvas.toDataURL('image/jpeg', 0.95);
    const stamp = formatReceiptFilenameTimestamp(new Date());
    const a = document.createElement('a');
    a.href = jpgUrl;
    a.download = `receipt-${sale.receiptNumber}-${stamp}.jpg`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch {
    // Ignore download blocking in restricted test contexts
  }
}

export async function downloadReceiptPdf(
  sale: Sale,
  storeInfo: { storeName: string; storeAddress: string; storePhone: string },
  logoUrl = STORE_LOGO_URL,
): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const logoImg = await loadImageElement(logoUrl);
    const { title, subtitle } = resolveUnifiedReceiptHeader(storeInfo);
    const estimatedHeight = Math.max(135, 92 + sale.items.length * 14);
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [80, estimatedHeight],
    });

    const pageW = 80;
    const left = 6;
    const right = pageW - 6;
    let y = 8;

    if (logoImg) {
      try {
        const c = document.createElement('canvas');
        c.width = logoImg.naturalWidth || 200;
        c.height = logoImg.naturalHeight || 200;
        const cCtx = c.getContext('2d');
        if (cCtx) {
          cCtx.fillStyle = '#ffffff';
          cCtx.fillRect(0, 0, c.width, c.height);
          cCtx.drawImage(logoImg, 0, 0, c.width, c.height);
          const dataUrl = c.toDataURL('image/jpeg', 0.92);
          doc.addImage(dataUrl, 'JPEG', (pageW - 18) / 2, y, 18, 18);
          y += 23;
        }
      } catch {
        // Skip logo if canvas conversion fails
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(title, pageW / 2, y, { align: 'center' });
    y += 4.5;

    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(subtitle, pageW / 2, y, { align: 'center' });
      y += 4;
    }

    doc.setDrawColor(180);
    doc.line(left, y, right, y);
    y += 5;

    const formattedDate = new Date(sale.createdAt).toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const row = (l: string, r: string, bold = false, size = 8) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      doc.text(l, left, y);
      doc.text(r, right, y, { align: 'right' });
      y += size > 9 ? 5.5 : 4.2;
    };

    row('Receipt #', sale.receiptNumber, true);
    row('Date', formattedDate);
    row('Cashier', sale.cashierName);
    y += 1;
    doc.line(left, y, right, y);
    y += 5;

    for (const item of sale.items) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      const wrapped = doc.splitTextToSize(item.name, 42) as string[];
      doc.text(wrapped[0], left, y);
      doc.text(formatCurrency(item.lineTotal), right, y, { align: 'right' });
      y += 4;
      for (let i = 1; i < wrapped.length; i++) {
        doc.text(wrapped[i], left, y);
        y += 3.8;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      const qtyLine = item.isCustomQuantity
        ? `${formatWeightDisplay(item.quantity)} x ${formatCurrency(item.unitPrice)}/kg`
        : `${item.quantity} x ${formatCurrency(item.unitPrice)}`;
      doc.text(qtyLine, left, y);
      y += 4.8;
    }

    doc.line(left, y, right, y);
    y += 5.5;

    row('TOTAL', formatCurrency(sale.total), true, 11);
    row('Payment', sale.paymentMethod === 'online' ? 'ONLINE' : 'CASH', true, 8.5);
    row('Cash Collected', formatCurrency(sale.amountTendered));
    row('Return Cash', formatCurrency(sale.changeDue), true, 9);

    y += 2;
    doc.line(left, y, right, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Thank you for shopping with us', pageW / 2, y, {
      align: 'center',
    });

    const stamp = formatReceiptFilenameTimestamp(new Date());
    doc.save(`receipt-${sale.receiptNumber}-${stamp}.pdf`);
  } catch {
    // Ignore PDF download issues in restricted contexts
  }
}
