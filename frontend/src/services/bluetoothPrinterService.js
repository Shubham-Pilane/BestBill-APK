import html2canvas from 'html2canvas';
import {
  containsDevanagari,
  renderDevanagariLineToRaster,
  renderHeaderRowToRaster,
  renderItemRowToRaster,
  renderKOTHeaderRowToRaster,
  renderKOTItemRowToRaster
} from '../utils/devanagariRenderer';
import { renderCenteredQrCodeToRaster } from '../utils/qrcodegen';
import { formatTableStringForBill } from '../utils/pdfBill';
import { generateNextKotNumber, enrichItemsWithMarathiNames } from '../db/localDb';

const resolveLanguages = (data = {}) => {
  const savedApp = typeof window !== 'undefined' ? localStorage.getItem('app_language') : null;
  const savedMenu = typeof window !== 'undefined' ? localStorage.getItem('menu_language') : null;
  const appLang = savedApp || data.language || 'en';
  const menuLang = data.menu_language || savedMenu || appLang;
  return {
    isAppMarathi: appLang === 'mr',
    isMenuMarathi: menuLang === 'mr'
  };
};

// Helper to pad text left/right for ESC/POS alignment
const padText = (str, len, align = 'left') => {
  const s = String(str || '');
  if (s.length >= len) return s.slice(0, len);
  const pad = ' '.repeat(len - s.length);
  return align === 'right' ? pad + s : s + pad;
};

// Software centering helper: calculates exact left space padding to prevent hardware alignment buffer bugs
const centerText = (str, width) => {
  const s = String(str || '').trim();
  if (s.length >= width) return s.slice(0, width);
  const pad = Math.floor((width - s.length) / 2);
  return ' '.repeat(pad) + s;
};

// Word wrap helper
const wordWrap = (str, width) => {
  if (!str) return [];
  const words = String(str).trim().split(/\s+/);
  const lines = [];
  let currentLine = '';

  words.forEach(word => {
    if ((currentLine + ' ' + word).trim().length <= width) {
      currentLine = (currentLine + ' ' + word).trim();
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
      while (currentLine.length > width) {
        lines.push(currentLine.slice(0, width));
        currentLine = currentLine.slice(width);
      }
    }
  });

  if (currentLine) lines.push(currentLine);
  return lines;
};

// Helper for title casing
const toTitleCase = (str) => {
  return String(str || '').split(' ').map(word => word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : '').join(' ');
};

// Helper for formatting currency amounts cleanly (stripping unnecessary .00)
const formatAmount = (amt) => {
  const num = Number(amt) || 0;
  if (Number.isInteger(num)) return String(num);
  const str = num.toFixed(2);
  return str.endsWith('.00') ? str.slice(0, -3) : str;
};

// ESC/POS Command Builder
class EscposBuilder {
  constructor(is58mm = true) {
    this.is58mm = is58mm;
    // Discard any residual buffer data (CAN 0x18), return cursor to col 0 (CR 0x0D), reset left align, normal font, bold off
    this.bytes = [0x18, 0x0D, 0x1B, 0x61, 0x00, 0x1D, 0x21, 0x00, 0x1B, 0x45, 0x00];
  }

  appendBytes(bytesArr) {
    if (!bytesArr || !bytesArr.length) return this;
    for (let i = 0; i < bytesArr.length; i++) {
      this.bytes.push(bytesArr[i]);
    }
    return this;
  }

  alignLeft() {
    this.bytes.push(0x1B, 0x61, 0x00);
    return this;
  }

  alignCenter() {
    this.bytes.push(0x1B, 0x61, 0x01);
    return this;
  }

  alignRight() {
    this.bytes.push(0x1B, 0x61, 0x02);
    return this;
  }

  bold(on = true) {
    this.bytes.push(0x1B, 0x45, on ? 0x01 : 0x00);
    return this;
  }

  setFontDouble() {
    this.bytes.push(0x1D, 0x21, 0x11);
    return this;
  }

  setFontNormal() {
    this.bytes.push(0x1D, 0x21, 0x00);
    return this;
  }

  text(str = '') {
    const encoder = new TextEncoder();
    const encoded = encoder.encode(str + '\n');
    for (let i = 0; i < encoded.length; i++) {
      this.bytes.push(encoded[i]);
    }
    return this;
  }

  line(char = '-', length = 32) {
    return this.text(char.repeat(length));
  }

  feed(lines = 3) {
    this.bytes.push(0x1B, 0x64, lines);
    return this;
  }

  cut() {
    if (this.is58mm) {
      // 58mm portable Bluetooth thermal printers do not have physical cutters; feed extra lines for clean manual tear-off
      this.bytes.push(0x1B, 0x64, 0x02);
    } else {
      this.bytes.push(0x1D, 0x56, 0x41, 0x03);
    }
    return this;
  }

