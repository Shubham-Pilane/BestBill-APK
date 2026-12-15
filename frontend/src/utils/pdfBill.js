import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import { enrichItemsWithMarathiNames } from '../db/localDb';

if (pdfFonts && pdfFonts.pdfMake) {
  pdfMake.vfs = pdfFonts.pdfMake.vfs;
}

const formatAmount = (val) => {
  const num = Number(val) || 0;
  return Number.isInteger(num) ? num.toString() : num.toFixed(2);
};

export const formatTableStringForBill = (rawTableStr, isMarathi = false) => {
  if (!rawTableStr) return '';
  let str = String(rawTableStr).trim();

  if (!isMarathi) {
    str = str.replace(/^टेबल\s*/i, '');
    if (!str.toLowerCase().startsWith('table ') && !str.toLowerCase().includes('parcel') && !str.toLowerCase().includes('token') && !str.toLowerCase().includes('room') && !str.toLowerCase().includes('online')) {
      str = `Table ${str}`;
    }
    return str;
  }

  str = str.replace(/^table\s*/i, '').replace(/^टेबल\s*/i, '');

  if (str.toLowerCase().includes('parcel')) {
    return 'पार्सल काउंटर';
  }
  if (str.toLowerCase().includes('token')) {
    return 'टोकन काउंटर';
  }
  if (str.toLowerCase().includes('online')) {
    return 'ऑनलाईन ऑर्डर';
  }

  const floorTranslations = {
    'main hall': 'मुख्य हॉल',
    'party hall': 'पार्टी हॉल',
    'rooftop': 'रूफटॉप',
    'garden': 'गार्डन',
    'family section': 'फॅमिली विभाग',
    'counter': 'काउंटर'
  };

  str = str.replace(/floor\s*(\d+)/gi, 'मजला $1');
  
  Object.keys(floorTranslations).forEach(key => {
    const regex = new RegExp(key, 'gi');
    str = str.replace(regex, floorTranslations[key]);
  });

  if (!str.toLowerCase().startsWith('room') && !str.toLowerCase().startsWith('रूम')) {
    str = `टेबल ${str}`;
  }

  return str;
};

/**
 * Generates a professionally formatted PDF bill document definition using pdfMake.
 */
