/* ============================================================
   DATA MODEL
   Each transaction object:
   {
     id:      string  (timestamp-based unique ID)
     type:    'income' | 'expense'
     amount:  number
     note:    string
     slip:    string | null  (base64 Data URL from FileReader)
     date:    string  (ISO date string)
   }
============================================================ */

// ── State: loaded from localStorage on start ────────────────
let transactions = [];

// Temp variable holding the slip image Data URL before saving
let pendingSlipDataUrl = null;

/* ============================================================
   LOCALSTORAGE HELPERS
============================================================ */

/** Save the current transactions array to localStorage */
function saveToStorage() {
  localStorage.setItem('txData', JSON.stringify(transactions));
}

/** Load transactions from localStorage; fallback to empty array */
function loadFromStorage() {
  const raw = localStorage.getItem('txData');
  transactions = raw ? JSON.parse(raw) : [];
}

/* ============================================================
   FORMAT HELPERS
============================================================ */

/**
 * Format a number as Thai Baht string
 * e.g. 1234.5 → "฿1,234.50"
 */
function formatBaht(num) {
  return '฿' + num.toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/**
 * Format an ISO date string to a friendly Thai-ish format
 * e.g. "2024-01-15T10:30:00" → "15 ม.ค. 2567 10:30"
 */
function formatDate(isoString) {
  const d = new Date(isoString);
  const thMonths = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.',
                    'ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  const day   = d.getDate();
  const month = thMonths[d.getMonth()];
  const year  = d.getFullYear() + 543; // Convert to Buddhist Era (พ.ศ.)
  const hh    = String(d.getHours()).padStart(2, '0');
  const mm    = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}  ${hh}:${mm}`;
}

/* ============================================================
   SUMMARY / DASHBOARD
============================================================ */

/** Recalculate totals and update the 3 summary boxes */
function updateSummary() {
  let totalIncome  = 0;
  let totalExpense = 0;

  transactions.forEach(tx => {
    if (tx.type === 'income')  totalIncome  += tx.amount;
    if (tx.type === 'expense') totalExpense += tx.amount;
  });

  const net = totalIncome - totalExpense;

  // Update DOM
  document.getElementById('total-income').textContent  = formatBaht(totalIncome);
  document.getElementById('total-expense').textContent = formatBaht(totalExpense);

  const balEl = document.getElementById('net-balance');
  balEl.textContent = formatBaht(net);
  // Color the balance depending on positive / negative / zero
  balEl.className = 'amount ' + (net > 0 ? 'positive' : net < 0 ? 'negative' : 'zero');
}

/* ============================================================
   TRANSACTION LIST RENDERING
============================================================ */

/** Re-render the entire transaction list from the array */
function renderList() {
  const list = document.getElementById('tx-list');
  list.innerHTML = ''; // clear

  if (transactions.length === 0) {
    // Show empty state
    list.innerHTML = `
      <li class="tx-empty">
        <div class="empty-icon">📭</div>
        <div>ยังไม่มีรายการ<br/>เพิ่มรายการแรกได้เลย!</div>
      </li>`;
    return;
  }

  // Render newest-first (reverse chronological)
  [...transactions].reverse().forEach(tx => {
    const li = document.createElement('li');
    li.className = 'tx-item';

    // Left icon / thumbnail
    let leftHtml;
    if (tx.slip) {
      // Show slip thumbnail; clicking opens lightbox
      leftHtml = `<img
        class="tx-thumb"
        src="${tx.slip}"
        alt="slip"
        title="ดูสลิป"
        onclick="openLightbox('${tx.id}')"
      />`;
    } else {
      // Emoji icon for no-slip transactions
      const emoji = tx.type === 'income' ? '💚' : '🩷';
      leftHtml = `<div class="tx-icon ${tx.type}">${emoji}</div>`;
    }

    // Sign prefix for amount
    const sign   = tx.type === 'income' ? '+' : '−';
    const amtStr = sign + formatBaht(tx.amount);

    li.innerHTML = `
      ${leftHtml}
      <div class="tx-info">
        <div class="tx-note">${escapeHtml(tx.note || '(ไม่มีรายละเอียด)')}</div>
        <div class="tx-date">${formatDate(tx.date)}</div>
      </div>
      <div class="tx-amount ${tx.type}">${amtStr}</div>
      <button class="tx-delete" title="ลบรายการนี้" onclick="deleteTransaction('${tx.id}')">✕</button>
    `;

    list.appendChild(li);
  });
}

/* ============================================================
   ADD TRANSACTION
============================================================ */

function addTransaction() {
  // Read form values
  const typeEl   = document.querySelector('input[name="tx-type"]:checked');
  const amountEl = document.getElementById('tx-amount');
  const noteEl   = document.getElementById('tx-note');

  const type   = typeEl ? typeEl.value : 'expense';
  const amount = parseFloat(amountEl.value);
  const note   = noteEl.value.trim();

  // Basic validation
  if (!amount || amount <= 0) {
    showToast('⚠️ กรุณาใส่จำนวนเงินให้ถูกต้อง');
    amountEl.focus();
    return;
  }

  // Build transaction object
  const tx = {
    id:     Date.now().toString(),
    type,
    amount,
    note:   note || (type === 'income' ? 'รายรับ' : 'รายจ่าย'),
    slip:   pendingSlipDataUrl,   // null if no slip was attached
    date:   new Date().toISOString()
  };

  // Add to array, persist, and refresh UI
  transactions.push(tx);
  saveToStorage();
  updateSummary();
  renderList();

  // Reset form
  amountEl.value = '';
  noteEl.value   = '';
  clearSlip();

  showToast('✅ บันทึกรายการเรียบร้อยแล้ว!');
}

/* ============================================================
   DELETE TRANSACTION
============================================================ */

function deleteTransaction(id) {
  // Filter out the transaction with matching ID
  transactions = transactions.filter(tx => tx.id !== id);
  saveToStorage();
  updateSummary();
  renderList();
  showToast('🗑️ ลบรายการแล้ว');
}

/* ============================================================
   CLEAR ALL
============================================================ */

function clearAll() {
  if (!confirm('ต้องการล้างข้อมูลทั้งหมดหรือไม่?')) return;
  transactions = [];
  saveToStorage();
  updateSummary();
  renderList();
  showToast('🧹 ล้างข้อมูลทั้งหมดแล้ว');
}

/* ============================================================
   SLIP IMAGE UPLOAD (FileReader API)
============================================================ */

/**
 * Called when the user selects a file.
 * Uses FileReader to convert the image to a base64 Data URL,
 * then stores it in pendingSlipDataUrl and shows a preview.
 */
function previewSlip(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = function(e) {
    pendingSlipDataUrl = e.target.result; // base64 Data URL

    // Show preview image
    const previewImg  = document.getElementById('slip-preview-img');
    const previewWrap = document.getElementById('slip-preview-wrap');
    previewImg.src    = pendingSlipDataUrl;
    previewWrap.style.display = 'block';
  };

  reader.readAsDataURL(file); // Trigger read → fires reader.onload above
}

/** Remove the pending slip and hide the preview */
function clearSlip() {
  pendingSlipDataUrl = null;
  document.getElementById('slip-input').value                 = '';
  document.getElementById('slip-preview-wrap').style.display = 'none';
  document.getElementById('slip-preview-img').src            = '';
}

/* ============================================================
   LIGHTBOX (view full-size slip)
============================================================ */

function openLightbox(txId) {
  const tx = transactions.find(t => t.id === txId);
  if (!tx || !tx.slip) return;
  document.getElementById('lightbox-img').src = tx.slip;
  document.getElementById('lightbox').classList.add('open');
}

function closeLightbox() {
  document.getElementById('lightbox').classList.remove('open');
}

/* ============================================================
   DOWNLOAD SUMMARY (html2canvas)
============================================================ */

/**
 * Captures the summary card + history list and saves as PNG.
 * html2canvas renders the targeted DOM element to a canvas,
 * which we then convert to a Data URL and trigger a download.
 */
async function downloadSummary() {
  showToast('📸 กำลังสร้างภาพสรุป...');

  const summaryEl = document.getElementById('summary-section');
  const historyEl = document.getElementById('history-section');

  try {
    // Capture Summary section
    const canvas1 = await html2canvas(summaryEl, { scale: 2, useCORS: true });
    // Capture History section
    const canvas2 = await html2canvas(historyEl, { scale: 2, useCORS: true });

    // Merge both canvases vertically into one
    const combined  = document.createElement('canvas');
    const gap       = 24; // gap between sections (px × scale)
    const padding   = 40; // padding around edges
    combined.width  = Math.max(canvas1.width, canvas2.width) + padding * 2;
    combined.height = canvas1.height + gap + canvas2.height + padding * 2;

    const ctx = combined.getContext('2d');

    // Soft background
    ctx.fillStyle = '#fdf6f0';
    ctx.fillRect(0, 0, combined.width, combined.height);

    // Draw each section
    ctx.drawImage(canvas1, padding, padding);
    ctx.drawImage(canvas2, padding, padding + canvas1.height + gap);

    // Trigger download
    const link    = document.createElement('a');
    link.download = `สรุปรายรับรายจ่าย_${new Date().toLocaleDateString('th-TH')}.png`;
    link.href     = combined.toDataURL('image/png');
    link.click();

    showToast('✅ ดาวน์โหลดสำเร็จ!');
  } catch (err) {
    console.error('html2canvas error:', err);
    showToast('❌ เกิดข้อผิดพลาด ลองใหม่อีกครั้ง');
  }
}

/* ============================================================
   TOAST NOTIFICATION
============================================================ */

let toastTimer = null;

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');

  // Auto-hide after 2.5 seconds
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2500);
}

/* ============================================================
   UTILITY: Escape HTML (prevent XSS in notes)
============================================================ */
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/* ============================================================
   KEYBOARD SHORTCUT: Enter submits the form
============================================================ */
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && document.activeElement.closest('.card')) {
    // Only submit if focused inside the form card (not delete buttons etc.)
    const inForm = ['tx-amount', 'tx-note'].includes(document.activeElement.id);
    if (inForm) addTransaction();
  }
});

/* ============================================================
   INIT: Load data and render on page load
============================================================ */
(function init() {
  loadFromStorage();
  updateSummary();
  renderList();
})();