  qrCode(text) {
    if (!text) return this;
    const encoder = new TextEncoder();
    const textBytes = encoder.encode(text);
    const len = textBytes.length + 3;
    const pL = len % 256;
    const pH = Math.floor(len / 256);

    // ESC a 1: Center alignment
    this.bytes.push(0x1B, 0x61, 0x01);

    this.bytes.push(0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    this.bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, this.is58mm ? 0x05 : 0x06);
    this.bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x30);
    this.bytes.push(0x1D, 0x28, 0x6B, pL, pH, 0x31, 0x50, 0x30);
    for (let i = 0; i < textBytes.length; i++) {
      this.bytes.push(textBytes[i]);
    }
    this.bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30);

    // ESC a 0: Reset to left alignment
    this.bytes.push(0x1B, 0x61, 0x00);
    return this;
  }

  build() {
    return new Uint8Array(this.bytes);
  }
}

// Convert HTML Canvas to ESC/POS Raster Bitmap Bytes
export function convertCanvasToEscpos(canvas) {
  const ctx = canvas.getContext('2d');
  const width = Math.floor(canvas.width / 8) * 8;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const pixels = imgData.data;

  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    const a = pixels[i * 4 + 3] / 255;
    const blendedR = r * a + 255 * (1 - a);
    const blendedG = g * a + 255 * (1 - a);
    const blendedB = b * a + 255 * (1 - a);
    gray[i] = blendedR * 0.299 + blendedG * 0.587 + blendedB * 0.114;
  }

  const bw = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const oldPixel = gray[idx];
      const newPixel = oldPixel < 160 ? 0 : 255;
      bw[idx] = newPixel === 0 ? 1 : 0;
      const error = oldPixel - newPixel;

      if (x + 1 < width) gray[idx + 1] += error * (7 / 16);
      if (y + 1 < height) {
        if (x > 0) gray[idx + width - 1] += error * (3 / 16);
        gray[idx + width] += error * (5 / 16);
        if (x + 1 < width) gray[idx + width + 1] += error * (1 / 16);
      }
    }
  }

  const bytesPerLine = width / 8;
  const xL = bytesPerLine % 256;
  const xH = Math.floor(bytesPerLine / 256);
  const yL = height % 256;
  const yH = Math.floor(height / 256);

  const bytes = [
    0x1B, 0x40, // ESC @
    0x1D, 0x76, 0x30, 0x00, xL, xH, yL, yH // ESC/POS GS v 0 raster bitmap
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < bytesPerLine; x++) {
      let byte = 0;
      for (let b = 0; b < 8; b++) {
        const px = x * 8 + b;
        if (bw[y * width + px] === 1) {
          byte |= (1 << (7 - b));
        }
      }
      bytes.push(byte);
    }
  }

  // Feed 3 lines & cut
  bytes.push(0x1B, 0x64, 0x03, 0x1D, 0x56, 0x41, 0x03);

  return new Uint8Array(bytes);
}

// Generate Receipt Bitmap from HTML String via html2canvas
export async function generateReceiptBitmapFromHtml(htmlString, is58mm = true) {
  if (typeof document === 'undefined') return new Uint8Array([]);

  const widthPx = is58mm ? 384 : 576;
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '-9999px';
  container.style.width = `${widthPx}px`;
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#000000';
  container.style.fontFamily = '"Noto Sans Devanagari", "Segoe UI", Arial, sans-serif';
  container.style.padding = '8px';
  container.style.boxSizing = 'border-box';
  container.innerHTML = htmlString;

  document.body.appendChild(container);

  try {
    const canvas = await html2canvas(container, {
      scale: 1,
      width: widthPx,
      backgroundColor: '#ffffff',
      logging: false,
      useCORS: true
    });
    document.body.removeChild(container);
    return convertCanvasToEscpos(canvas);
  } catch (e) {
    if (container.parentNode) document.body.removeChild(container);
    console.error('[HTML2CANVAS ERROR]', e);
    return new Uint8Array([]);
  }
}

