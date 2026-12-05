/* Receipt helpers: image downscaling, OCR (Tesseract.js, lazy-loaded) and text parsing. */
(function (root) {
  const STORES = [
    // [pattern, display name, category]
    [/\baldi\b/i, 'ALDI', 'Daily Home Expenses'],
    [/\blidl\b/i, 'LIDL', 'Daily Home Expenses'],
    [/\btesco\b/i, 'TESCO', 'Daily Home Expenses'],
    [/sainsbury/i, "SAINSBURY'S", 'Daily Home Expenses'],
    [/\basda\b/i, 'ASDA', 'Daily Home Expenses'],
    [/morrisons/i, 'MORRISONS', 'Daily Home Expenses'],
    [/waitrose/i, 'WAITROSE', 'Daily Home Expenses'],
    [/marks\s*&?\s*spencer|\bm&s\b/i, 'M&S', 'Daily Home Expenses'],
    [/\bco-?op\b/i, 'CO-OP', 'Daily Home Expenses'],
    [/iceland/i, 'ICELAND', 'Daily Home Expenses'],
    [/\bboots\b/i, 'BOOTS', 'Healthcare & Toileteries'],
    [/superdrug/i, 'SUPERDRUG', 'Healthcare & Toileteries'],
    [/pharmacy|chemist/i, 'PHARMACY', 'Healthcare & Toileteries'],
    [/\bshell\b|\bbp\b|\besso\b|\btexaco\b|petrol|fuel|unleaded|diesel/i, 'FUEL', 'Transport'],
    [/\bikea\b/i, 'IKEA', 'Furniture & home Appliance'],
    [/argos|currys|dunelm|b&q|wickes|homebase/i, null, 'Furniture & home Appliance'],
    [/primark|\bnext\b|h&m|zara|tk\s*maxx|matalan|clarks|sports direct/i, null, 'Clothes & Shoes'],
    [/butcher|halal meat/i, 'BUTCHER', 'Meat'],
    [/restaurant|cafe|coffee|costa|starbucks|pret|mcdonald|nando|kfc|pizza|greggs|subway/i, null, 'Meal & Entertainment'],
    [/vodafone|\bee\b|\bo2\b|three|virgin media|bt\b/i, null, 'Mobile & Internet'],
  ];

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function toNum(s) { return Number(String(s).replace(',', '.')); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fullYear(y) { y = Number(y); return y < 100 ? 2000 + y : y; }

  function validDate(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const now = new Date();
    if (y < 2000 || y > now.getFullYear() + 1) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  function findDate(text) {
    // UK order dd/mm/yy(yy), dd.mm.yy, dd-mm-yyyy
    for (const m of text.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/g)) {
      const d = validDate(fullYear(m[3]), Number(m[2]), Number(m[1]));
      if (d) return d;
    }
    // ISO yyyy-mm-dd
    for (const m of text.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) {
      const d = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
      if (d) return d;
    }
    // 9 Oct 2026 / 09 October 26
    for (const m of text.matchAll(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{2,4})\b/g)) {
      const mo = MONTHS[m[2].toLowerCase()];
      const d = mo && validDate(fullYear(m[3]), mo, Number(m[1]));
      if (d) return d;
    }
    return null;
  }

  const AMT = '(?:£|gbp)?\\s*(\\d{1,5}[.,]\\d{2})\\b';

  function findTotal(lines) {
    const tries = [
      new RegExp('^(?!.*sub\\s*-?\\s*total).*\\b(?:grand\\s+)?total(?:\\s+to\\s+pay|\\s+due)?\\b[^0-9£]*' + AMT, 'i'),
      new RegExp('\\b(?:amount\\s+due|balance\\s+due|to\\s+pay|amount\\s+paid|you\\s+paid)\\b[^0-9£]*' + AMT, 'i'),
      new RegExp('\\b(?:goods|card\\s+sales?|contactless|visa|mastercard|amex|debit|credit)\\b[^0-9£]*' + AMT, 'i'),
    ];
    for (const re of tries) {
      let found = null;
      for (const l of lines) { const m = re.exec(l); if (m) found = toNum(m[1]); }
      if (found != null) return found;
    }
    // A "Total" label on its own line with the amount on the next line
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\s*t\s*o\s*t\s*a\s*l\s*$/i.test(lines[i])) {
        const m = new RegExp('^\\s*' + AMT).exec(lines[i + 1]);
        if (m) return toNum(m[1]);
      }
    }
    // fallback: largest money-looking number
    let max = null;
    for (const m of lines.join('\n').matchAll(/(?:£\s*)?(\d{1,5}[.,]\d{2})\b/g)) {
      const v = toNum(m[1]);
      if (v < 10000 && (max == null || v > max)) max = v;
    }
    return max;
  }

  function findStore(lines, text) {
    for (const [re, name, cat] of STORES) {
      const m = re.exec(text);
      if (m) return { name: name || m[0].toUpperCase(), category: cat };
    }
    const first = lines.find((l) => /[A-Za-z]{3,}/.test(l));
    return { name: first ? first.replace(/[^A-Za-z0-9&' ]/g, '').trim().slice(0, 30).toUpperCase() : '', category: null };
  }

  function findTown(lines) {
    const head = lines.slice(0, 6);
    for (const l of head.slice(1)) {
      const t = l.trim();
      if (/^[A-Za-z][A-Za-z .'-]{2,24}$/.test(t) && !/(stores?|ltd|limited|plc|vat|tel)/i.test(t)) return t;
    }
    return '';
  }

  function findPayment(text) {
    if (/american\s+express|\bamex\b/i.test(text)) return 'Card(AMEX)';
    if (/mastercard/i.test(text)) return 'Card(Mastercard)';
    if (/\bvisa\b/i.test(text)) return 'Card(Visa)';
    if (/\bcash\b/i.test(text) && !/cashback/i.test(text)) return 'Cash';
    return 'Card';
  }


  /* ---------- item lines ---------- */
  // Category keywords (checked in this order; first match wins). Names must match the app's categories.
  const ITEM_RULES = [
    ['Meat', /\b(chicken|beef|lamb|mutton|pork|mince|steak|sausage|bacon|ham|turkey|fish|salmon|cod|haddock|tuna|prawn|shrimp|mackerel|sardine|goat|meat|drumstick|thigh|wings?|fillet|kebab)\b/i],
    ['Drinks', /\b(water|juice|cola|coke|pepsi|lemonade|squash|fanta|sprite|tango|soda|tonic|smoothie|energy|red ?bull|lucozade|wine|beer|lager|cider|ale|prosecco|whisky|vodka|gin|rum|drink)\b/i],
    ['Healthcare & Toileteries', /\b(shampoo|conditioner|soap|shower|body ?wash|hand ?wash|toothpaste|toothbrush|mouthwash|floss|deodorant|deo|antiperspirant|razor|blades|shaving|lotion|moisturi[sz]er|cream|sun ?screen|spf|paracetamol|ibuprofen|aspirin|plasters?|vitamins?|tablets|capsules|medicine|cough|toilet ?(roll|tissue)|loo ?roll|tissues?|wipes|nappies|nappy|sanitary|tampons?|pads|cotton|condoms?|pharmacy|lip ?balm|hair ?gel|dental)\b/i],
    ['Clothes & Shoes', /\b(shirt|t-?shirt|tee|jeans|trousers|shorts|socks|shoes?|trainers|boots|sandals|dress|skirt|jacket|coat|jumper|hoodie|cardigan|uniform|pyjamas?|underwear|knickers|bra|vest|leggings|hat|gloves|scarf)\b/i],
    ['School', /\b(pens?|pencils?|notebook|exercise ?book|stationery|crayons?|glue|ruler|eraser|rubber|sharpener|scissors|calculator|folder|school|lunch ?box|book)\b/i],
    ['Furniture & home Appliance', /\b(kettle|toaster|pan|pot|frying|saucepan|plate|bowl|mug|cup|glass|cutlery|knife|fork|spoon|towel|bedding|duvet|pillow|sheet|curtain|lamp|bulb|batteries|battery|plug|extension|chair|table|shelf|storage|basket|hanger|mop|bucket|broom|plants?|flowers?|chrysanthemum|roses?|tulips?|orchid|bouquet|compost|pot ?plant|candle|frame)\b/i],
    ['Meal & Entertainment', /\b(meal ?deal|sandwich|wrap|burger|pizza|chips|fries|nuggets|coffee to go|latte|cappuccino|cinema|ticket|takeaway)\b/i],
    ['Transport', /\b(unleaded|diesel|petrol|fuel|parking|car ?wash|screenwash|adblue|oyster|bus|train)\b/i],
    ['Mobile & Internet', /\b(top ?up|sim|phone|charger|cable|usb)\b/i],
    ['Daily Home Expenses', /./],
  ];

  const SKIP_LINE = /\b(sub\s*-?\s*total|total|balance|change|cash|card|visa|mastercard|amex|american express|contactless|vat|net|items?|tender|due|paid|payment|savings?|points|clubcard|nectar|gbp|auth|merchant|terminal|eft|aid|sale|goods|amount|subtotal)\b/i;

  function cleanItemName(s) {
    return s
      .replace(/^[^A-Za-z]*\d{3,}\s+/, '')       // leading product codes like 422093
      .replace(/^[\W_]+/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /** "YOGURT GRK ST 5006" -> "Yogurt Grk St 500g" (title case, fixes common OCR slips in sizes). */
  function tidyName(n) {
    return n.replace(/\b(\d+)(6|G)\b/g, (m, d, u) => (u === 'G' || (u === '6' && /^(50|25|10|20|40)0?$/.test(d)) ? d + 'g' : m))
      .toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(\d+)(Pt|Kg|G|Ml|L|Pk)\b/g, (m, d, u) => d + u.toLowerCase());
  }

  /** Normalised form used to remember a user's category choice for an item. */
  function itemKey(name) {
    return String(name).toLowerCase().replace(/\d+(\.\d+)?\s*(g|kg|ml|l|pt|pk|x)\b/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** Lines with a price at the end: "416770 MILK SEMI SKIM 4PT 1.65 A". Discounts reduce the item above. */
  function parseItems(text) {
    const items = [];
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const raw of lines) {
      const m = /^(.*?[A-Za-z].*?)\s+(-?)\s*£?\s*(\d{1,4}[.,]\d{2})\s*(-?)\s*[A-Z*]{0,2}\s*\W*$/.exec(raw);
      if (!m) continue;
      const desc = m[1];
      const amount = toNum(m[3]) * (m[2] === '-' || m[4] === '-' ? -1 : 1);
      if (/\b(discount|saving|offer|reduced|price ?cut|promo|coupon|voucher)\b/i.test(desc) || amount < 0) {
        if (items.length) items[items.length - 1].amount = Math.round((items[items.length - 1].amount - Math.abs(amount)) * 100) / 100;
        continue;
      }
      if (SKIP_LINE.test(desc)) continue;
      const name = cleanItemName(desc);
      if (!/[A-Za-z]{2,}/.test(name) || /^\d+\s*x\b/i.test(name)) continue;  // "2 x 0.95" quantity lines
      items.push({ name, amount: Math.round(amount * 100) / 100 });
    }
    return items;
  }

  /**
   * Pick a category for an item. learned = { itemKey: category } saved from earlier corrections;
   * storeCategory = the shop's usual category (e.g. a pharmacy).
   */
  function categorise(name, categories, learned, storeCategory) {
    const key = itemKey(name);
    if (learned) {
      if (learned[key] && categories.includes(learned[key])) return learned[key];
      for (const k of Object.keys(learned)) {
        if (k.length >= 4 && key.includes(k) && categories.includes(learned[k])) return learned[k];
      }
    }
    for (const [cat, re] of ITEM_RULES) {
      if (cat === 'Daily Home Expenses') break;
      if (re.test(name) && categories.includes(cat)) return cat;
    }
    if (storeCategory && categories.includes(storeCategory)) return storeCategory;
    return categories.includes('Daily Home Expenses') ? 'Daily Home Expenses' : categories[0];
  }

  function parseReceipt(text) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const store = findStore(lines, text);
    const town = findTown(lines);
    const total = findTotal(lines);
    const date = findDate(text);
    const pay = findPayment(text);
    const remarks = `${pay}: ${store.name}${town ? '|' + town : ''}`;
    let items = parseItems(text);
    // Keep item lines only up to the receipt total (drops garbled "Total"/"Goods" lines read as items).
    if (total != null && items.length) {
      let run = 0, cut = -1;
      for (let i = 0; i < items.length; i++) { run += items[i].amount; if (Math.abs(run - total) < 0.015) { cut = i; break; } }
      if (cut >= 0) items = items.slice(0, cut + 1);
      else items = items.filter((it) => Math.abs(it.amount - total) >= 0.015 || items.length === 1);
    }
    items = items.filter((it) => it.amount > 0).map((it) => ({ ...it, name: tidyName(it.name) }));
    return { total, date, store: store.name, town, category: store.category, remarks, items };
  }

  /** Downscale big phone photos (keeps uploads small & OCR fast). Returns a JPEG Blob. */
  async function downscale(file, maxSide = 2000, quality = 0.85) {
    if (!file.type.startsWith('image/')) return file;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return file;
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5e6) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return new Promise((res) => canvas.toBlob((b) => res(b || file), 'image/jpeg', quality));
  }

  let tesseractLoading = null;
  function loadTesseract() {
    if (root.Tesseract) return Promise.resolve();
    if (!tesseractLoading) {
      tesseractLoading = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js';
        s.onload = res; s.onerror = () => rej(new Error('Could not load the OCR engine'));
        document.head.appendChild(s);
      });
    }
    return tesseractLoading;
  }

  async function ocr(image, onProgress) {
    await loadTesseract();
    const worker = await root.Tesseract.createWorker('eng', 1, {
      logger: (m) => { if (onProgress && m.status === 'recognizing text') onProgress(m.progress); },
    });
    try {
      // Mode 4 = one column of text: keeps "MILK SEMI SKIM 4PT 1.65 A" on one line instead of splitting prices off.
      await worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
      const { data } = await worker.recognize(image);
      return data.text || '';
    } finally {
      worker.terminate();
    }
  }

  const api = { parseReceipt, parseItems, categorise, itemKey, downscale, ocr };
  if (typeof module !== 'undefined') module.exports = api; else root.Receipt = api;
})(typeof window !== 'undefined' ? window : globalThis);