export const createBillPDFDocDefinition = (billData, hotelInfo = {}) => {
  const appLang = (typeof window !== 'undefined' && localStorage.getItem('app_language')) || billData?.appLanguage || billData?.language || 'en';
  const menuLang = (typeof window !== 'undefined' && (localStorage.getItem('menu_language') || localStorage.getItem('app_language'))) || billData?.menuLanguage || appLang;
  const isMarathi = appLang === 'mr';
  const isMenuMarathi = menuLang === 'mr';
  const hotelName = (hotelInfo.hotel_name || hotelInfo.name || 'BESTBILL').toUpperCase();
  const address = hotelInfo.hotel_location || hotelInfo.location || hotelInfo.address || '';
  const phone = hotelInfo.hotel_phone || hotelInfo.phone || '';
  const email = hotelInfo.hotel_email || hotelInfo.email || '';
  const gstNo = hotelInfo.gst_number || hotelInfo.gstin || '';
  const fssaiNo = hotelInfo.fssai_number || hotelInfo.fssai || hotelInfo.hotelFssai || '';
  const logoPrintingEnabled = typeof window !== 'undefined'
    ? localStorage.getItem('cfg_logo_printing_enabled') !== 'false'
    : true;
  const storedLogo = typeof window !== 'undefined' ? localStorage.getItem('cfg_hotel_logo_url') : '';
  const logoUrl = logoPrintingEnabled ? (hotelInfo.logo_url || storedLogo || '') : '';

  const billId = billData.bill_number || billData.billNumber || billData.id || billData.bill_id || 'N/A';
  const rawTableOrRoom = billData.table || billData.table_number || (billData.room_number ? (isMarathi ? `रूम ${billData.room_number}` : `Room ${billData.room_number}`) : (isMarathi ? 'काउंटर' : 'Counter'));
  const tableOrRoom = formatTableStringForBill(rawTableOrRoom, isMarathi);
  const dateStr = billData.created_at ? new Date(billData.created_at).toLocaleDateString() : new Date().toLocaleDateString();
  const timeStr = billData.created_at ? new Date(billData.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const paymentMethod = (billData.payment_method || 'Cash').toUpperCase();
  const isPaid = billData.is_paid === 1 || billData.is_paid === true;
  const paymentStatus = isPaid ? (isMarathi ? `जमा (${paymentMethod})` : `PAID (${paymentMethod})`) : (isMarathi ? 'प्रलंबित' : 'UNPAID');

  const items = billData.items || billData.parsedItems || [];
  const roomCharge = parseFloat(billData.room_charge || 0);

  // Build items table body
  const tableBody = [
    [
      { text: isMarathi ? 'अ.क्र.' : 'Sr.', style: 'tableHeader', alignment: 'center' },
      { text: isMarathi ? 'पदार्थ (Item)' : 'Item Description', style: 'tableHeader' },
      { text: isMarathi ? 'नग' : 'Qty', style: 'tableHeader', alignment: 'center' },
      { text: isMarathi ? 'दर (₹)' : 'Rate (₹)', style: 'tableHeader', alignment: 'right' },
      { text: isMarathi ? 'रक्कम (₹)' : 'Amount (₹)', style: 'tableHeader', alignment: 'right' }
    ]
  ];

  let index = 1;
  if (roomCharge > 0) {
    tableBody.push([
      { text: index++, alignment: 'center' },
      { text: isMarathi ? 'रूम शुल्क' : 'Room Charge', bold: true },
      { text: '1', alignment: 'center' },
      { text: formatAmount(roomCharge), alignment: 'right' },
      { text: formatAmount(roomCharge), alignment: 'right' }
    ]);
  }

  items.forEach((item) => {
    const qty = item.quantity || item.qty || 1;
    const price = parseFloat(item.price || 0);
    const amount = qty * price;
    const itemDisplayName = (isMenuMarathi && item.marathi_name && String(item.marathi_name).trim()) ? item.marathi_name : (item.name || 'Item');
    tableBody.push([
      { text: index++, alignment: 'center' },
      { text: itemDisplayName },
      { text: qty.toString(), alignment: 'center' },
      { text: formatAmount(price), alignment: 'right' },
      { text: formatAmount(amount), alignment: 'right' }
    ]);
  });

  const subtotal = parseFloat(billData.subtotal || billData.total_amount || 0);
  const gstPercentage = parseFloat(billData.gst_percentage || hotelInfo.gst_percentage || 0);
  const gstAmount = parseFloat(billData.gst || 0);
  const cgstPercentage = parseFloat(billData.cgst_percentage || hotelInfo.cgst_percentage || 0);
  const cgstAmount = parseFloat(billData.cgst || 0);
  const sgstPercentage = parseFloat(billData.sgst_percentage || hotelInfo.sgst_percentage || 0);
  const sgstAmount = parseFloat(billData.sgst || 0);
  const roundOff = parseFloat(billData.round_off !== undefined ? billData.round_off : (billData.roundOff || 0));
  const discountPercentage = parseFloat(billData.discount_percentage || 0);
  const isAmountDiscount = billData.discount_type === 'amount';
  const preDiscount = subtotal + gstAmount + cgstAmount + sgstAmount;
  const discountVal = billData.discount_amount !== undefined && billData.discount_amount !== null
    ? parseFloat(billData.discount_amount)
    : (isAmountDiscount ? parseFloat(billData.discount || 0) : preDiscount * (discountPercentage / 100));
  const finalAmount = parseFloat(billData.final_amount !== undefined ? billData.final_amount : (preDiscount - discountVal + roundOff));
  const hasExtraCalc = (gstPercentage > 0 || gstAmount > 0 || cgstPercentage > 0 || cgstAmount > 0 || sgstPercentage > 0 || sgstAmount > 0 || discountPercentage > 0 || discountVal > 0 || roundOff > 0 || Math.abs(subtotal - finalAmount) > 0.01);

  const partnerName = billData.delivery_partner || billData.deliveryPartner || billData.selectedDeliveryPartner || '';
  const isOnlineOrder = String(tableOrRoom || '').toLowerCase().includes('online') || 
                        Boolean(partnerName) ||
                        ['zomato', 'swiggy', 'uber', 'delivery', 'online'].some(p => paymentMethod.toLowerCase().includes(p));
  
  const onlineOrderTitle = partnerName ? `${partnerName.toUpperCase()} ORDER` :
                           paymentMethod.includes('ZOMATO') ? 'ZOMATO ORDER' :
                           paymentMethod.includes('SWIGGY') ? 'SWIGGY ORDER' :
                           'ONLINE ORDER';

  const docDefinition = {
    content: [
      // Online Order Header Banner
      isOnlineOrder ? {
        table: {
          widths: ['*'],
          body: [
            [{ text: `*** ${onlineOrderTitle.toUpperCase()} ***`, bold: true, fontSize: 13, color: '#ffffff', alignment: 'center', margin: [0, 4, 0, 4] }]
          ]
        },
        layout: { fillColor: () => '#e11d48', hLineWidth: () => 0, vLineWidth: () => 0 },
        margin: [0, 0, 0, 10]
      } : {},

      // Header Section
      {
        columns: [
          logoUrl && logoUrl.startsWith('data:image') ? {
            image: logoUrl,
            width: 60,
            alignment: 'left'
          } : {
            text: '⚡ BestBill',
            fontSize: 20,
            bold: true,
            color: '#0ea5e9'
          },
          {
            stack: [
              { text: hotelName, fontSize: 18, bold: true, color: '#0f172a' },
              address ? { text: address, fontSize: 9, color: '#64748b' } : {},
              phone ? { text: `Phone: ${phone}${email ? ` | Email: ${email}` : ''}`, fontSize: 9, color: '#64748b' } : {},
              (gstNo || fssaiNo) ? {
                text: `${gstNo ? `GSTIN: ${gstNo} ` : ''}${fssaiNo ? `FSSAI: ${fssaiNo}` : ''}`,
                fontSize: 9,
                bold: true,
                color: '#334155',
                margin: [0, 2, 0, 0]
              } : {}
            ],
            alignment: 'right'
          }
        ],
        margin: [0, 0, 0, 15]
      },
      
      // Horizontal Line
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: '#e2e8f0' }], margin: [0, 0, 0, 15] },

      // Bill Meta Info Card
      {
        table: {
          widths: ['*', '*'],
          body: [
            [
              {
                stack: [
                  { text: isMarathi ? `बिल क्रमांक: #${billId}` : `INVOICE / BILL NO: #${billId}`, bold: true, fontSize: 11, color: '#0f172a' },
                  { text: isMarathi ? (tableOrRoom.startsWith('टेबल') || tableOrRoom.includes('काउंटर') || tableOrRoom.includes('ऑर्डर') ? tableOrRoom : `टेबल: ${tableOrRoom}`) : `Table / Details: ${tableOrRoom}`, fontSize: 10, color: '#334155', margin: [0, 2, 0, 0] }
                ]
              },
              {
                stack: [
                  { text: `${isMarathi ? 'तारीख' : 'Date'}: ${dateStr}  ${isMarathi ? 'वेळ' : 'Time'}: ${timeStr}`, fontSize: 10, color: '#334155', alignment: 'right' },
                  { text: `${isMarathi ? 'स्थिती' : 'Status'}: ${paymentStatus}`, bold: true, fontSize: 10, color: isPaid ? '#16a34a' : '#dc2626', alignment: 'right', margin: [0, 2, 0, 0] }
                ]
              }
            ]
          ]
        },
        layout: {
          fillColor: () => '#f8fafc',
          hLineWidth: () => 0,
          vLineWidth: () => 0,
          paddingLeft: () => 12,
          paddingRight: () => 12,
          paddingTop: () => 8,
          paddingBottom: () => 8
        },
        margin: [0, 0, 0, 15]
      },

      // Items Table
      {
        table: {
          headerRows: 1,
          widths: [30, '*', 40, 75, 85],
          body: tableBody
        },
        layout: {
          fillColor: (rowIndex) => (rowIndex === 0 ? '#0ea5e9' : rowIndex % 2 === 0 ? '#f8fafc' : null),
          hLineWidth: (i, node) => (i === 0 || i === 1 || i === node.table.body.length ? 1 : 0.5),
          vLineWidth: () => 0,
          hLineColor: () => '#cbd5e1',
          paddingTop: () => 6,
          paddingBottom: () => 6
        },
        margin: [0, 0, 0, 15]
      },

      // Summary Totals Table
      {
        columns: [
          { text: '', width: '*' },
          {
            width: 220,
            table: {
              widths: ['*', 'auto'],
              body: [
                hasExtraCalc ? [isMarathi ? 'उपएकूण (Subtotal):' : 'Subtotal:', { text: `₹${formatAmount(subtotal)}`, alignment: 'right' }] : null,
                (gstPercentage > 0 || gstAmount > 0) ? [isMarathi ? `जीएसटी (${gstPercentage}%):` : `GST (${gstPercentage}%):`, { text: `₹${formatAmount(gstAmount)}`, alignment: 'right' }] : null,
                (cgstPercentage > 0 || cgstAmount > 0) ? [isMarathi ? `सीजीएसटी (${cgstPercentage}%):` : `CGST (${cgstPercentage}%):`, { text: `₹${formatAmount(cgstAmount)}`, alignment: 'right' }] : null,
                (sgstPercentage > 0 || sgstAmount > 0) ? [isMarathi ? `एसजीएसटी (${sgstPercentage}%):` : `SGST (${sgstPercentage}%):`, { text: `₹${formatAmount(sgstAmount)}`, alignment: 'right' }] : null,
                (discountPercentage > 0 || discountVal > 0) ? [isMarathi ? (isAmountDiscount ? 'सूट (निश्चित):' : `सवलत (${discountPercentage}%):`) : (isAmountDiscount ? 'Discount (Fixed):' : `Discount (${discountPercentage}%):`), { text: `-₹${formatAmount(discountVal)}`, alignment: 'right' }] : null,
                roundOff > 0 ? [isMarathi ? 'राउंड ऑफ (Round Off):' : 'Round Off:', { text: `+₹${formatAmount(roundOff)}`, alignment: 'right' }] : null,
                [
                  { text: isMarathi ? 'एकूण देय (Grand Total):' : 'Grand Total:', bold: true, fontSize: 13, color: '#0f172a' },
                  { text: `₹${formatAmount(finalAmount)}`, bold: true, fontSize: 14, color: '#0ea5e9', alignment: 'right' }
                ]
              ].filter(Boolean)
            },
            layout: {
              hLineWidth: (i, node) => (i === node.table.body.length - 1 ? 1.5 : 0.5),
              vLineWidth: () => 0,
              hLineColor: () => '#94a3b8',
              paddingTop: () => 4,
              paddingBottom: () => 4
            }
          }
        ],
        margin: [0, 0, 0, 20]
      },

      // Footer Message
      { text: 'Thank you for your visit!', alignment: 'center', bold: true, fontSize: 12, color: '#0f172a', margin: [0, 10, 0, 2] },
      { text: '⚡ Powered by BestBill™', alignment: 'center', bold: true, fontSize: 10, color: '#475569', margin: [0, 4, 0, 0] }
    ],
    styles: {
      tableHeader: {
        bold: true,
        fontSize: 10,
        color: '#ffffff'
      }
    },
    defaultStyle: {
      fontSize: 10,
      font: 'Roboto'
    }
  };

  return docDefinition;
};