// Format KOT with Hybrid Devanagari (Marathi) Raster + ESC/POS Support
export async function formatKOT(data, printerSize = '58mm') {
  const is58mm = printerSize === '58mm';
  const LINE_WIDTH = is58mm ? 32 : 48;
  const builder = new EscposBuilder(is58mm);
  const dateStr = new Date().toLocaleString();
  const { isAppMarathi: isMarathi, isMenuMarathi } = resolveLanguages(data);

  const titleText = isMarathi ? 'किचन ऑर्डर (KOT)' : 'KITCHEN ORDER';
  builder.appendBytes(renderDevanagariLineToRaster(titleText, { paperSize: printerSize, align: 'center', isDouble: true }));

  builder.line('=', LINE_WIDTH);

  const kotNum = data.kotNumber || data.kot_number;
  if (kotNum) {
    const kotLabel = isMarathi ? `केओटी क्र.: #${kotNum}` : `KOT No.: #${kotNum}`;
    builder.appendBytes(renderDevanagariLineToRaster(kotLabel, {
      paperSize: printerSize,
      align: 'center',
      isDouble: true,
      fontWeight: 'bold'
    }));
  }

  let tStr = formatTableStringForBill(data.table || '', isMarathi);
  if (data.floor && !tStr.includes(data.floor) && !tStr.toLowerCase().includes('parcel') && !tStr.toLowerCase().includes('token') && !tStr.toLowerCase().includes('online')) {
    const translatedFloor = isMarathi ? formatTableStringForBill(data.floor, true).replace(/^टेबल\s*/, '') : data.floor;
    tStr += ` - ${translatedFloor}`;
  }

  if (containsDevanagari(tStr)) {
    builder.appendBytes(renderDevanagariLineToRaster(tStr, { paperSize: printerSize, align: 'left', fontWeight: 'bold' }));
  } else {
    builder.bold();
    wordWrap(tStr, LINE_WIDTH).forEach(l => builder.text(l));
  }

  const dateLabelStr = isMarathi ? `तारीख: ${dateStr}` : `DATE: ${dateStr}`;
  if (containsDevanagari(dateLabelStr)) {
    builder.appendBytes(renderDevanagariLineToRaster(dateLabelStr, { paperSize: printerSize, align: 'left' }));
  } else {
    builder.bold(false).text(dateLabelStr);
  }

  builder.line('-', LINE_WIDTH).setFontNormal();

  const qtyLen = is58mm ? 4 : 6;
  const itemLen = LINE_WIDTH - qtyLen - 1;

  if (isMarathi) {
    builder.appendBytes(renderKOTHeaderRowToRaster({ paperSize: printerSize }));
  } else {
    builder.bold(true).text(padText('ITEM', itemLen) + ' ' + padText('QTY', qtyLen, 'right')).bold(false);
  }
  builder.line('-', LINE_WIDTH);

  (data.items || []).forEach(item => {
    const qty = item.quantity || item.qty || 1;
    const itemName = String((isMenuMarathi && item.marathi_name) ? item.marathi_name : (item.name || ''));

    if (containsDevanagari(itemName)) {
      builder.appendBytes(renderKOTItemRowToRaster({ name: itemName, qty }, { paperSize: printerSize }));
    } else {
      const nameStr = toTitleCase(itemName);
      const wrappedName = wordWrap(nameStr, itemLen);
      if (wrappedName.length === 0) {
        builder.text(padText('', itemLen) + ' ' + padText(qty, qtyLen, 'right'));
      } else {
        builder.text(padText(wrappedName[0], itemLen) + ' ' + padText(qty, qtyLen, 'right'));
        for (let i = 1; i < wrappedName.length; i++) {
          builder.text(padText(wrappedName[i], itemLen) + ' ' + ' '.repeat(qtyLen));
        }
      }
    }
  });

  builder.setFontNormal().bold(false).line('-', LINE_WIDTH);

  if (data.notes) {
    const notesStr = isMarathi ? `टिप: ${data.notes}` : `NOTES: ${data.notes}`;
    if (containsDevanagari(notesStr)) {
      builder.appendBytes(renderDevanagariLineToRaster(notesStr, { paperSize: printerSize, align: 'left', fontWeight: 'bold' }));
    } else {
      builder.bold().text('NOTES:');
      wordWrap(String(data.notes), LINE_WIDTH).forEach(l => builder.text(l));
    }
    builder.bold(false).line('-', LINE_WIDTH);
  }

  builder.appendBytes(renderDevanagariLineToRaster('⚡ Powered by BestBill™', { paperSize: printerSize, align: 'center', fontWeight: 'bold', fontSize: 22 }));
  builder.feed(3).cut().setFontNormal().bold(false);
  return builder.build();
}

// Format Bill with Hybrid Devanagari (Marathi) Raster + ESC/POS Support
export async function formatBill(data, printerSize = '58mm') {
  const is58mm = printerSize === '58mm';
  const LINE_WIDTH = is58mm ? 32 : 48;
  const builder = new EscposBuilder(is58mm);
  const dateStr = new Date().toLocaleString();
  const { isAppMarathi: isMarathi, isMenuMarathi } = resolveLanguages(data);

  // Render centered hotel logo if enabled
  const logoPrintingEnabled = data.logo_printing_enabled !== undefined
    ? (data.logo_printing_enabled === true || data.logo_printing_enabled === 'true')
    : (typeof window !== 'undefined' ? localStorage.getItem('cfg_logo_printing_enabled') !== 'false' : true);

  const logoUrl = data.logoUrl || data.logo_url || (typeof window !== 'undefined' ? localStorage.getItem('cfg_hotel_logo_url') : '') || '';
  const logoSizeSetting = data.logoSize || data.logo_size || (typeof window !== 'undefined' ? localStorage.getItem('cfg_logo_size') : '300') || '300';

  if (logoPrintingEnabled && logoUrl) {
    try {
      const logoBytes = await renderCenteredLogoToRaster(logoUrl, printerSize, logoSizeSetting);
      if (logoBytes && logoBytes.length > 0) {
        builder.appendBytes(logoBytes);
        builder.feed(1);
      }
    } catch (e) {
      console.warn('[LOGO PRINT FAILED]', e);
    }
  }

  const hotelName = String(data.hotelName || 'BestBill POS').trim();
  builder.appendBytes(renderDevanagariLineToRaster(hotelName, { paperSize: printerSize, align: 'center', isDouble: true }));

  if (data.hotelLocation) {
    const locStr = String(data.hotelLocation).trim();
    if (containsDevanagari(locStr)) {
      builder.appendBytes(renderDevanagariLineToRaster(locStr, { paperSize: printerSize, align: 'center' }));
    } else {
      wordWrap(locStr, LINE_WIDTH).forEach(l => builder.text(centerText(l, LINE_WIDTH)));
    }
  }
  if (data.hotelPhone) builder.text(centerText(`Phone: ${String(data.hotelPhone).trim()}`, LINE_WIDTH));
  if (data.hotelFssai) builder.text(centerText(`FSSAI: ${String(data.hotelFssai).trim()}`, LINE_WIDTH));

  const isCancelOrder = data.type === 'CANCEL_ORDER' || data.isCancelOrder;
  const billNoStr = data.bill_number || data.billNumber || data.billId || data.orderNumber || data.order_number || data.id || 'N/A';
  const billLabel = isMarathi ? (isCancelOrder ? 'रद्द ऑर्डर क्र.:' : 'बिल क्र.:') : (isCancelOrder ? 'CANCEL ORDER NO:' : 'BILL NO:');
  const fullBillStr = `${billLabel} ${billNoStr}`;

  builder.line('=', LINE_WIDTH);

  if (containsDevanagari(fullBillStr)) {
    builder.appendBytes(renderDevanagariLineToRaster(fullBillStr, { paperSize: printerSize, align: 'left', fontWeight: 'bold' }));
  } else {
    builder.bold().text(fullBillStr);
  }

  if (data.table) {
    let tStr = formatTableStringForBill(data.table, isMarathi);
    if (containsDevanagari(tStr)) {
      builder.appendBytes(renderDevanagariLineToRaster(tStr, { paperSize: printerSize, align: 'left', fontWeight: 'bold' }));
    } else {
      wordWrap(tStr, LINE_WIDTH).forEach(l => builder.text(l));
    }
  }

  const dateLabelStr = isMarathi ? `तारीख: ${dateStr}` : `Date: ${dateStr}`;
  if (containsDevanagari(dateLabelStr)) {
    builder.appendBytes(renderDevanagariLineToRaster(dateLabelStr, { paperSize: printerSize, align: 'left' }));
  } else {
    builder.bold(false).text(dateLabelStr);
  }

  builder.line('-', LINE_WIDTH);

  const qtyLen = is58mm ? 3 : 4;
  const rateLen = is58mm ? 6 : 8;
  const amtLen = is58mm ? 6 : 8;
  const itemLen = LINE_WIDTH - qtyLen - rateLen - amtLen - 3;

  if (isMarathi) {
    builder.appendBytes(renderHeaderRowToRaster({ paperSize: printerSize }));
  } else {
    builder.bold(true).text(
      padText('ITEM', itemLen) + ' ' +
      padText('QTY', qtyLen, 'right') + ' ' +
      padText('RATE', rateLen, 'right') + ' ' +
      padText('AMT', amtLen, 'right')
    ).bold(false);
  }

  builder.line('-', LINE_WIDTH);

  (data.items || []).forEach(item => {
    const qty = item.quantity || item.qty || 1;
    const rate = formatAmount(item.price);
    const amt = formatAmount((item.price || 0) * qty);
    const itemName = String((isMenuMarathi && item.marathi_name) ? item.marathi_name : (item.name || ''));

    if (containsDevanagari(itemName)) {
      builder.appendBytes(renderItemRowToRaster({ name: itemName, qty, rate, amt }, { paperSize: printerSize }));
    } else {
      const nameStr = toTitleCase(itemName);
      const wrappedName = wordWrap(nameStr, itemLen);

      if (wrappedName.length === 0) {
        builder.text(
          padText('', itemLen) + ' ' +
          padText(qty, qtyLen, 'right') + ' ' +
          padText(rate, rateLen, 'right') + ' ' +
          padText(amt, amtLen, 'right')
        );
      } else {
        builder.text(
          padText(wrappedName[0], itemLen) + ' ' +
          padText(qty, qtyLen, 'right') + ' ' +
          padText(rate, rateLen, 'right') + ' ' +
          padText(amt, amtLen, 'right')
        );
        for (let i = 1; i < wrappedName.length; i++) {
          builder.text(
            padText(wrappedName[i], itemLen) + ' ' +
            ' '.repeat(qtyLen) + ' ' +
            ' '.repeat(rateLen) + ' ' +
            ' '.repeat(amtLen)
          );
        }
      }
    }
  });

  builder.line('-', LINE_WIDTH);

  const labelLen = LINE_WIDTH - amtLen - 1;

  const subtotalAmt = data.subtotal !== undefined && data.subtotal !== null
    ? Number(data.subtotal) || 0
    : Number(data.totalAmount || data.total_amount || data.finalAmount || 0);

  const gstPct = Number(data.gst_percentage) || 0;
  const gstAmt = Number(data.gst) || 0;
  const cgstPct = Number(data.cgst_percentage) || 0;
  const cgstAmt = Number(data.cgst) || 0;
  const sgstPct = Number(data.sgst_percentage) || 0;
  const sgstAmt = Number(data.sgst) || 0;
  const discountPct = Number(data.discountPercentage || data.discount_percentage) || 0;
  const roundOffAmt = Number(data.round_off !== undefined ? data.round_off : (data.roundOff || 0));

  const finalAmountToDisplay = data.finalAmount !== undefined && data.finalAmount !== null
    ? Number(data.finalAmount)
    : (data.totalAmount !== undefined && data.totalAmount !== null
        ? Number(data.totalAmount)
        : Number(data.total_amount || 0));

  // If subtotal is identical to total amount and there is no discount/GST/round-off, skip printing Subtotal
  const hasExtraCalc = (gstPct > 0 || gstAmt > 0 || cgstPct > 0 || cgstAmt > 0 || sgstPct > 0 || sgstAmt > 0 || discountPct > 0 || roundOffAmt > 0 || Math.abs(subtotalAmt - finalAmountToDisplay) > 0.01);

  if (hasExtraCalc) {
    if (isMarathi) {
      builder.appendBytes(renderDevanagariLineToRaster(`उपएकूण: ₹${formatAmount(subtotalAmt)}`, { paperSize: printerSize, align: 'right' }));
    } else {
      builder.text(padText('Subtotal:', labelLen) + ' ' + padText(formatAmount(subtotalAmt), amtLen, 'right'));
    }

    if (gstPct > 0 || gstAmt > 0) {
      if (isMarathi) {
        builder.appendBytes(renderDevanagariLineToRaster(`जीएसटी (${gstPct}%): ₹${formatAmount(gstAmt)}`, { paperSize: printerSize, align: 'right' }));
      } else {
        builder.text(padText(`GST (${gstPct}%):`, labelLen) + ' ' + padText(formatAmount(gstAmt), amtLen, 'right'));
      }
    }

    if (cgstPct > 0 || cgstAmt > 0) {
      if (isMarathi) {
        builder.appendBytes(renderDevanagariLineToRaster(`सीजीएसटी (${cgstPct}%): ₹${formatAmount(cgstAmt)}`, { paperSize: printerSize, align: 'right' }));
      } else {
        builder.text(padText(`CGST (${cgstPct}%):`, labelLen) + ' ' + padText(formatAmount(cgstAmt), amtLen, 'right'));
      }
    }

    if (sgstPct > 0 || sgstAmt > 0) {
      if (isMarathi) {
        builder.appendBytes(renderDevanagariLineToRaster(`एसजीएसटी (${sgstPct}%): ₹${formatAmount(sgstAmt)}`, { paperSize: printerSize, align: 'right' }));
      } else {
        builder.text(padText(`SGST (${sgstPct}%):`, labelLen) + ' ' + padText(formatAmount(sgstAmt), amtLen, 'right'));
      }
    }

    if (discountPct > 0 || Number(data.discount_amount || 0) > 0) {
      const isFixed = data.discount_type === 'amount';
      const preVal = Number(data.subtotal || 0) + Number(data.gst || 0) + Number(data.cgst || 0) + Number(data.sgst || 0);
      const discAmt = isFixed ? Number(data.discount_amount || 0) : preVal * (discountPct / 100);
      if (isMarathi) {
        const discLabel = isFixed ? `सूट (निश्चित):` : `सवलत (${discountPct}%):`;
        builder.appendBytes(renderDevanagariLineToRaster(`${discLabel} -₹${formatAmount(discAmt)}`, { paperSize: printerSize, align: 'right' }));
      } else {
        const discLabel = isFixed ? `Discount (Fixed):` : `Discount (${discountPct}%):`;
        builder.text(padText(discLabel, labelLen) + ' ' + padText(`-${formatAmount(discAmt)}`, amtLen, 'right'));
      }
    }

    if (roundOffAmt > 0) {
      if (isMarathi) {
        builder.appendBytes(renderDevanagariLineToRaster(`राउंड ऑफ: +₹${formatAmount(roundOffAmt)}`, { paperSize: printerSize, align: 'right' }));
      } else {
        builder.text(padText('Round Off:', labelLen) + ' ' + padText(`+${formatAmount(roundOffAmt)}`, amtLen, 'right'));
      }
    }

    builder.line('-', LINE_WIDTH);
  }

  if (isMarathi) {
    builder.appendBytes(renderDevanagariLineToRaster(`एकूण: ₹${formatAmount(finalAmountToDisplay)}`, { paperSize: printerSize, align: 'right', fontWeight: 'bold', fontSize: 26 }));
    builder.line('=', LINE_WIDTH);
  } else {
    builder.bold(true)
      .text(padText('TOTAL AMOUNT:', labelLen) + ' ' + padText(formatAmount(finalAmountToDisplay), amtLen, 'right'))
      .bold(false)
      .line('=', LINE_WIDTH);
  }

  if (data.upiId) {
    const upiLink = `upi://pay?pa=${data.upiId}&pn=${encodeURIComponent(data.hotelName || '')}&am=${finalAmountToDisplay}&cu=INR`;
    builder.bold(true)
      .text(centerText('SCAN TO PAY WITH ANY UPI APP', LINE_WIDTH))
      .bold(false);

    // Render pixel-perfect centered QR Code raster bitmap
    const qrBytes = renderCenteredQrCodeToRaster(upiLink, printerSize);
    if (qrBytes && qrBytes.length > 0) {
      builder.appendBytes(qrBytes);
    } else {
      builder.alignCenter().qrCode(upiLink).alignLeft();
    }

    builder
      .text(centerText(`UPI ID: ${data.upiId}`, LINE_WIDTH))
      .line('-', LINE_WIDTH);
  }

  if (isMarathi) {
    builder.appendBytes(renderDevanagariLineToRaster('धन्यवाद! पुन्हा भेट द्या.', { paperSize: printerSize, align: 'center', fontWeight: 'bold' }));
  } else {
    builder.bold(true).text(centerText('THANK YOU! VISIT AGAIN', LINE_WIDTH)).bold(false);
  }

  builder.appendBytes(renderDevanagariLineToRaster('⚡ Powered by BestBill™', { paperSize: printerSize, align: 'center', fontWeight: 'bold', fontSize: 22 }));
  builder.feed(3).cut().setFontNormal().bold(false);
  return builder.build();
}