export const shareBillPDFViaWhatsApp = (billData, hotelInfo = {}, customerPhone = '') => {
  return new Promise(async (resolve, reject) => {
    try {
      const billId = billData.bill_number || billData.billNumber || billData.id || billData.bill_id || 'receipt';
      const cleanPhone = customerPhone ? customerPhone.replace(/\\D/g, '') : '';
      const finalPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
      const hotelName = hotelInfo.hotel_name || hotelInfo.hotelName || 'BESTBILL';
      const address = hotelInfo.hotel_address || hotelInfo.hotel_location || hotelInfo.location || hotelInfo.address || '';
      const phone = hotelInfo.hotel_phone || hotelInfo.hotel_contact || hotelInfo.phone || '';

      const rawItems = billData.parsedItems || billData.items || [];
      const appLang = (typeof window !== 'undefined' && localStorage.getItem('app_language')) || billData?.appLanguage || billData?.language || 'en';
      const menuLang = (typeof window !== 'undefined' && (localStorage.getItem('menu_language') || localStorage.getItem('app_language'))) || billData?.menuLanguage || appLang;
      const isMenuMarathi = menuLang === 'mr';
      const items = isMenuMarathi ? await enrichItemsWithMarathiNames(rawItems) : rawItems;
      const isPaid = billData.is_paid || billData.status === 'paid';
      const paymentMethod = billData.payment_method || 'CASH';

      const formatDate = (dateInput) => {
        const d = new Date(dateInput);
        const month = d.getMonth() + 1;
        const day = d.getDate();
        const year = d.getFullYear();
        let hours = d.getHours();
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12;
        return `${month}/${day}/${year} ${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
      };

      let itemsText = '';
      if (items && items.length > 0) {
        itemsText = `\n*Items:*\n`;
        items.forEach(item => {
          const itemDisplayName = (isMenuMarathi && item.marathi_name && String(item.marathi_name).trim()) ? item.marathi_name : (item.name || 'Item');
          itemsText += `• ${itemDisplayName} x ${item.quantity || 1} = ₹${formatAmount((item.price || 0) * (item.quantity || 1))}\n`;
        });
      }

      const discount = parseFloat(billData.discount_amount || 0);
      const discountText = discount > 0 ? `\n*Discount:* ₹${formatAmount(discount)}` : '';

      const totalVal = parseFloat(billData.final_amount || billData.total_amount || 0);
      const subtotalVal = parseFloat(billData.subtotal || billData.total_amount || 0);
      const gstVal = parseFloat(billData.gst || 0);
      const gstPercent = billData.gst_percentage !== undefined ? billData.gst_percentage : (hotelInfo.gst_percentage || 0);
      const cgstVal = parseFloat(billData.cgst || 0);
      const cgstPercent = billData.cgst_percentage !== undefined ? billData.cgst_percentage : (hotelInfo.cgst_percentage || 0);
      const sgstVal = parseFloat(billData.sgst || 0);
      const sgstPercent = billData.sgst_percentage !== undefined ? billData.sgst_percentage : (hotelInfo.sgst_percentage || 0);
      const roundOffVal = parseFloat(billData.round_off !== undefined ? billData.round_off : (billData.roundOff || 0));
      const hasExtraCalc = (gstPercent > 0 || gstVal > 0 || cgstPercent > 0 || cgstVal > 0 || sgstPercent > 0 || sgstVal > 0 || discount > 0 || roundOffVal > 0 || Math.abs(subtotalVal - totalVal) > 0.01);
      const subtotalLine = hasExtraCalc ? `*Subtotal:* ₹${formatAmount(subtotalVal)}\n` : '';

      const gstLine = (gstPercent > 0 || gstVal > 0) ? `*GST (${gstPercent}%):* ₹${formatAmount(gstVal)}\n` : '';
      const cgstLine = (cgstPercent > 0 || cgstVal > 0) ? `*CGST (${cgstPercent}%):* ₹${formatAmount(cgstVal)}\n` : '';
      const sgstLine = (sgstPercent > 0 || sgstVal > 0) ? `*SGST (${sgstPercent}%):* ₹${formatAmount(sgstVal)}\n` : '';
      const roundOffLine = (roundOffVal > 0) ? `*Round Off:* +₹${formatAmount(roundOffVal)}\n` : '';

      const whatsappText = `*--- ${hotelName.toUpperCase()} ---*\n` +
        (address ? `*Address:* ${address}\n` : '') +
        (phone ? `*Phone:* ${phone}\n` : '') +
        `\n` +
        `Table No: ${billData.table_number || billData.table || 'N/A'}\n` +
        `Bill No: #${billId}\n` +
        `Date: ${formatDate(billData.created_at || Date.now())}\n` +
        `${itemsText}\n` +
        `*------------------------*\n` +
        `${subtotalLine}` +
        `${gstLine}` +
        `${cgstLine}` +
        `${sgstLine}` +
        `${discountText ? discountText + '\n' : ''}` +
        `${roundOffLine}` +
        `*TOTAL AMOUNT:* ₹${formatAmount(totalVal)}\n` +
        (isPaid ? `*Payment:* ${(billData.payment_method || 'CASH').toUpperCase()}\n\n` : `\n`) +
        `*Thank You! Visit Again!*`;

      if (finalPhone) {
        const waUrl = `https://wa.me/${finalPhone}?text=${encodeURIComponent(whatsappText)}`;
        window.open(waUrl, '_blank');
      } else {
        const waUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;
        window.open(waUrl, '_blank');
      }
      resolve({ success: true, method: 'whatsapp_text' });
    } catch (err) {
      console.error('[WHATSAPP BILL ERROR]', err);
      reject(err);
    }
  });
};