// Render hotel logo centered as an ESC/POS GS v 0 raster bitmap
export async function renderCenteredLogoToRaster(logoUrl, paperSize = '58mm', logoSizeSetting = '300') {
  if (!logoUrl || typeof document === 'undefined') return new Uint8Array([]);
  const is58mm = paperSize === '58mm';
  const paperWidth = is58mm ? 384 : 576;

  return new Promise((resolve) => {
    let finished = false;
    const finish = (bytes) => {
      if (!finished) {
        finished = true;
        resolve(bytes);
      }
    };

    const timeoutId = setTimeout(() => {
      console.warn('[LOGO TIMEOUT] Logo rasterization timed out');
      finish(new Uint8Array([]));
    }, 3000);

    const img = new Image();
    img.crossOrigin = 'Anonymous';

    const process = () => {
      clearTimeout(timeoutId);
      try {
        if (!img.naturalWidth && !img.width) {
          finish(new Uint8Array([]));
          return;
        }

        const srcWidth = img.naturalWidth || img.width;
        const srcHeight = img.naturalHeight || img.height;

        // Size handling: 180px for Small, up to 300px for Large (clamped to paper printable width)
        const requestedWidth = String(logoSizeSetting) === '180' ? 180 : 300;
        const maxAllowedWidth = paperWidth - 32;
        let targetWidth = Math.min(requestedWidth, maxAllowedWidth);
        targetWidth = Math.floor(targetWidth / 8) * 8;
        if (targetWidth < 8) targetWidth = 8;

        const aspect = srcHeight / srcWidth;
        let targetHeight = Math.round(targetWidth * aspect);
        const maxHeight = is58mm ? 260 : 360;
        if (targetHeight > maxHeight) {
          targetHeight = maxHeight;
          targetWidth = Math.floor((targetHeight / aspect) / 8) * 8;
        }

        const offsetX = Math.max(0, Math.floor((paperWidth - targetWidth) / 2));

        const canvas = document.createElement('canvas');
        canvas.width = paperWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(new Uint8Array([]));
          return;
        }

        // White background
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, paperWidth, targetHeight);
        ctx.drawImage(img, offsetX, 0, targetWidth, targetHeight);

        const imgData = ctx.getImageData(0, 0, paperWidth, targetHeight);
        const pixels = imgData.data;

        // Grayscale conversion with alpha composite
        const gray = new Float32Array(paperWidth * targetHeight);
        for (let i = 0; i < paperWidth * targetHeight; i++) {
          const r = pixels[i * 4];
          const g = pixels[i * 4 + 1];
          const b = pixels[i * 4 + 2];
          const a = pixels[i * 4 + 3] / 255;
          const blendedR = r * a + 255 * (1 - a);
          const blendedG = g * a + 255 * (1 - a);
          const blendedB = b * a + 255 * (1 - a);
          gray[i] = blendedR * 0.299 + blendedG * 0.587 + blendedB * 0.114;
        }

        // Floyd-Steinberg dithering for smooth thermal reproduction
        const bw = new Uint8Array(paperWidth * targetHeight);
        for (let y = 0; y < targetHeight; y++) {
          for (let x = 0; x < paperWidth; x++) {
            const idx = y * paperWidth + x;
            const oldPixel = gray[idx];
            const newPixel = oldPixel < 160 ? 0 : 255;
            bw[idx] = newPixel === 0 ? 1 : 0;
            const error = oldPixel - newPixel;

            if (x + 1 < paperWidth) gray[idx + 1] += error * (7 / 16);
            if (y + 1 < targetHeight) {
              if (x > 0) gray[idx + paperWidth - 1] += error * (3 / 16);
              gray[idx + paperWidth] += error * (5 / 16);
              if (x + 1 < paperWidth) gray[idx + paperWidth + 1] += error * (1 / 16);
            }
          }
        }

        const bytesPerLine = paperWidth / 8;
        const xL = bytesPerLine % 256;
        const xH = Math.floor(bytesPerLine / 256);
        const yL = targetHeight % 256;
        const yH = Math.floor(targetHeight / 256);

        const bytes = [0x1D, 0x76, 0x30, 0x00, xL, xH, yL, yH];
        for (let y = 0; y < targetHeight; y++) {
          for (let bx = 0; bx < bytesPerLine; bx++) {
            let byte = 0;
            for (let b = 0; b < 8; b++) {
              const px = bx * 8 + b;
              if (bw[y * paperWidth + px] === 1) {
                byte |= (1 << (7 - b));
              }
            }
            bytes.push(byte);
          }
        }

        finish(new Uint8Array(bytes));
      } catch (err) {
        console.error('[LOGO RASTER ERROR]', err);
        finish(new Uint8Array([]));
      }
    };

    img.onload = process;
    img.onerror = (err) => {
      clearTimeout(timeoutId);
      console.warn('[LOGO LOAD ERROR]', err);
      finish(new Uint8Array([]));
    };

    img.src = logoUrl;
    if (img.complete && (img.naturalWidth > 0 || img.width > 0)) {
      process();
    }
  });
}

// Convert logo image to ESC/POS monochrome bitmap (backward compatibility wrapper)
export async function convertImageToEscpos(url, maxWidth = 300) {
  const bytes = await renderCenteredLogoToRaster(url, '58mm', String(maxWidth));
  return Array.from(bytes);
}

// Bluetooth Printer Manager
export class BluetoothPrinterService {
  static getSelectedPrinter(type = 'billing') {
    if (type === 'kot') {
      return localStorage.getItem('cfg_bluetooth_mac_kot') || localStorage.getItem('cfg_bluetooth_mac') || '';
    }
    return localStorage.getItem('cfg_bluetooth_mac') || '';
  }

  static getPrinterSize(type = 'billing') {
    if (type === 'kot') {
      return localStorage.getItem('cfg_printer_size_kot') || localStorage.getItem('cfg_printer_size') || '58mm';
    }
    return localStorage.getItem('cfg_printer_size') || '58mm';
  }

  static async listPairedDevices() {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.bluetoothSerial || typeof window.bluetoothSerial.list !== 'function') {
        resolve([]);
        return;
      }
      try {
        window.bluetoothSerial.list(
          (devices) => {
            const formatted = (devices || []).map(d => ({
              name: d.name || 'Thermal Printer',
              address: d.address || d.id || '',
              id: d.address || d.id || ''
            }));
            resolve(formatted);
          },
          (err) => {
            console.error('[BT LIST ERR]', err);
            resolve([]);
          }
        );
      } catch (e) {
        console.error('[BT LIST EXCEPTION]', e);
        resolve([]);
      }
    });
  }

  static async discoverUnpairedDevices() {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.bluetoothSerial || typeof window.bluetoothSerial.discoverUnpaired !== 'function') {
        this.listPairedDevices().then(devices => resolve(devices));
        return;
      }
      try {
        window.bluetoothSerial.discoverUnpaired(
          (devices) => {
            const formatted = (devices || []).map(d => ({
              name: d.name || 'Bluetooth Device',
              address: d.address || d.id || '',
              id: d.address || d.id || ''
            }));
            resolve(formatted);
          },
          (err) => {
            console.error('[BT DISCOVER ERR]', err);
            this.listPairedDevices().then(devices => resolve(devices));
          }
        );
      } catch (e) {
        console.error('[BT DISCOVER EXCEPTION]', e);
        this.listPairedDevices().then(devices => resolve(devices));
      }
    });
  }

  static async isBluetoothEnabled() {
    return new Promise((resolve) => {
      if (!window.bluetoothSerial || typeof window.bluetoothSerial.isEnabled !== 'function') {
        resolve(true);
        return;
      }
      try {
        window.bluetoothSerial.isEnabled(
          () => resolve(true),
          () => resolve(false)
        );
      } catch (err) {
        console.warn('[BT ENABLED CHECK ERR]', err);
        resolve(false);
      }
    });
  }

  static async checkPrinterConnection(macAddress) {
    if (!macAddress) return false;
    if (typeof window === 'undefined' || !window.bluetoothSerial) return true;
    return new Promise((resolve) => {
      try {
        window.bluetoothSerial.isConnected(() => resolve(true), () => resolve(false));
      } catch (e) {
        console.warn('[BT CONNECT CHECK ERR]', e);
        resolve(true);
      }
    });
  }

  static async printData(uint8Array, targetMacAddress = null) {
    try {
      const macAddress = targetMacAddress || this.getSelectedPrinter('billing');
      if (!macAddress) {
        return false;
      }
      if (!window.bluetoothSerial) {
        return true;
      }
      const btEnabled = await this.isBluetoothEnabled();
      if (!btEnabled) return false;

      const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

      // Transmit in 1024-byte slices with 10ms pacing to eliminate buffer underruns and motor stall
      const writeBytes = async () => {
        const CHUNK_SIZE = 1024;
        if (uint8Array.length <= CHUNK_SIZE) {
          return new Promise((resolve) => {
            window.bluetoothSerial.write(
              uint8Array.buffer,
              () => resolve(true),
              (err) => {
                console.error('[BT WRITE ERR]', err);
                resolve(false);
              }
            );
          });
        }

        for (let offset = 0; offset < uint8Array.length; offset += CHUNK_SIZE) {
          const chunk = uint8Array.slice(offset, offset + CHUNK_SIZE);
          const ok = await new Promise((resolve) => {
            window.bluetoothSerial.write(
              chunk.buffer,
              () => resolve(true),
              (err) => {
                console.error('[BT WRITE CHUNK ERR]', err);
                resolve(false);
              }
            );
          });
          if (!ok) return false;
          if (offset + CHUNK_SIZE < uint8Array.length) {
            await sleep(10);
          }
        }
        return true;
      };

      const connectAndWrite = () => {
        return new Promise((resolve) => {
          window.bluetoothSerial.connect(
            macAddress,
            () => {
              setTimeout(async () => {
                const res = await writeBytes();
                resolve(res);
              }, 100);
            },
            async (err) => {
              console.error('[BT CONNECT ERR]', err);
              try {
                if (window.bluetoothSerial.disconnect) window.bluetoothSerial.disconnect();
              } catch (e) {
                console.warn('[BT DISCONNECT ERR]', e);
              }
              setTimeout(() => {
                window.bluetoothSerial.connect(
                  macAddress,
                  () => {
                    setTimeout(async () => {
                      const res = await writeBytes();
                      resolve(res);
                    }, 100);
                  },
                  () => resolve(false)
                );
              }, 500);
            }
          );
        });
      };

      return new Promise((resolve) => {
        try {
          window.bluetoothSerial.isConnected(
            async () => {
              let ok = await writeBytes();
              if (!ok) {
                ok = await connectAndWrite();
              }
              resolve(ok);
            },
            async () => {
              const ok = await connectAndWrite();
              resolve(ok);
            }
          );
        } catch (e) {
          console.warn('[BT CONNECT RETRY ERR]', e);
          connectAndWrite().then(resolve);
        }
      });
    } catch (err) {
      console.error('[BT PRINT DATA EXCEPTION]', err);
      return false;
    }
  }

  static isBootstrapped = false;
  static isPrinting = false;

  static bootstrap() {
    if (this.isBootstrapped) return;
    this.isBootstrapped = true;

    window.addEventListener('print-job-triggered', async (e) => {
      if (this.isPrinting) {
        console.warn('[BT PRINTER] Another print job in progress, ignoring duplicate trigger');
        return;
      }
      this.isPrinting = true;
      try {
        const job = e.detail;
        let printBytes;
        let targetMac;

        const { isMenuMarathi } = resolveLanguages(job);
        if (isMenuMarathi && Array.isArray(job.items) && job.items.length > 0) {
          job.items = await enrichItemsWithMarathiNames(job.items);
        }

        if (job.type === 'KOT') {
          if (!job.kotNumber && !job.kot_number && !job.isReprint) {
            try {
              const kotMeta = await generateNextKotNumber({
                hotelId: job.hotelId || job.hotel_id,
                orderId: job.orderId || job.order_id,
                tableName: job.table,
                waiterName: job.waiter
              });
              if (kotMeta?.kotNumber) {
                job.kotNumber = kotMeta.kotNumber;
              }
            } catch (kotErr) {
              console.warn('[BT PRINTER] KOT numbering error:', kotErr);
            }
          }
          const size = this.getPrinterSize('kot');
          targetMac = this.getSelectedPrinter('kot');
          printBytes = await formatKOT(job, size);
        } else if (job.type === 'FINAL_BILL' || job.type === 'CANCEL_ORDER') {
          const size = this.getPrinterSize('billing');
          targetMac = this.getSelectedPrinter('billing');
          printBytes = await formatBill(job, size);
        }

        if (printBytes) {
          await this.printData(printBytes, targetMac);
        }
      } catch (err) {
        console.error('[BT PRINTER EVENT ERR]', err);
      } finally {
        setTimeout(() => {
          this.isPrinting = false;
        }, 800);
      }
    });
  }
}
